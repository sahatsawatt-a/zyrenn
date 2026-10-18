<script setup lang="ts">
import { computed } from 'vue';
import VersionHistory from '@/components/common/VersionHistory.vue';
import {
    destroy,
    index,
    restore,
    store,
    update,
} from '@/routes/boards/versions';

// A board's history -- a prototype's too: the shared panel, given the
// board's routes, with what a save took away when it was kept for that (#66)
const props = defineProps<{
    boardRef: string;
    compact?: boolean;
    // Flush unsaved edits so a pin or restore sees the board as it is on screen
    beforeChange: () => Promise<boolean>;
}>();

const emit = defineEmits<{ restored: [] }>();

const routes = computed(() => ({
    index: index(props.boardRef),
    store: store(props.boardRef),
    update: (version: string) => update({ board: props.boardRef, version }),
    destroy: (version: string) => destroy({ board: props.boardRef, version }),
    restore: (version: string) => restore({ board: props.boardRef, version }),
}));
</script>

<template>
    <VersionHistory
        :routes="routes"
        thing="board"
        :compact="compact"
        :before-change="beforeChange"
        @restored="emit('restored')"
    />
</template>
