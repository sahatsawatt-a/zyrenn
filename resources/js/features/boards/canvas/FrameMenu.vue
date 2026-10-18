<script setup lang="ts">
import { ClipboardCopy, Download, HardDrive, LayoutGrid } from '@lucide/vue';
import { computed } from 'vue';
import { toast } from 'vue-sonner';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuSub,
    DropdownMenuSubContent,
    DropdownMenuSubTrigger,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { deliver } from '@/lib/exporting';
import type { Item } from '@/features/boards/model/items';
import type { Across } from '@/features/boards/model/slides';
import ArrangeSlidesItems from './ArrangeSlidesItems.vue';

// What a right-click on a frame offers, where it was clicked: every slide
// laid out (with the board's slides as a whole), and the frame as a picture
// -- downloaded, copied, or kept in the Drive. Which frame was clicked is
// the canvas's to say; this only draws and hands it on.

const props = defineProps<{
    /** The frame drawn as a picture, by the server; none on the demo board. */
    pictureOfFrame?: (frame: Item) => Promise<File>;
    /** How the slides are kept laid out; null when they are not. */
    kept: Across | null;
}>();
const emit = defineEmits<{
    arrange: [across: Across];
    keep: [across: Across | null];
}>();
/** The frame clicked and where, in the canvas's own pixels; null when shut. */
const menu = defineModel<{ frame: Item; x: number; y: number } | null>({
    required: true,
});

const open = computed({
    get: () => menu.value !== null,
    set: (now) => {
        if (!now) menu.value = null;
    },
});

// Copying a picture is a newer thing than downloading one
const canCopyPicture =
    typeof window !== 'undefined' &&
    'ClipboardItem' in window &&
    !!navigator.clipboard?.write;

const frameName = (frame: Item) => frame.text?.trim() || 'Frame';

async function saveFrame(to: 'download' | 'drive' | 'copy'): Promise<void> {
    const frame = menu.value?.frame;

    if (!frame || !props.pictureOfFrame) {
        return;
    }

    const loading = toast.loading(`Drawing “${frameName(frame)}”…`);

    try {
        if (to === 'copy') {
            // Handed the drawing still to come, so the copy keeps the click
            // that asked for it while the server draws
            await navigator.clipboard.write([
                new ClipboardItem({ 'image/png': props.pictureOfFrame(frame) }),
            ]);
            toast.success(`Copied “${frameName(frame)}” as a picture`);
        } else {
            await deliver(await props.pictureOfFrame(frame), to);
        }
    } catch (error) {
        toast.error((error as Error).message);
    } finally {
        toast.dismiss(loading);
    }
}
</script>

<template>
    <DropdownMenu v-model:open="open" :modal="false">
        <DropdownMenuTrigger as-child>
            <span
                class="pointer-events-none absolute size-0"
                :style="{
                    left: `${menu?.x ?? 0}px`,
                    top: `${menu?.y ?? 0}px`,
                }"
            />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" class="w-56" data-test="frame-menu">
            <DropdownMenuLabel class="truncate">
                {{ menu ? frameName(menu.frame) : '' }}
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuSub>
                <DropdownMenuSubTrigger data-test="frame-arrange">
                    <LayoutGrid />
                    Arrange slides
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent class="w-44">
                    <ArrangeSlidesItems
                        :kept="kept"
                        @arrange="emit('arrange', $event)"
                        @keep="emit('keep', $event)"
                    />
                </DropdownMenuSubContent>
            </DropdownMenuSub>
            <template v-if="pictureOfFrame">
                <DropdownMenuSeparator />
                <DropdownMenuItem
                    data-test="frame-download"
                    @select="saveFrame('download')"
                >
                    <Download />
                    Download picture
                </DropdownMenuItem>
                <DropdownMenuItem
                    v-if="canCopyPicture"
                    data-test="frame-copy"
                    @select="saveFrame('copy')"
                >
                    <ClipboardCopy />
                    Copy picture
                </DropdownMenuItem>
                <DropdownMenuItem
                    data-test="frame-drive"
                    @select="saveFrame('drive')"
                >
                    <HardDrive />
                    Save picture to Drive
                </DropdownMenuItem>
            </template>
        </DropdownMenuContent>
    </DropdownMenu>
</template>
