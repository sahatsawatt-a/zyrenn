<script setup lang="ts">
import { Copy } from '@lucide/vue';
import {
    ContextMenuContent,
    ContextMenuPortal,
    ContextMenuRoot,
    ContextMenuTrigger,
} from 'reka-ui';
import { ref } from 'vue';
import {
    DropdownMenuItem,
    DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import { copyToClipboard } from '@/lib/utils';

// The app's own menu where something was right-clicked, in place of the
// browser's: its items are the slot's (DropdownMenuItem, as in a "…" menu).
// The thing right-clicked calls openAt with the event. Where there is nothing
// to offer, or the click is in a box being written in, the browser's own is
// left. Given words to copy, "Copy" comes first: the words selected in it,
// or all of them.
const props = withDefaults(
    defineProps<{
        // Whether there is anything to offer (the slot's items)
        offered?: boolean;
        // Words "Copy" gives when none are selected; none, no Copy
        words?: string;
    }>(),
    // (a boolean left out would be false)
    { offered: true, words: undefined },
);

const holder = ref<HTMLElement | null>(null);
// What was selected in what was right-clicked, when it was
const selected = ref('');

function openAt(event: MouseEvent) {
    const target = event.target as HTMLElement | null;

    if (
        // (its own, sent to the menu below, is not a person's right-click)
        !event.isTrusted ||
        (!props.offered && props.words === undefined) ||
        !holder.value?.firstElementChild ||
        target?.closest('input, textarea, select, [contenteditable="true"]')
    ) {
        return;
    }

    const selection = window.getSelection();
    selected.value =
        selection &&
        !selection.isCollapsed &&
        (event.currentTarget as Node | null)?.contains(selection.anchorNode)
            ? selection.toString()
            : '';

    event.preventDefault();
    holder.value.firstElementChild.dispatchEvent(
        new MouseEvent('contextmenu', {
            // To the menu alone: not up to what was right-clicked again
            bubbles: false,
            clientX: event.clientX,
            clientY: event.clientY,
        }),
    );
}

const copy = () => void copyToClipboard(selected.value || props.words || '');

defineExpose({ openAt });

const CONTENT =
    'bg-popover text-popover-foreground data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 z-50 min-w-[8rem] overflow-x-hidden overflow-y-auto rounded-md border p-1 shadow-md';
</script>

<template>
    <!-- (the trigger's own element, found through a box that takes no room:
    a ref on an as-child element isn't kept) -->
    <span ref="holder" class="contents">
        <ContextMenuRoot :modal="false">
            <ContextMenuTrigger as-child>
                <span
                    class="pointer-events-none fixed top-0 left-0 size-0"
                    aria-hidden="true"
                />
            </ContextMenuTrigger>
            <ContextMenuPortal>
                <ContextMenuContent
                    :class="CONTENT"
                    data-test="right-click-menu"
                >
                    <template v-if="words !== undefined">
                        <DropdownMenuItem @select="copy">
                            <Copy /> Copy
                        </DropdownMenuItem>
                        <DropdownMenuSeparator v-if="offered" />
                    </template>
                    <slot />
                </ContextMenuContent>
            </ContextMenuPortal>
        </ContextMenuRoot>
    </span>
</template>
