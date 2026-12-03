<script setup lang="ts">
import type { JSONContent } from '@tiptap/vue-3';
import {
    computed,
    nextTick,
    onBeforeUnmount,
    ref,
    useTemplateRef,
    watch,
} from 'vue';
import { useFieldsSave } from '@/composables/useFieldsSave';
import { sharingIsOn, useShared } from '@/composables/useShared';
// The editor this is drawn inside, one of its own: fetched already, so it
// comes at once, and not imported in a circle
import TiptapEditor from '@/features/notes/components/TiptapEditorLater';
import type TiptapEditorType from '@/features/notes/components/TiptapEditor.vue';
import {
    onFlushSynced,
    setSyncedWords,
} from '@/features/notes/lib/syncedBlocks';
import type { Synced } from '@/features/notes/lib/syncedBlocks';
import { update } from '@/routes/notes';

// A synced block's own words, edited in the note that shows it: its own
// document, shared with every other place it is open, just as a note's is.
const props = defineProps<{
    synced: Synced;
    editable: boolean;
}>();

const emit = defineEmits<{
    // The caret goes out of it, over its first line or past its last
    leave: [way: 'up' | 'down'];
    find: [];
}>();

const editorRef =
    useTemplateRef<InstanceType<typeof TiptapEditorType>>('editorRef');
const shared = sharingIsOn() ? useShared(`notes.${props.synced.ref}`) : null;

// With no collaboration server, it saves as it goes, as a note's page does
let content = props.synced.content;
const alone = shared
    ? null
    : useFieldsSave({
          url: () => update.url(props.synced.ref),
          updatedAt: props.synced.updated_at,
          fields: ['content'],
          payload: () => content,
          wait: 800,
          deleting: () => undefined,
          readOnly: !props.editable,
      });

const onUpdate = (json: JSONContent) => {
    content = json;
    setSyncedWords(props.synced.ref, editorRef.value?.text() ?? '');

    if (!shared) {
        alone?.markDirty('content');
    }
};

const flush = async () =>
    void (await (shared ? shared.flush({ everyone: true }) : alone?.save()));

onBeforeUnmount(onFlushSynced(flush));

// Said only when it isn't keeping what is typed: the note says the rest
const trouble = computed(() =>
    shared
        ? ['offline', 'error'].includes(shared.tone.value)
            ? shared.label.value
            : null
        : alone?.status.value === 'error'
          ? 'Couldn’t save this block'
          : null,
);

// Asked for before its editor, or its words, have come: done once they have
let wanted: 'start' | 'end' | null = null;

// Once come, they stay, connected or not
const arrived = ref(!shared);

watch(
    () => shared?.synced.value,
    (now) => now && (arrived.value = true),
    { immediate: true },
);

const ready = computed(() => !!editorRef.value && arrived.value);

const focus = (side: 'start' | 'end') => {
    if (!ready.value) {
        wanted = side;

        return;
    }

    editorRef.value?.focusAt(side);
};

watch(ready, async (now) => {
    if (!now) {
        return;
    }

    // Shown first: what is hidden takes no caret
    await nextTick();

    setSyncedWords(props.synced.ref, editorRef.value?.text() ?? '');

    if (wanted) {
        editorRef.value?.focusAt(wanted);
        wanted = null;
    }
});

defineExpose({
    focus,
    flush,
    trouble,
    /** Its blocks as they are now. */
    blocks: (): JSONContent[] =>
        (ready.value ? editorRef.value?.json() : content)?.content ?? [],
});
</script>

<template>
    <!-- Out of sight until its words have come: what was typed in an empty one
         would be put among them. A line's room till then -->
    <div v-if="!arrived" class="h-7" aria-hidden="true" />
    <TiptapEditor
        v-show="arrived"
        ref="editorRef"
        nested
        :trailing="false"
        :content="synced.content"
        :editable="editable"
        :shared="shared"
        @update="onUpdate"
        @leave="(way: 'up' | 'down') => emit('leave', way)"
        @find="emit('find')"
    />
</template>
