<script setup lang="ts">
import {
    ArrowLeft,
    Bandage,
    Blend,
    Brush,
    Circle,
    Crop as CropIcon,
    Droplet,
    Eraser,
    Eye,
    EyeOff,
    Fingerprint,
    Grid3x3,
    Lasso,
    Layers as LayersIcon,
    LoaderCircle,
    Maximize,
    Minus,
    MoonStar,
    MousePointer2,
    PaintBucket,
    Palette,
    Pentagon,
    Pipette,
    Plus,
    Rainbow,
    Redo2,
    RotateCcw,
    ScanEye,
    SlidersHorizontal,
    Square,
    Stamp,
    SunMedium,
    Tag,
    Triangle,
    Undo2,
    Wand2,
    X,
} from '@lucide/vue';
import type { Component } from 'vue';
import { useEventListener, useLocalStorage, useMediaQuery } from '@vueuse/core';
import { computed, ref, shallowRef, watch } from 'vue';
import WorkspaceShell from '@/components/common/WorkspaceShell.vue';
import {
    makeLayeredFile,
    openLayeredFile,
} from '@/components/graphic/layeredFile';
import LayerPanels from '@/components/graphic/LayerPanels.vue';
import LayerStage from '@/components/graphic/LayerStage.vue';
import { useLayerWorkspace } from '@/components/graphic/useLayerWorkspace';
import { Button } from '@/components/ui/button';
import {
    driveRefOf,
    photoOriginal,
    replacePhotoEdit,
    savePhotoEdit,
    savePhotoPart,
} from '@/lib/drive';
import type { DriveFile } from '@/lib/drive';
import { drawEffect } from '@/lib/graphic/effects';
import type { Effect } from '@/lib/graphic/effects';
import { flatten } from '@/lib/graphic/fabric';
import { newFilter } from '@/lib/graphic/filters';
import type { Filter } from '@/lib/graphic/filters';
import { anyLayers, copyOf } from '@/lib/graphic/layers';
import type { Layer, Layers } from '@/lib/graphic/layers';
import type { HideStyle, Histogram, PhotoEdit, Size } from '@/lib/photo';
import {
    developPhoto,
    fullEdit,
    heldRatio,
    isUnedited,
    MARK_COLOURS,
    newHidden,
    outputSize,
    renderPhoto,
    saveScale,
    UNEDITED,
    writePicture,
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
//
// It takes the whole page (the Media app's /media/{file}) or the whole
// screen over where it was opened (WorkspaceShell): its tools down the
// side, the picture as large as it goes and zoomed in on, what the tool in
// hand does beside it, and saving under that.

const props = defineProps<{
    src: string;
    /** A page of its own, rather than over the one it was opened from. */
    page?: boolean;
}>();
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
/**
 * The photo of a layered file made elsewhere (GIMP, Krita), held by the page:
 * kept in the Drive as the photo the edit is made from once it is saved.
 */
const heldPhoto = ref<string | null>(null);
/** The Drive picture opened, to put the edit in its place; null for any other. */
const opened = ref<string | null>(null);
const begun = ref<PhotoEdit>(UNEDITED);
const edit = ref<PhotoEdit>(UNEDITED);
const loading = ref(false);
const saving = ref(false);
const error = ref('');
const comparing = ref(false);
/** The Drive file's name, said above the picture. */
const fileName = ref('');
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

const {
    record,
    restart,
    canUndo,
    canRedo,
    undo: undoNow,
    redo: redoNow,
} = usePhotoHistory(edit, ratio);

// A stroke still being kept is kept first: undo goes back from after it
const undo = async () => {
    await paint.idle();
    undoNow();
};
const redo = async () => {
    await paint.idle();
    redoNow();
};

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
    chosenLayer.value = null;
    selection.none();
    selection.tool.value = null;
    paint.reset();
    workspace.cutout.stop();
    heldPhoto.value = null;
    zoom.value = 1;
    fileName.value = '';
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
            // A layered file is never replaced by a flat picture: saved, it is kept beside
            opened.value = found.file.layered ? null : found.file.ref_id;
            fileName.value = found.file.name;
            wasEdited.value = found.source !== null;
            start = fullEdit(found.edit);

            // One made elsewhere is read here: its bottom layer the photo
            if (found.file.layered && !found.source) {
                const bytes = new Uint8Array(
                    await (await fetch(found.file.url)).arrayBuffer(),
                );
                const read = await openLayeredFile(bytes);
                url = read.photo;
                heldPhoto.value = read.photo;
                mime.value = 'image/png';
                source.value = null;
                // As read: its pictures are the page's until it is saved
                start = read.layers
                    ? { ...UNEDITED, layers: read.layers }
                    : UNEDITED;
            }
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

// ---- zooming in ----

/** How much larger than fitting it is shown: 1 fits the stage. */
const zoom = ref(1);
/** Screen pixels to a picture's pixel while it fits, as the stage says. */
const fit = ref(1);
/** Never closer than four screen pixels to each of the picture's. */
const mostZoom = computed(() => Math.max(1, 4 / fit.value));
const percent = computed(() => Math.round(fit.value * zoom.value * 100));
const zoomTo = (value: number) => {
    zoom.value = Math.min(mostZoom.value, Math.max(1, value));
};
const zoomIn = () => zoomTo(zoom.value * 1.5);
const zoomOut = () => zoomTo(zoom.value / 1.5);
// A phone has no zoom buttons: there it always fits
const wide = useMediaQuery('(min-width: 640px)');
watch(wide, (now) => !now && zoomTo(1));

/** Each of its pixels one of the screen's. */
const actualSize = () => zoomTo(1 / fit.value);

/** Ctrl (or ⌘) and the wheel zoom, as in other editors; the wheel alone scrolls. */
const onWheel = (event: WheelEvent) => {
    if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        zoomTo(zoom.value * (event.deltaY < 0 ? 1.15 : 1 / 1.15));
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

type Tool = 'crop' | 'adjust' | 'hide' | 'mark' | 'layers';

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
    {
        id: 'layers',
        label: 'Layers',
        icon: LayersIcon,
        count: () => edit.value.layers?.items.length ?? 0,
    },
];

// ---- layers over it ----

/** The photo as developed, shown under its layers; made again when the develop tools change it. */
const developed = shallowRef<HTMLCanvasElement | null>(null);
/** The size layers are placed in: the developed photo at its own scale. */
const developedSize = ref<Layers['size'] | null>(null);

/** Not larger than this across, shown under the layers: saving draws it again at full size. */
const PREVIEW_SIDE = 2048;

/** What the develop tools make of it: everything in the edit but its layers. */
const developKey = computed(() =>
    JSON.stringify({ ...edit.value, layers: undefined }),
);

const develop = async () => {
    if (!image.value || tool.value !== 'layers') {
        return;
    }

    const full = outputSize(size.value, edit.value);
    const scale = Math.min(
        1,
        PREVIEW_SIDE / Math.max(full.width, full.height, 1),
    );
    const made = await developPhoto(image.value, size.value, edit.value, scale);
    developed.value = made;
    developedSize.value = {
        width: Math.round(made.width / scale),
        height: Math.round(made.height / scale),
    };
};
watch([tool, developKey, image], develop);

/** The layers as kept, or none yet, in the developed photo's size. */
const layers = computed<Layers | null>(
    () =>
        edit.value.layers ??
        (developedSize.value ? { size: developedSize.value, items: [] } : null),
);

const setLayers = (now: Layers) => {
    const { layers: _gone, ...rest } = edit.value;
    edit.value = anyLayers(now) ? { ...rest, layers: now } : rest;
};

const workspace = useLayerWorkspace({
    base: developed,
    layers,
    setLayers,
    record: () => record(),
    name: fileName,
    fullPhoto: () =>
        developPhoto(
            image.value!,
            size.value,
            edit.value,
            saveScale(size.value, edit.value, mime.value),
        ),
    active: () => open.value && tool.value === 'layers',
});
const { chosen: chosenLayer, selection, paint } = workspace;
const layerKey = workspace.key;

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

    if (layerKey(event, command, key)) {
        return;
    }

    const down = event.type === 'keydown';

    if (command && key === 'z') {
        event.preventDefault();

        if (down) {
            void (event.shiftKey ? redo : undo)();
        }
    } else if (command && key === 'y') {
        event.preventDefault();

        if (down) {
            void redo();
        }
    } else if (key === '\\') {
        comparing.value = down;
    } else if (command && (key === '=' || key === '+')) {
        event.preventDefault();

        if (down) {
            zoomIn();
        }
    } else if (command && key === '-') {
        event.preventDefault();

        if (down) {
            zoomOut();
        }
    } else if (command && key === '0') {
        event.preventDefault();

        if (down) {
            zoomTo(1);
        }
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
    () =>
        // A layered file from elsewhere is a picture to make, as it is
        heldPhoto.value !== null ||
        JSON.stringify(edit.value) !== JSON.stringify(begun.value),
);

/**
 * The picture to keep: the photo as its edit makes it, and its layers laid
 * over it at the same size.
 */
const make = async (picture: HTMLImageElement) => {
    const over = edit.value.layers;

    if (!over || !anyLayers(over)) {
        return {
            made: await renderPhoto(
                picture,
                size.value,
                edit.value,
                mime.value,
            ),
            layered: null,
        };
    }

    const base = await developPhoto(
        picture,
        size.value,
        edit.value,
        saveScale(size.value, edit.value, mime.value),
    );
    const merged = await flatten(base, over);

    return {
        made: await writePicture(merged, edit.value, mime.value),
        layered: keepLayered.value
            ? await makeLayeredFile(base, over, merged)
            : null,
    };
};

/** A layered file (.ora) kept beside the picture, while it has layers. */
const keepLayered = useLocalStorage('photo-editor.keep-layered', true);
const hasLayers = computed(() => anyLayers(edit.value.layers));

/**
 * Before saving: what was painted on this page kept in the Drive, and the
 * photo of a layered file made elsewhere too, as what the edit is made from.
 */
const keepHeld = async () => {
    if (edit.value.layers) {
        edit.value = {
            ...edit.value,
            layers: await paint.keepPainted(edit.value.layers),
        };
    }

    if (heldPhoto.value) {
        const blob = await (await fetch(heldPhoto.value)).blob();
        const file = await savePhotoPart(
            blob,
            fileName.value.replace(/\.[a-z0-9]+$/i, '') || 'Photo',
        );
        source.value = { ref: file.ref_id, url: file.url };
        heldPhoto.value = null;
    }
};

const save = async () => {
    if (!image.value) {
        return;
    }

    saving.value = true;
    error.value = '';

    try {
        await paint.idle();
        await keepHeld();

        if (replacing.value && opened.value) {
            const { made, layered } = await make(image.value);
            const file = await replacePhotoEdit(
                made.blob,
                opened.value,
                edit.value,
                layered,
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
            const { made, layered } = await make(image.value).catch(
                (thrown) => {
                    throw (thrown as Error).name === 'SecurityError'
                        ? new Error(
                              'This picture is from another site, so it can’t be edited here. Add it to your Drive first.',
                          )
                        : thrown;
                },
            );
            const file = await savePhotoEdit(
                made.blob,
                source.value?.ref ?? null,
                edit.value,
                layered,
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
    <WorkspaceShell
        v-model:open="open"
        :page="page"
        title="Edit photo"
        description="Crop, turn, adjust and mark it. The original stays in your Drive, so you can come back to it."
        data-test="photo-editor"
        @keydown="onKey"
        @keyup="onKey"
    >
        <!-- Leaving, the photo's name, undoing, zooming, comparing -->
        <header
            class="flex h-12 shrink-0 items-center gap-1 border-b px-2"
            data-test="photo-top"
        >
            <Tip :text="page ? 'Back' : 'Close (Esc)'">
                <Button
                    variant="ghost"
                    size="icon"
                    :aria-label="page ? 'Back' : 'Close'"
                    data-test="photo-close"
                    @click="open = false"
                >
                    <ArrowLeft v-if="page" class="size-4" />
                    <X v-else class="size-4" />
                </Button>
            </Tip>
            <div class="mr-2 min-w-0">
                <p class="text-sm leading-tight font-medium">Edit photo</p>
                <p
                    class="text-muted-foreground max-w-[40vw] truncate text-xs leading-tight"
                >
                    {{ fileName || 'A picture' }}
                </p>
            </div>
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
            <Tip text="Reset to original">
                <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Reset to original"
                    :disabled="!image || isUnedited(edit)"
                    data-test="photo-reset"
                    @click="reset"
                >
                    <RotateCcw class="size-4" />
                </Button>
            </Tip>

            <div class="ml-auto flex items-center gap-1">
                <Tip text="Hold to see the original (or hold \)">
                    <button
                        type="button"
                        class="hover:bg-accent flex h-8 touch-none items-center gap-1.5 rounded-md border px-2 text-xs select-none"
                        :class="comparing && 'ring-primary ring-2'"
                        :aria-pressed="comparing"
                        data-test="photo-compare"
                        @contextmenu.prevent
                        @pointerdown="
                            ($event.currentTarget as Element).setPointerCapture(
                                $event.pointerId,
                            );
                            comparing = true;
                        "
                        @pointerup="comparing = false"
                        @pointercancel="comparing = false"
                    >
                        <Eye class="size-3.5" />
                        <span class="hidden sm:inline">Hold to compare</span>
                    </button>
                </Tip>
                <div
                    class="hidden items-center rounded-md border sm:flex"
                    role="group"
                    aria-label="Zoom"
                >
                    <Tip text="Zoom out (Ctrl+−)">
                        <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label="Zoom out"
                            :disabled="zoom <= 1"
                            data-test="photo-zoom-out"
                            @click="zoomOut"
                        >
                            <Minus class="size-3.5" />
                        </Button>
                    </Tip>
                    <Tip
                        text="Actual size: one of its pixels to one of the screen's"
                    >
                        <button
                            type="button"
                            class="hover:bg-accent h-8 w-14 text-xs tabular-nums"
                            data-test="photo-zoom"
                            @click="actualSize"
                        >
                            {{ percent }}%
                        </button>
                    </Tip>
                    <Tip text="Zoom in (Ctrl+=)">
                        <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label="Zoom in"
                            :disabled="zoom >= mostZoom"
                            data-test="photo-zoom-in"
                            @click="zoomIn"
                        >
                            <Plus class="size-3.5" />
                        </Button>
                    </Tip>
                    <Tip text="Fit (Ctrl+0)">
                        <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label="Fit"
                            :disabled="zoom === 1"
                            data-test="photo-zoom-fit"
                            @click="zoomTo(1)"
                        >
                            <Maximize class="size-3.5" />
                        </Button>
                    </Tip>
                </div>
            </div>
        </header>

        <!-- On a phone, one column scrolled as a whole, the picture held at the top -->
        <div
            class="flex min-h-0 flex-1 flex-col overflow-y-auto @4xl:flex-row @4xl:overflow-hidden"
        >
            <!-- The tools, one at a time: down the side, or under the picture on a phone -->
            <div
                class="order-2 flex shrink-0 gap-1 border-b p-1.5 @4xl:order-1 @4xl:w-[4.5rem] @4xl:flex-col @4xl:border-r @4xl:border-b-0"
                role="tablist"
                aria-label="Tools"
                aria-orientation="vertical"
            >
                <button
                    v-for="each in tools"
                    :key="each.id"
                    type="button"
                    role="tab"
                    class="relative flex flex-1 flex-col items-center gap-0.5 rounded-md py-1.5 text-[11px] @4xl:flex-none @4xl:py-2"
                    :class="
                        tool === each.id
                            ? 'bg-primary/10 text-primary font-medium'
                            : 'text-muted-foreground hover:bg-accent hover:text-foreground'
                    "
                    :aria-selected="tool === each.id"
                    :data-test="`photo-tab-${each.id}`"
                    @click="tool = each.id"
                >
                    <component :is="each.icon" class="size-5" />
                    {{ each.label }}
                    <span
                        v-if="each.count()"
                        class="bg-primary text-primary-foreground absolute top-0.5 right-1 rounded-full px-1 text-[9px] leading-tight"
                        >{{ each.count() }}</span
                    >
                </button>
            </div>

            <!-- The picture, as large as it goes -->
            <div
                class="bg-muted sticky top-0 z-10 order-1 h-[38dvh] min-w-0 shrink-0 @2xl:h-[50dvh] @4xl:relative @4xl:top-auto @4xl:order-2 @4xl:h-auto @4xl:flex-1 @4xl:shrink"
                data-test="photo-stage-area"
                @wheel="onWheel"
            >
                <div
                    v-if="loading"
                    class="flex size-full items-center justify-center"
                >
                    <LoaderCircle
                        class="text-muted-foreground size-6 animate-spin"
                    />
                </div>
                <!-- Its layers: the photo as developed under them, not changed here -->
                <template v-else-if="tool === 'layers'">
                    <LayerStage
                        v-if="developed && layers"
                        :workspace="workspace"
                        :base="developed"
                        :layers="layers"
                        :zoom="zoom"
                        @update:layers="setLayers"
                        @settle="record"
                        @fit="fit = $event"
                    />
                    <div
                        v-else
                        class="flex size-full items-center justify-center"
                    >
                        <LoaderCircle
                            class="text-muted-foreground size-6 animate-spin"
                        />
                    </div>
                </template>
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
                    :zoom="zoom"
                    @settle="record"
                    @compare="comparing = $event"
                    @measured="histogram = $event"
                    @fit="fit = $event"
                />
            </div>

            <!-- What the tool in hand does, and keeping it -->
            <div
                class="order-3 flex min-w-0 flex-col @4xl:min-h-0 @4xl:w-80 @4xl:flex-none @4xl:border-l"
            >
                <div class="p-4 @4xl:min-h-0 @4xl:flex-1 @4xl:overflow-y-auto">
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
                    <LayerPanels
                        v-if="tool === 'layers' && layers"
                        :workspace="workspace"
                        :base="developed"
                        :layers="layers"
                        @settle="record"
                        @develop="tool = 'adjust'"
                    />
                    <PhotoMarkPanel
                        v-show="tool === 'mark'"
                        v-model:edit="edit"
                        v-model:mark="markChosen"
                        v-model:colour="markColour"
                        @settle="record"
                    />
                </div>

                <div class="bg-background shrink-0 space-y-2 border-t p-3">
                    <p
                        v-if="error"
                        class="bg-destructive/10 text-destructive rounded-md px-3 py-2 text-sm"
                        data-test="photo-error"
                    >
                        {{ error }}
                    </p>
                    <label
                        v-if="hasLayers"
                        class="text-muted-foreground flex items-center gap-1.5 text-xs"
                    >
                        <input
                            v-model="keepLayered"
                            type="checkbox"
                            data-test="photo-keep-layered"
                        />
                        Keep a layered file (.ora) beside it, for GIMP and Krita
                    </label>
                    <PhotoSaveBar
                        v-model:edit="edit"
                        v-model:save-as="saveAs"
                        narrow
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
                </div>
            </div>
        </div>
    </WorkspaceShell>
</template>
