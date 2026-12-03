import { InputRule, Node, mergeAttributes } from '@tiptap/core';
import type { NodeViewRenderer } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { katex, loadKatex } from '@/lib/katexLater';
import { holdPrint } from '@/lib/printReady';

// Formulas in a note, kept as their LaTeX and drawn by KaTeX: $$x^2$$ in a
// line, $$$…$$$ for one of its own. As @tiptap/extension-mathematics keeps
// and draws them, but KaTeX is fetched when a note first has one: that
// package brings it with every note.

type MathOptions = {
    /** Clicked, to be edited. */
    onClick?: (node: ProseMirrorNode, pos: number) => void;
};

declare module '@tiptap/core' {
    interface Commands<ReturnType> {
        inlineMath: {
            deleteInlineMath: (at: { pos: number }) => ReturnType;
            updateInlineMath: (to: {
                pos: number;
                latex: string;
            }) => ReturnType;
        };
        blockMath: {
            deleteBlockMath: (at: { pos: number }) => ReturnType;
            updateBlockMath: (to: { pos: number; latex: string }) => ReturnType;
        };
    }
}

const latexAttribute = {
    latex: {
        default: '',
        parseHTML: (element: HTMLElement) => element.getAttribute('data-latex'),
        renderHTML: (attributes: Record<string, unknown>) => ({
            'data-latex': attributes.latex,
        }),
    },
};

/** How a formula is drawn on the page: its source, until KaTeX has come, out of sight. */
const drawn =
    (display: boolean, onClick: MathOptions['onClick']): NodeViewRenderer =>
    ({ node, getPos, editor }) => {
        const latex = String(node.attrs.latex ?? '');
        const kind = display ? 'block-math' : 'inline-math';
        const dom = document.createElement(display ? 'div' : 'span');
        dom.className = 'tiptap-mathematics-render';
        dom.classList.toggle(
            'tiptap-mathematics-render--editable',
            editor.isEditable,
        );
        dom.dataset.type = kind;
        dom.setAttribute('data-latex', latex);

        const inner = display
            ? dom.appendChild(document.createElement('div'))
            : dom;

        if (display) {
            inner.className = 'block-math-inner';
        }

        // What isn't LaTeX after all, or can't be drawn, is shown as it is written
        const asWritten = () => {
            dom.textContent = latex;
            dom.classList.add(`${kind}-error`);
        };
        const draw = () => {
            try {
                katex.value?.render(latex, inner, { displayMode: display });
            } catch {
                asWritten();
            }
        };

        if (katex.value) {
            draw();
        } else {
            // The PDF printer waits for it, and for its own letters
            const releasePrint = holdPrint();
            inner.textContent = latex;
            dom.classList.add('math-coming');
            void loadKatex()
                .then(draw, asWritten)
                .then(() => dom.classList.remove('math-coming'))
                .then(() => document.fonts.ready)
                .finally(releasePrint);
        }

        const click = (event: Event) => {
            event.preventDefault();
            event.stopPropagation();
            const pos = getPos();

            if (pos !== undefined) {
                onClick?.(node, pos);
            }
        };

        if (onClick) {
            dom.addEventListener('click', click);
        }

        return {
            dom,
            // Drawn later, it is no edit of the note
            ignoreMutation: (mutation) => mutation.type !== 'selection',
            destroy: () => dom.removeEventListener('click', click),
        };
    };

export const InlineMath = Node.create<MathOptions>({
    name: 'inlineMath',
    group: 'inline',
    inline: true,
    atom: true,

    addAttributes: () => latexAttribute,
    parseHTML: () => [{ tag: 'span[data-type="inline-math"]' }],
    renderHTML: ({ HTMLAttributes }) => [
        'span',
        mergeAttributes(HTMLAttributes, { 'data-type': 'inline-math' }),
    ],

    addCommands() {
        return {
            deleteInlineMath:
                ({ pos }) =>
                ({ tr }) =>
                    removeAt(tr, pos, this.name),
            updateInlineMath:
                ({ pos, latex }) =>
                ({ tr }) =>
                    changeAt(tr, pos, this.name, latex),
        };
    },

    addInputRules() {
        return [
            new InputRule({
                find: /(?<!\$)(\$\$([^$\n]+?)\$\$)(?!\$)/,
                handler: ({ state, range, match }) => {
                    state.tr.replaceWith(
                        range.from,
                        range.to,
                        this.type.create({ latex: match[2] }),
                    );
                },
            }),
        ];
    },

    addNodeView() {
        return drawn(false, this.options.onClick);
    },
});

export const BlockMath = Node.create<MathOptions>({
    name: 'blockMath',
    group: 'block',
    atom: true,

    addAttributes: () => latexAttribute,
    parseHTML: () => [{ tag: 'div[data-type="block-math"]' }],
    renderHTML: ({ HTMLAttributes }) => [
        'div',
        mergeAttributes(HTMLAttributes, { 'data-type': 'block-math' }),
    ],

    addCommands() {
        return {
            deleteBlockMath:
                ({ pos }) =>
                ({ tr }) =>
                    removeAt(tr, pos, this.name),
            updateBlockMath:
                ({ pos, latex }) =>
                ({ tr }) =>
                    changeAt(tr, pos, this.name, latex),
        };
    },

    addInputRules() {
        return [
            new InputRule({
                find: /^\$\$\$([^$]+)\$\$\$$/,
                handler: ({ state, range, match }) => {
                    const $from = state.doc.resolve(range.from);
                    // All its line says: it takes the line's place, where the
                    // page allows one there
                    const whole =
                        $from.depth > 0 &&
                        $from.parent.isTextblock &&
                        range.from === $from.start() &&
                        range.to === $from.end() &&
                        $from
                            .node(-1)
                            .canReplaceWith(
                                $from.index(-1),
                                $from.indexAfter(-1),
                                this.type,
                            );

                    state.tr.replaceWith(
                        whole ? $from.before() : range.from,
                        whole ? $from.after() : range.to,
                        this.type.create({ latex: match[1] }),
                    );
                },
            }),
        ];
    },

    addNodeView() {
        return drawn(true, this.options.onClick);
    },
});

type Transaction = import('@tiptap/pm/state').Transaction;

const removeAt = (tr: Transaction, pos: number, name: string): boolean => {
    const node = tr.doc.nodeAt(pos);

    if (node?.type.name !== name) {
        return false;
    }

    tr.delete(pos, pos + node.nodeSize);

    return true;
};

const changeAt = (
    tr: Transaction,
    pos: number,
    name: string,
    latex: string,
): boolean => {
    const node = tr.doc.nodeAt(pos);

    if (node?.type.name !== name) {
        return false;
    }

    tr.setNodeMarkup(pos, undefined, { ...node.attrs, latex });

    return true;
};
