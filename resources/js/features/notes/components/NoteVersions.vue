<script setup lang="ts">
import { computed } from 'vue';
import VersionHistory from '@/components/common/VersionHistory.vue';
import {
    destroy,
    index,
    restore,
    store,
    update,
} from '@/routes/notes/versions';

// A note's history: the shared panel, given the note's routes
const props = defineProps<{
    noteRef: string;
    // Flush unsaved edits so a pin or restore sees the note as it is on screen
    beforeChange: () => Promise<boolean>;
}>();

const emit = defineEmits<{ restored: [] }>();

const routes = computed(() => ({
    index: index(props.noteRef),
    store: store(props.noteRef),
    update: (version: string) => update({ note: props.noteRef, version }),
    destroy: (version: string) => destroy({ note: props.noteRef, version }),
    restore: (version: string) => restore({ note: props.noteRef, version }),
}));
</script>

<template>
    <VersionHistory
        :routes="routes"
        thing="note"
        :before-change="beforeChange"
        @restored="emit('restored')"
    />
</template>
