import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { holdPrint } from '@/lib/printReady';
import type { Colour } from './codeLanguages';

// A note's code in colour. What knows the languages (codeLanguages, 90 KB) is
// fetched when a note first has code to colour; until then, and in the many
// notes whose blocks are drawings or plain text, code is as it is written.

type Colourist = (language: string, code: string) => Colour[];

let colourist: Colourist | null = null;
let coming: Promise<void> | null = null;

const load = (): Promise<void> => {
    coming ??= import('./codeLanguages').then(
        ({ coloursOf }) => {
            colourist = coloursOf;
        },
        () => {
            // Cut off: the next code block asks again
            coming = null;
        },
    );

    return coming;
};

type State = { blocks: ProseMirrorNode[]; colours: DecorationSet };

const key = new PluginKey<State>('codeColours');

/**
 * Colours the code blocks named `name`, but for those whose language is one
 * of `plain`: no code at all, or a drawing's source.
 */
export function codeColours(name: string, plain: ReadonlySet<string>): Plugin {
    const languageOf = (node: ProseMirrorNode): string | null => {
        const language = String(node.attrs.language || 'plaintext');

        return plain.has(language) ? null : language;
    };

    // Worked out once for each block as it is: typing in one leaves the rest
    const worked = new WeakMap<ProseMirrorNode, Colour[]>();
    const coloursIn = (node: ProseMirrorNode, colour: Colourist): Colour[] => {
        let colours = worked.get(node);

        if (!colours) {
            colours = colour(languageOf(node) ?? '', node.textContent);
            worked.set(node, colours);
        }

        return colours;
    };

    const find = (doc: ProseMirrorNode) => {
        const found: { node: ProseMirrorNode; pos: number }[] = [];
        doc.descendants((node, pos) => {
            if (node.type.name === name && languageOf(node)) {
                found.push({ node, pos });
            }

            return !node.isTextblock;
        });

        return found;
    };

    const draw = (doc: ProseMirrorNode, found = find(doc)): State => {
        const colour = colourist;

        return {
            blocks: found.map(({ node }) => node),
            colours: colour
                ? DecorationSet.create(
                      doc,
                      found.flatMap(({ node, pos }) =>
                          coloursIn(node, colour).map(([from, to, classes]) =>
                              Decoration.inline(pos + 1 + from, pos + 1 + to, {
                                  class: classes,
                              }),
                          ),
                      ),
                  )
                : DecorationSet.empty,
        };
    };

    return new Plugin<State>({
        key,
        state: {
            init: (_, { doc }) => draw(doc),
            apply(tr, before) {
                if (tr.getMeta(key)) {
                    return draw(tr.doc);
                }

                if (!tr.docChanged) {
                    return before;
                }

                const found = find(tr.doc);

                // The same code, only moved along
                return found.length === before.blocks.length &&
                    found.every(({ node }, at) => node === before.blocks[at])
                    ? {
                          blocks: before.blocks,
                          colours: before.colours.map(tr.mapping, tr.doc),
                      }
                    : draw(tr.doc, found);
            },
        },
        props: {
            decorations: (state) => key.getState(state)?.colours,
        },
        view: (view) => {
            let asked = false;

            const ask = (now: EditorView) => {
                if (
                    asked ||
                    colourist ||
                    !key.getState(now.state)?.blocks.length
                ) {
                    return;
                }

                asked = true;
                // The PDF printer waits for the colours
                const releasePrint = holdPrint();

                void load().then(() => {
                    asked = false;

                    if (colourist && !now.isDestroyed) {
                        now.dispatch(now.state.tr.setMeta(key, true));
                    }

                    releasePrint();
                });
            };

            ask(view);

            return { update: ask };
        },
    });
}
