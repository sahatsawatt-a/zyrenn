<script setup lang="ts">
import {
    ExternalLink,
    FolderInput,
    MoreHorizontal,
    Pencil,
    Trash2,
} from '@lucide/vue';
import type { InertiaLinkProps } from '@inertiajs/vue3';
import { computed, ref, useSlots } from 'vue';
import RightClickMenu from '@/components/common/RightClickMenu.vue';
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
const menu = ref<InstanceType<typeof RightClickMenu> | null>(null);
const openAt = (event: MouseEvent) => menu.value?.openAt(event);

const openNew = () => {
    if (address.value) {
        window.open(address.value, '_blank', 'noopener');
    }
};

defineExpose({ openAt });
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
    <RightClickMenu v-if="offered" ref="menu">
        <template v-if="address">
            <DropdownMenuItem @select="openNew">
                <ExternalLink /> Open in a new tab
            </DropdownMenuItem>
            <DropdownMenuSeparator v-if="slots.default || editable" />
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
            <DropdownMenuItem variant="destructive" @select="$emit('remove')">
                <Trash2 /> Delete
            </DropdownMenuItem>
        </template>
    </RightClickMenu>
</template>
