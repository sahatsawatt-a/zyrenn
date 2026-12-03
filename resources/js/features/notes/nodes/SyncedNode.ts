import { Node, mergeAttributes } from '@tiptap/core';
import type { Editor } from '@tiptap/core';
import { NodeSelection } from '@tiptap/pm/state';
import { VueNodeViewRenderer } from '@tiptap/vue-3';
import SyncedBlock from '@/features/notes/components/SyncedBlock.vue';
import {
    SYNCED,
    SYNCED_ENTER_EVENT,
    syncedWords,
} from '@/features/notes/lib/syncedBlocks';

// Words shown in several notes at once: the note holds only which synced
// block it is (its ref_id), and the block's view has an editor of its own on
// the block's own document, the same one in every note that shows it. In
// Markdown it is ":::synced k3x9m2p7qa" … ":::" (App\Support\Note\SyncedBlocks).

/** The caret into the synced block at a place, at its start or its end. */
const enter = (editor: Editor, pos: number, side: 'start' | 'end'): boolean => {
    if (editor.state.doc.nodeAt(pos)?.type.name !== SYNCED) {
        return false;
    }

    editor.view
        .nodeDOM(pos)
        ?.dispatchEvent(new CustomEvent(SYNCED_ENTER_EVENT, { detail: side }));

    return true;
};

/** An arrow from the line beside one goes into it, as into any other words. */
const step = (editor: Editor, way: 'up' | 'down'): boolean => {
    const { selection, doc } = editor.state;
    const { $from, empty } = selection;

    if (selection instanceof NodeSelection || !empty || $from.depth !== 1) {
        return false;
    }

    if (!editor.view.endOfTextblock(way)) {
        return false;
    }

    if (way === 'down') {
        return enter(editor, $from.after(1), 'start');
    }

    const at = $from.before(1);
    const above = doc.resolve(at).nodeBefore;

    return above ? enter(editor, at - above.nodeSize, 'end') : false;
};

export const SyncedNode = Node.create({
    name: SYNCED,
    group: 'block',
    atom: true,
    selectable: true,
    isolating: true,

    addAttributes() {
        return {
            // Which synced block; empty while one is being chosen (/synced)
            ref: {
                default: '',
                parseHTML: (element: HTMLElement) =>
                    element.getAttribute('data-ref') ?? '',
                renderHTML: (attributes: Record<string, string>) =>
                    attributes.ref ? { 'data-ref': attributes.ref } : {},
            },
        };
    },

    parseHTML() {
        return [{ tag: `div[data-type="${SYNCED}"]` }];
    },

    renderHTML({ HTMLAttributes }) {
        return [
            'div',
            mergeAttributes(HTMLAttributes, { 'data-type': SYNCED }),
        ];
    },

    // Copied as text, or counted, it is what it says
    renderText({ node }) {
        return syncedWords(node.attrs.ref);
    },

    addKeyboardShortcuts() {
        return {
            ArrowDown: ({ editor }) => step(editor, 'down'),
            ArrowUp: ({ editor }) => step(editor, 'up'),
            Enter: ({ editor }) => {
                const { selection } = editor.state;

                return (
                    selection instanceof NodeSelection &&
                    enter(editor, selection.from, 'start')
                );
            },
        };
    },

    addNodeView() {
        return VueNodeViewRenderer(SyncedBlock, {
            // What happens in the block's own editor, or on its bar, is not
            // the note's: each key, paste and drop is handled there alone
            stopEvent: ({ event }) =>
                event.target instanceof Element &&
                event.target.closest('[data-synced-own]') !== null,
        });
    },
});
