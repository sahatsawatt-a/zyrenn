<script setup lang="ts">
import type { Editor } from '@tiptap/vue-3';
import { useEventListener } from '@vueuse/core';
import { computed, ref } from 'vue';
import EmojiGrid from '@/components/common/EmojiGrid.vue';
import {
    Popover,
    PopoverAnchor,
    PopoverContent,
} from '@/components/ui/popover';
import { EMOJI_PICK_EVENT } from '../config/commandsConfig';

// /emoji: the emoji list at the caret, its search ready to type into; the one
// chosen goes into the writing where the caret was, and writing carries on
// after it.

const props = defineProps<{ editor: Editor }>();

const open = ref(false);
const rect = ref(new DOMRect());

const anchor = computed(() => ({
    getBoundingClientRect: () => rect.value,
}));

useEventListener(
    () => props.editor.view.dom,
    EMOJI_PICK_EVENT,
    () => {
        const { from } = props.editor.state.selection;
        const at = props.editor.view.coordsAtPos(from);
        rect.value = new DOMRect(at.left, at.top, 0, at.bottom - at.top);
        open.value = true;
    },
);

const pick = (emoji: string) => {
    open.value = false;

    if (!props.editor.isDestroyed) {
        props.editor.chain().focus().insertContent(emoji).run();
    }
};

// Closed without one: back to writing where it was
const closed = (event: Event) => {
    event.preventDefault();

    if (!props.editor.isDestroyed) {
        props.editor.commands.focus();
    }
};
</script>

<template>
    <Popover v-model:open="open">
        <PopoverAnchor :reference="anchor" />
        <PopoverContent
            align="start"
            class="w-[min(19rem,calc(100vw-2rem))] p-2"
            data-emoji-insert
            @open-auto-focus.prevent
            @close-auto-focus="closed"
        >
            <EmojiGrid @pick="pick" />
        </PopoverContent>
    </Popover>
</template>
