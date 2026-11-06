<script setup lang="ts">
import {
    Blend,
    Crop as CropIcon,
    Eye,
    EyeOff,
    Grid3x3,
    LoaderCircle,
    Redo2,
    RotateCcw,
    SlidersHorizontal,
    Square,
    Tag,
    Undo2,
} from '@lucide/vue';
import type { Component } from 'vue';
import { useEventListener, useLocalStorage } from '@vueuse/core';
import { computed, ref, shallowRef, watch } from 'vue';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import {
    driveRefOf,
    photoOriginal,
    replacePhotoEdit,
    savePhotoEdit,
} from '@/lib/drive';
import type { DriveFile } from '@/lib/drive';
import type { HideStyle, Histogram, PhotoEdit, Size } from '@/lib/photo';
import {
    fullEdit,
    heldRatio,
    isUnedited,
    MARK_COLOURS,
    newHidden,
    renderPhoto,
    UNEDITED,
} from '@/lib/photo';
import { usePhotoHistory } from './composables/usePhotoHistory';
import PhotoAdjustPanel from './PhotoAdjustPanel.vue';
import PhotoCropPanel from './PhotoCropPanel.vue';
import PhotoMarkPanel from './PhotoMarkPanel.vue';
import PhotoSaveBar from './PhotoSaveBar.vue';
import PhotoStage from './PhotoStage.vue';
import Tip from '@/components/common/Tip.vue';

// A picture cropped, turned, flipped, lightened and marked -- its parts
// numbered, named and pointed at -- wherever pictures are: a note, a board,
// the Drive. Saving keeps a new picture in the Drive beside
// the original, which is where the next edit starts from: the crop is never
// lost. Every change can be undone, and the original held up to compare.

const props = defineProps<{ src: string }>();
const open = defineModel<boolean>('open', { required: true });
const emit = defineEmits<{
    /** The picture made: where it is, how big, and its Drive file when one was kept. */
    saved: [
        picture: {
            src: string;
            width: number;
            height: number;
            file?: DriveFile;
        },
    ];
}>();

const image = shallowRef<HTMLImageElement | null>(null);
const size = ref<Size>({ width: 1, height: 1 });
const mime = ref<string | null>(null);
/** The Drive picture being edited from, and its address. */
const source = ref<{ ref: string; url: string } | null>(null);
/** The picture opened was itself made in the editor. */
const wasEdited = ref(false);
/** The Drive picture opened, to put the edit in its place; null for any other. */
const opened = ref<string | null>(null);
const begun = ref<PhotoEdit>(UNEDITED);
const edit = ref<PhotoEdit>(UNEDITED);
const loading = ref(false);
const saving = ref(false);
const error = ref('');
const comparing = ref(false);
/** The expert controls are open, on Adjust, and how the picture's pixels lie for them. */
const expertOpen = ref(false);
const histogram = shallowRef<Histogram | null>(null);

// A key let go in another window never says so here
useEventListener(window, 'blur', () => {
    comparing.value = false;
});

/** The ratio the crop is held to, by its id. */
const ratio = ref('free');

/** The ratio held to, in fractions of the picture, or none. */
const held = computed(() =>
    heldRatio(ratio.value, size.value, edit.value.rotate),
);

const { record, restart, canUndo, canRedo, undo, redo } = usePhotoHistory(
    edit,
    ratio,
);

// ---- opening a picture ----

const loadImage = (url: string, cors: boolean) =>
    new Promise<HTMLImageElement>((resolve, reject) => {
        const loaded = new Image();

        if (cors) {
            loaded.crossOrigin = 'anonymous';
        }

        loaded.onload = () => resolve(loaded);
        loaded.onerror = () =>
            reject(new Error('The picture couldn’t be loaded.'));
        loaded.src = url;
    });

const foreign = (url: string) =>
    !url.startsWith('data:') &&
    new URL(url, window.location.href).origin !== window.location.origin;

const begin = async () => {
    loading.value = true;
    error.value = '';
    image.value = null;
    source.value = null;
    opened.value = null;
    wasEdited.value = false;
    comparing.value = false;
    expertOpen.value = false;
    histogram.value = null;
    ratio.value = 'free';
    tool.value = 'crop';
    markChosen.value = null;
    let url = props.src;
    let start = UNEDITED;
    mime.value = props.src.match(/^data:([^;,]+)/)?.[1] ?? null;

    try {
        const ref = driveRefOf(props.src);

        if (ref) {
            const found = await photoOriginal(ref);
            const from = found.source ?? found.file;
            url = from.url;
            mime.value = from.mime;
            source.value = { ref: from.ref_id, url: from.url };
            opened.value = found.file.ref_id;
            wasEdited.value = found.source !== null;
            start = fullEdit(found.edit);
        }

        // Another site's picture can only be saved if it lets us read it
        const loaded = foreign(url)
            ? await loadImage(url, true).catch(() => loadImage(url, false))
            : await loadImage(url, false);
        size.value = {
            width: loaded.naturalWidth || 1000,
            height: loaded.naturalHeight || 1000,
        };
        begun.value = start;
        edit.value = start;
        restart(start);
        image.value = loaded;
    } catch (thrown) {
        error.value = (thrown as Error).message;
    } finally {
        loading.value = false;
    }
};

// ---- hiding part of it ----

const hideStyles: { style: HideStyle; label: string; icon: Component }[] = [
    { style: 'blur', label: 'Blur', icon: Blend },
    { style: 'pixelate', label: 'Pixelate', icon: Grid3x3 },
    { style: 'fill', label: 'Black box', icon: Square },
];

/** A box to hide something under, in the middle of what the crop keeps. */
const hideArea = (style: HideStyle) => {
    edit.value = {
        ...edit.value,
        hidden: [...edit.value.hidden, newHidden(edit.value.crop, style)],
    };
    record();
};

// ---- one tool at a time ----

type Tool = 'crop' | 'adjust' | 'hide' | 'mark';

/** The tools shown, one at a time; only its own boxes are handled on the picture. */
const tool = ref<Tool>('crop');

const tools: {
    id: Tool;
    label: string;
    icon: Component;
    count: () => number;
}[] = [
    { id: 'crop', label: 'Crop', icon: CropIcon, count: () => 0 },
    { id: 'adjust', label: 'Adjust', icon: SlidersHorizontal, count: () => 0 },
    {
        id: 'hide',
        label: 'Hide',
        icon: EyeOff,
        count: () => edit.value.hidden.length,
    },
    {
        id: 'mark',
        label: 'Mark',
        icon: Tag,
        count: () => edit.value.marks.length,
    },
];

// ---- marking its parts ----

/** The mark chosen on the picture, or in the list. */
const markChosen = ref<number | null>(null);
/** The colour new marks come in: the last one picked. */
const markColour = ref(MARK_COLOURS[0].value);

const reset = () => {
    edit.value = UNEDITED;
    ratio.value = 'free';
    record();
};

/**
 * Ctrl+Z and Ctrl+Shift+Z (or Ctrl+Y) undo and redo; holding \ shows the
 * original. Arrow keys belong to the crop box and the sliders.
 */
const onKey = (event: KeyboardEvent) => {
    const command = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();

    // The keys are the editor's while it is open: a board behind it would
    // otherwise undo, or move what is chosen on it, as well. Escape and Tab
    // still reach the dialog, to close it and keep the focus inside it.
    if (key !== 'escape' && key !== 'tab') {
        event.stopPropagation();
    }

    const down = event.type === 'keydown';

    if (command && key === 'z') {
        event.preventDefault();

        if (down) {
            (event.shiftKey ? redo : undo)();
        }
    } else if (command && key === 'y') {
        event.preventDefault();

        if (down) {
            redo();
        }
    } else if (key === '\\') {
        comparing.value = down;
    }
};

// ---- keeping it ----

// A new picture beside it, the one opened left as it was; or the one opened
// replaced, wherever it is shown. The last chosen is chosen again.
type SaveAs = 'new' | 'replace';
const saveAs = useLocalStorage<SaveAs>('photo-editor.save-as', 'new');
const replacing = computed(
    () => saveAs.value === 'replace' && opened.value !== null,
);

const changed = computed(
    () => JSON.stringify(edit.value) !== JSON.stringify(begun.value),
);

const save = async () => {
    if (!image.value) {
        return;
    }

    saving.value = true;
    error.value = '';

    try {
        if (replacing.value && opened.value) {
            const made = await renderPhoto(
                image.value,
                size.value,
                edit.value,
                mime.value,
            );
            const file = await replacePhotoEdit(
                made.blob,
                opened.value,
                edit.value,
            );
            // Its own link, asked for afresh here: elsewhere it is asked again anyway
            emit('saved', {
                src: `${file.url}?v=${Date.now().toString(36)}`,
                width: made.width,
                height: made.height,
                file,
            });
        } else if (isUnedited(edit.value) && wasEdited.value && source.value) {
            // Every edit undone: the original itself, with nothing new to keep
            emit('saved', { src: source.value.url, ...size.value });
        } else {
            const made = await renderPhoto(
                image.value,
                size.value,
                edit.value,
                mime.value,
            ).catch((thrown) => {
                throw (thrown as Error).name === 'SecurityError'
                    ? new Error(
                          'This picture is from another site, so it can’t be edited here. Add it to your Drive first.',
                      )
                    : thrown;
            });
            const file = await savePhotoEdit(
                made.blob,
                source.value?.ref ?? null,
                edit.value,
            );
            emit('saved', {
                src: file.url,
                width: made.width,
                height: made.height,
                file,
            });
        }

        open.value = false;
    } catch (thrown) {
        error.value = (thrown as Error).message;
    } finally {
        saving.value = false;
    }
};

// Last, once everything it uses is set up
watch(open, (now) => now && begin(), { immediate: true });
</script>
<template>
    <Dialog v-model:open="open">
        <DialogContent
            class="max-h-[94dvh] overflow-y-auto sm:max-w-5xl"
            data-test="photo-editor"
            @keydown="onKey"
            @keyup="onKey"
        >
            <DialogHeader>
                <DialogTitle>Edit photo</DialogTitle>
                <DialogDescription>
                    Crop, turn, adjust and mark it. The original stays in your
                    Drive, so you can come back to it.
                </DialogDescription>
            </DialogHeader>

            <div class="flex min-w-0 flex-col gap-4 md:flex-row">
                <!-- Scrolling down to the expert controls on a phone, the picture stays in sight -->
                <div
                    class="h-[min(42dvh,360px)] min-w-0 shrink-0 md:h-[min(60vh,560px)] md:flex-1 md:shrink"
                    :class="
                        expertOpen && tool === 'adjust'
                            ? 'bg-background sticky -top-6 z-10 md:relative md:top-0'
                            : 'relative'
                    "
                >
                    <div
                        v-if="loading"
                        class="bg-muted flex size-full items-center justify-center rounded-md"
                    >
                        <LoaderCircle
                            class="text-muted-foreground size-6 animate-spin"
                        />
                    </div>
                    <PhotoStage
                        v-else-if="image"
                        v-model:edit="edit"
                        :image="image"
                        :size="size"
                        :ratio="held"
                        v-model:mark="markChosen"
                        :tool="tool"
                        :comparing="comparing"
                        :mime="mime"
                        :measure="expertOpen && tool === 'adjust'"
                        @settle="record"
                        @compare="comparing = $event"
                        @measured="histogram = $event"
                    >
                        <Tip text="Hold to see the original (or hold \)">
                            <button
                                type="button"
                                class="bg-background/90 hover:bg-background absolute top-2 right-2 flex touch-none items-center gap-1.5 rounded-md border px-2 py-1 text-xs shadow-sm select-none"
                                :class="comparing && 'ring-primary ring-2'"
                                :aria-pressed="comparing"
                                data-test="photo-compare"
                                @contextmenu.prevent
                                @pointerdown="
                                    (
                                        $event.currentTarget as Element
                                    ).setPointerCapture($event.pointerId);
                                    comparing = true;
                                "
                                @pointerup="comparing = false"
                                @pointercancel="comparing = false"
                            >
                                <Eye class="size-3.5" />
                                Hold to compare
                            </button>
                        </Tip>
                    </PhotoStage>
                </div>

                <div
                    class="flex min-w-0 flex-col gap-4 md:max-h-[min(60vh,560px)] md:w-64 md:shrink-0 md:overflow-y-auto md:p-1"
                >
                    <div
                        class="bg-muted grid grid-cols-4 gap-1 rounded-lg p-1"
                        role="tablist"
                        aria-label="Tools"
                    >
                        <button
                            v-for="each in tools"
                            :key="each.id"
                            type="button"
                            role="tab"
                            class="relative flex flex-col items-center gap-0.5 rounded-md py-1.5 text-xs"
                            :class="
                                tool === each.id
                                    ? 'bg-background font-medium shadow-sm'
                                    : 'text-muted-foreground hover:text-foreground'
                            "
                            :aria-selected="tool === each.id"
                            :data-test="`photo-tab-${each.id}`"
                            @click="tool = each.id"
                        >
                            <component :is="each.icon" class="size-4" />
                            {{ each.label }}
                            <span
                                v-if="each.count()"
                                class="bg-primary text-primary-foreground absolute top-0.5 right-1 rounded-full px-1 text-[9px] leading-tight"
                                >{{ each.count() }}</span
                            >
                        </button>
                    </div>
                    <PhotoCropPanel
                        v-show="tool === 'crop'"
                        v-model:edit="edit"
                        v-model:ratio="ratio"
                        :size="size"
                        @settle="record"
                    />
                    <PhotoAdjustPanel
                        v-show="tool === 'adjust'"
                        v-model:edit="edit"
                        v-model:expert-open="expertOpen"
                        :image="image"
                        :size="size"
                        :histogram="histogram"
                        @settle="record"
                    />
                    <div
                        v-show="tool === 'hide'"
                        class="flex flex-col gap-5"
                        :data-test="`photo-panel-hide`"
                    >
                        <section>
                            <h3 class="mb-1 text-xs font-medium">
                                Hide part of it
                            </h3>
                            <p class="text-muted-foreground mb-2 text-xs">
                                Cover a face, a number plate or a password. A
                                black box hides text for certain.
                            </p>
                            <div class="grid grid-cols-3 gap-1">
                                <button
                                    v-for="each in hideStyles"
                                    :key="each.style"
                                    type="button"
                                    class="hover:bg-accent flex flex-col items-center gap-1 rounded-md border px-1 py-1.5 text-xs"
                                    :data-test="`hide-${each.style}`"
                                    @click="hideArea(each.style)"
                                >
                                    <component :is="each.icon" class="size-4" />
                                    {{ each.label }}
                                </button>
                            </div>
                        </section>
                    </div>
                    <PhotoMarkPanel
                        v-show="tool === 'mark'"
                        v-model:edit="edit"
                        v-model:mark="markChosen"
                        v-model:colour="markColour"
                        @settle="record"
                    />
                </div>
            </div>

            <p
                v-if="error"
                class="bg-destructive/10 text-destructive rounded-md px-3 py-2 text-sm"
                data-test="photo-error"
            >
                {{ error }}
            </p>

            <DialogFooter
                class="bg-background gap-2 pt-2 pb-1 sm:items-end sm:justify-between md:sticky md:-bottom-6 md:z-10"
            >
                <div class="flex gap-1">
                    <Tip text="Undo (Ctrl+Z)">
                        <Button
                            variant="ghost"
                            size="icon"
                            aria-label="Undo"
                            :disabled="!canUndo"
                            data-test="photo-undo"
                            @click="undo"
                        >
                            <Undo2 class="size-4" />
                        </Button>
                    </Tip>
                    <Tip text="Redo (Ctrl+Shift+Z)">
                        <Button
                            variant="ghost"
                            size="icon"
                            aria-label="Redo"
                            :disabled="!canRedo"
                            data-test="photo-redo"
                            @click="redo"
                        >
                            <Redo2 class="size-4" />
                        </Button>
                    </Tip>
                    <Button
                        variant="ghost"
                        :disabled="!image || isUnedited(edit)"
                        data-test="photo-reset"
                        @click="reset"
                    >
                        <RotateCcw class="size-4" /> Reset to original
                    </Button>
                </div>
                <PhotoSaveBar
                    v-model:edit="edit"
                    v-model:save-as="saveAs"
                    :image="image"
                    :size="size"
                    :mime="mime"
                    :ready="!!image"
                    :changed="changed"
                    :saving="saving"
                    :opened="opened"
                    :replacing="replacing"
                    @settle="record"
                    @save="save"
                    @cancel="open = false"
                />
            </DialogFooter>
        </DialogContent>
    </Dialog>
</template>
