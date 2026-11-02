<script setup lang="ts">
import { NodeViewWrapper } from '@tiptap/vue-3';
import type { NodeViewProps } from '@tiptap/vue-3';
import { Lock } from '@lucide/vue';
import { computed } from 'vue';

// On a note read through its public link, a block that shows something of
// its owner's -- a board, a trip, a table, a map, a design -- in place of
// it: what it is, and that it is theirs to see, not anyone's with the link.
const props = defineProps<NodeViewProps>();

const KINDS: Record<string, string> = {
    board: 'A board',
    trip: 'A trip',
    table: 'A table',
    map: 'A map',
    model: 'A 3D design',
    song: 'A song',
};

const what = computed(
    () => KINDS[String(props.node.attrs.language)] ?? 'Something',
);
// What it names, when its text says: "name: Case lid", "title: Lab 3"
const named = computed(
    () =>
        /^(?:name|title):\s*(.+)$/m.exec(props.node.textContent)?.[1]?.trim() ??
        '',
);
</script>

<template>
    <NodeViewWrapper
        class="text-muted-foreground bg-muted/40 my-3 flex items-center gap-2 rounded-lg border border-dashed px-4 py-3 text-sm"
        contenteditable="false"
        data-test="private-block"
    >
        <Lock class="size-4 shrink-0" />
        <span>
            {{ what }}<template v-if="named"> · {{ named }}</template> is kept
            in ZyrenN, for the people it is shared with.
        </span>
    </NodeViewWrapper>
</template>
