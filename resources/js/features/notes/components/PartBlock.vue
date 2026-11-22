<script setup lang="ts">
import { NodeViewWrapper } from '@tiptap/vue-3';
import type { NodeViewProps } from '@tiptap/vue-3';
import { computed, defineAsyncComponent, onBeforeUnmount } from 'vue';
import { caretAfterBlock } from '@/features/notes/lib/links';
import { writePartFence } from '@/features/notes/lib/part';
import { holdPrint } from '@/lib/printReady';

// A part from the Parts page, in a note: its 3D to turn and see working --
// a pot's knob turned, a bulb lit, in a dark room if it shines -- what it is
// rated for, and the way to its own page. Kept as a ```part fence ("part:
// bb_servo", "value: 10k"), so the Markdown says which. For a lesson: the
// thing itself beside the words about it.
//
// What it shows is PartBlockBody, loaded with the first part block: every
// part's record and the 3D are heavy, and most notes hold no part. This
// stays the block itself, so the editor has it from the start.
const props = defineProps<NodeViewProps>();

const PartBlockBody = defineAsyncComponent(() => import('./PartBlockBody.vue'));

// The PDF printer waits for the 3D to be drawn (see printReady), held from
// here so it waits for the body to arrive as well
const releasePrint = holdPrint();
onBeforeUnmount(releasePrint);

const editable = computed(() => props.editor.isEditable);

const choose = (key: string) => {
    const from = props.getPos();

    if (typeof from !== 'number') {
        return;
    }

    props.editor
        .chain()
        .focus()
        .insertContentAt(
            { from: from + 1, to: from + props.node.nodeSize - 1 },
            writePartFence({ part: key }),
        )
        .run();
    // The caret out of its hidden text, on the line after it
    caretAfterBlock(props.editor, from);
};
</script>

<template>
    <NodeViewWrapper
        class="part-block not-prose my-3 rounded-lg border"
        contenteditable="false"
        data-test="part-block"
    >
        <PartBlockBody
            :source="node.textContent"
            :editable="editable"
            :release="releasePrint"
            @choose="choose"
        />
    </NodeViewWrapper>
</template>
