<script setup lang="ts">
import {
    ExternalLink,
    FolderInput,
    MoreHorizontal,
    Pencil,
    Trash2,
} from '@lucide/vue';
import type { InertiaLinkProps } from '@inertiajs/vue3';
import {
    ContextMenuContent,
    ContextMenuPortal,
    ContextMenuRoot,
    ContextMenuTrigger,
} from 'reka-ui';
import { computed, ref, useSlots } from 'vue';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { canChange } from '@/lib/projects';

// The "…" menu on anything in a folder view: rename, move, delete, and
// whatever a kind adds above them (Drive's open and download). A project's
// viewers get only what a kind adds, or no menu at all.
//
// The same menu opens where the card is right-clicked (openAt), in place of
// the browser's own -- with "Open in a new tab", which the browser's offered
// for a link. Where there is no menu, or the click is in a box being written
// in, the browser's own is left.
const props = defineProps<{
    label: string;
    // Where the item opens, for "Open in a new tab"
    href?: InertiaLinkProps['href'];
}>();

// A class given to the menu lands on its button
defineOptions({ inheritAttrs: false });

defineEmits<{ rename: []; move: []; remove: [] }>();

const slots = useSlots();
const editable = computed(canChange);
const offered = computed(() => editable.value || !!slots.default);
const address = computed(() =>
    typeof props.href === 'string' ? props.href : props.href?.url,
);

// ---- opened by a right-click on the card, where it was clicked
// (the trigger's own element, found through a box that takes no room: a ref
// on an as-child element isn't kept)
const holder = ref<HTMLElement | null>(null);

function openAt(event: MouseEvent) {
    const target = event.target as HTMLElement | null;

    if (
        // (its own, sent to the menu below, is not a person's right-click)
        !event.isTrusted ||
        !offered.value ||
        !holder.value?.firstElementChild ||
        target?.closest('input, textarea, select, [contenteditable="true"]')
    ) {
        return;
    }

    event.preventDefault();
    holder.value.firstElementChild.dispatchEvent(
        new MouseEvent('contextmenu', {
            // To the menu alone: not up to the card again
            bubbles: false,
            clientX: event.clientX,
            clientY: event.clientY,
        }),
    );
}

const openNew = () => {
    if (address.value) {
        window.open(address.value, '_blank', 'noopener');
    }
};

defineExpose({ openAt });

const CONTENT =
    'bg-popover text-popover-foreground data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 z-50 min-w-[8rem] overflow-x-hidden overflow-y-auto rounded-md border p-1 shadow-md';
</script>

<template>
    <DropdownMenu v-if="offered">
        <DropdownMenuTrigger as-child>
            <Button
                variant="ghost"
                size="icon"
                v-bind="$attrs"
                class="size-7 shrink-0 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 max-lg:opacity-100"
            >
                <MoreHorizontal />
                <span class="sr-only">{{ label }}</span>
            </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
            <slot />
            <template v-if="editable">
                <DropdownMenuSeparator v-if="slots.default" />
                <DropdownMenuItem @select="$emit('rename')">
                    <Pencil /> Rename
                </DropdownMenuItem>
                <DropdownMenuItem @select="$emit('move')">
                    <FolderInput /> Move
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                    variant="destructive"
                    @select="$emit('remove')"
                >
                    <Trash2 /> Delete
                </DropdownMenuItem>
            </template>
        </DropdownMenuContent>
    </DropdownMenu>

    <!-- The same, where it was right-clicked -->
    <span v-if="offered" ref="holder" class="contents">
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
                    data-test="item-context-menu"
                >
                    <template v-if="address">
                        <DropdownMenuItem @select="openNew">
                            <ExternalLink /> Open in a new tab
                        </DropdownMenuItem>
                        <DropdownMenuSeparator
                            v-if="slots.default || editable"
                        />
                    </template>
                    <slot />
                    <template v-if="editable">
                        <DropdownMenuSeparator v-if="slots.default" />
                        <DropdownMenuItem @select="$emit('rename')">
                            <Pencil /> Rename
                        </DropdownMenuItem>
                        <DropdownMenuItem @select="$emit('move')">
                            <FolderInput /> Move
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                            variant="destructive"
                            @select="$emit('remove')"
                        >
                            <Trash2 /> Delete
                        </DropdownMenuItem>
                    </template>
                </ContextMenuContent>
            </ContextMenuPortal>
        </ContextMenuRoot>
    </span>
</template>
