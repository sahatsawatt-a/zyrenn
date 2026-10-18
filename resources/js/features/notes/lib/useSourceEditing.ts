import { Selection } from '@tiptap/pm/state';
import type { NodeViewProps } from '@tiptap/vue-3';
import { onBeforeUnmount, ref } from 'vue';

/**
 * A block shown from its own text -- a diagram, a quiz -- whose text is
 * there to write only while the cursor is inside it: `editing` says so,
 * `start` puts the cursor at the end of the text, and `finish` moves it on
 * past the block (making a paragraph to go to when it is the last).
 */
export function useSourceEditing(props: NodeViewProps) {
    const editing = ref(false);

    const sync = () => {
        const pos = props.getPos();
        if (typeof pos !== 'number') return;

        const { from, to } = props.editor.state.selection;
        editing.value = from > pos && to < pos + props.node.nodeSize;
    };

    props.editor.on('selectionUpdate', sync);
    onBeforeUnmount(() => {
        props.editor.off('selectionUpdate', sync);
    });

    const start = () => {
        const pos = props.getPos();
        if (typeof pos !== 'number') return;

        props.editor
            .chain()
            .focus()
            .setTextSelection(pos + 1 + props.node.content.size)
            .run();
    };

    const finish = () => {
        const pos = props.getPos();
        if (typeof pos !== 'number') return;

        const after = pos + props.node.nodeSize;
        const { doc } = props.editor.state;

        if (after >= doc.content.size) {
            // Last block in the document: give the cursor somewhere to go
            props.editor
                .chain()
                .insertContentAt(after, { type: 'paragraph' })
                .focus(after + 1)
                .run();
            return;
        }

        const target = Selection.findFrom(doc.resolve(after), 1, true);
        props.editor
            .chain()
            .focus()
            .setTextSelection(target?.from ?? after)
            .run();
    };

    return { editing, start, finish };
}
