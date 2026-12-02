<script setup lang="ts">
import { useEventListener } from '@vueuse/core';
import { ref } from 'vue';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogTitle,
} from '@/components/ui/dialog';

// An editor that takes the whole of what it is given: the page itself, when
// it is a page of its own (the Media app's /media/{file}), or the whole
// screen over wherever it was opened from -- a note, a board, a chat -- so
// what is there waits underneath, a message half written kept as it was.
// Either way it is open while `open` is, and closing it sets `open` false.

defineOptions({ inheritAttrs: false });

const props = defineProps<{
    /** A page of its own: shown in place, filling it, with nothing over it. */
    page?: boolean;
    /** What it is called, for those who can't see it. */
    title: string;
    description?: string;
}>();

const open = defineModel<boolean>('open', { required: true });

// On a page, a key pressed with nothing chosen -- the box just deleted had
// the focus -- is the page's, not the editor's: handed to it, as the whole
// screen's focus trap would have kept it there. Its default is stopped when
// the editor stops it (Ctrl+= zooms the picture, not the browser).
const root = ref<HTMLElement>();
const handOn = (event: KeyboardEvent) => {
    if (!props.page || !root.value || event.target !== document.body) {
        return;
    }

    const copy = new KeyboardEvent(event.type, event);
    root.value.dispatchEvent(copy);

    if (copy.defaultPrevented) {
        event.preventDefault();
    }
};
useEventListener(window, 'keydown', handOn);
useEventListener(window, 'keyup', handOn);
</script>

<template>
    <div
        v-if="page"
        ref="root"
        class="bg-background @container flex size-full min-h-0 flex-col"
        v-bind="$attrs"
    >
        <h1 class="sr-only">{{ title }}</h1>
        <slot />
    </div>
    <Dialog v-else v-model:open="open">
        <DialogContent
            :show-close-button="false"
            class="@container top-0 left-0 flex h-dvh w-screen max-w-none translate-x-0 translate-y-0 flex-col gap-0 rounded-none border-0 p-0 sm:max-w-none"
            v-bind="$attrs"
        >
            <DialogTitle class="sr-only">{{ title }}</DialogTitle>
            <DialogDescription class="sr-only">{{
                description ?? title
            }}</DialogDescription>
            <slot />
        </DialogContent>
    </Dialog>
</template>
