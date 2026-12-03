<script setup lang="ts">
import {
    ArrowLeft,
    Blend,
    Crop as CropIcon,
    Eye,
    EyeOff,
    Grid3x3,
    Layers as LayersIcon,
    LoaderCircle,
    Maximize,
    Minus,
    Plus,
    Redo2,
    RotateCcw,
    Settings2,
    Shapes,
    SlidersHorizontal,
    Square,
    Tag,
    Type,
    Undo2,
    X,
} from '@lucide/vue';
import type { Component } from 'vue';
import {
    useElementSize,
    useEventListener,
    useLocalStorage,
    useMediaQuery,
} from '@vueuse/core';
import { computed, nextTick, ref, shallowRef, watch } from 'vue';
import WorkspaceShell from '@/components/common/WorkspaceShell.vue';
import {
    makeLayeredFile,
    openLayeredFile,
} from '@/components/graphic/layeredFile';
import CutoutPanel from '@/components/graphic/CutoutPanel.vue';
import EditorMenus from '@/components/graphic/EditorMenus.vue';
import EffectsShelf from '@/components/graphic/EffectsShelf.vue';
import LayerAdd from '@/components/graphic/LayerAdd.vue';
import LayerBlend from '@/components/graphic/LayerBlend.vue';
import LayerPanels from '@/components/graphic/LayerPanels.vue';
import LayerSettings from '@/components/graphic/LayerSettings.vue';
import LayerStack from '@/components/graphic/LayerStack.vue';
import LayerStage from '@/components/graphic/LayerStage.vue';
import PaintPanel from '@/components/graphic/PaintPanel.vue';
import SelectionPanel from '@/components/graphic/SelectionPanel.vue';
import { useDarkPopups } from '@/components/graphic/useDarkPopups';
import { useLayerWorkspace } from '@/components/graphic/useLayerWorkspace';
import { useToolFamilies } from '@/components/graphic/useToolFamilies';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from '@/components/ui/popover';
import ColourChip from '@/features/boards/inspector/ColourChip.vue';
import {
    driveRefOf,
    photoOriginal,
    replacePhotoEdit,
    savePhotoEdit,
    savePhotoPart,
} from '@/lib/drive';
import type { DriveFile } from '@/lib/drive';
import { flatten } from '@/lib/graphic/fabric';
import {
    anyLayers,
    changed as changedLayer,
    SHAPES,
} from '@/lib/graphic/layers';
import type { Layer, Layers } from '@/lib/graphic/layers';
import type { HideStyle, Histogram, PhotoEdit, Size } from '@/lib/photo';
import {
    developPhoto,
    fullEdit,
    heldRatio,
    histogramOf,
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
import { usePhotoMenus } from './composables/usePhotoMenus';
import { usePhotoTurn } from './composables/usePhotoTurn';
import PhotoAdjustPanel from './PhotoAdjustPanel.vue';
import PhotoCropPanel from './PhotoCropPanel.vue';
import PhotoHistory from './PhotoHistory.vue';
import PhotoMarkPanel from './PhotoMarkPanel.vue';
import PhotoSaveButton from './PhotoSaveButton.vue';
import PhotoSaveOptions from './PhotoSaveOptions.vue';
import PhotoStage from './PhotoStage.vue';
import Tip from '@/components/common/Tip.vue';

// A picture cropped, turned, flipped, lightened and marked -- its parts
// numbered, named and pointed at -- wherever pictures are: a note, a board,
// the Drive. Saving keeps a new picture in the Drive beside
// the original, which is where the next edit starts from: the crop is never
// lost. Every change can be undone, and the original held up to compare.
//
// It takes the whole page (the Media app's /media/{file}) or the whole
// screen over where it was opened (WorkspaceShell), dark whatever the app's
// theme. Where there is room (`desk`) it is laid out as other editors are:
// menus along the top with Save, what the tool in hand is set to under them,
// every tool in one column, and beside the picture Develop, Properties and
// History over the layers, which are always there. On a phone it is one
// column: the picture, the tools, what the tool in hand does, and saving.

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
const heldAt = computed(() =>
    heldRatio(ratio.value, size.value, edit.value.rotate),
);

const {
    record,
    restart,
    steps,
    at: stepAt,
    goTo,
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
const goToStep = async (step: number) => {
    await paint.idle();
    goTo(step);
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
    side.value = 'develop';
    developed.value = null;
    developedSize.value = null;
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

/**
 * The layers are on the stage: while they are worked on, and while the photo
 * under them is developed, when there are any.
 */
const layersOut = computed(
    () =>
        tool.value === 'layers' ||
        (tool.value === 'adjust' && anyLayers(edit.value.layers)),
);

const developOnce = async () => {
    if (!image.value) {
        return;
    }

    const full = outputSize(size.value, edit.value);
    const scale = Math.min(
        1,
        PREVIEW_SIDE / Math.max(full.width, full.height, 1),
    );
    const picture = image.value;
    const made = await developPhoto(picture, size.value, edit.value, scale);

    // Another picture opened meanwhile
    if (picture !== image.value) {
        return;
    }

    developed.value = made;
    developedSize.value = {
        width: Math.round(made.width / scale),
        height: Math.round(made.height / scale),
    };

    if (measuring.value) {
        histogram.value = histogramOf(
            made.getContext('2d')!.getImageData(0, 0, made.width, made.height),
        );
    }
};

/** Developed again for each change, one at a time: the last change is always seen. */
let developing: Promise<void> | null = null;
let again = false;
const develop = (): Promise<void> => {
    if (!layersOut.value) {
        return Promise.resolve();
    }

    again = true;
    developing ??= (async () => {
        try {
            while (again) {
                again = false;
                await developOnce();
                // The page drawn between two: a slider keeps moving
                await new Promise((resolve) => requestAnimationFrame(resolve));
            }
        } finally {
            developing = null;
        }
    })();

    return developing;
};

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
    record: (name) => record(name),
    name: fileName,
    lie: () =>
        JSON.stringify([
            edit.value.crop,
            edit.value.rotate,
            edit.value.flipX,
            edit.value.flipY,
            edit.value.angle,
            edit.value.shape,
        ]),
    fullPhoto: () =>
        developPhoto(
            image.value!,
            size.value,
            edit.value,
            saveScale(size.value, edit.value, mime.value),
        ),
    active: () => open.value && layersOut.value,
});
const { chosen: chosenLayer, selection, paint } = workspace;
const layerKey = workspace.key;

// ---- where there is room, or on a phone ----

const frame = ref<HTMLElement>();
const { width: frameWidth } = useElementSize(frame);
/** Room for the tools, the picture and the panels side by side. */
const desk = computed(() =>
    frameWidth.value ? frameWidth.value >= 896 : window.innerWidth >= 1200,
);
useDarkPopups(() => open.value);

/** What is beside the picture, over the layers. */
type Side = 'develop' | 'properties' | 'history';
const side = ref<Side>('develop');
const sides: { id: Side; label: string }[] = [
    { id: 'develop', label: 'Develop' },
    { id: 'properties', label: 'Properties' },
    { id: 'history', label: 'History' },
];

/** How the pixels lie is being looked at. */
const measuring = computed(
    () =>
        expertOpen.value &&
        (desk.value ? side.value === 'develop' : tool.value === 'adjust'),
);
watch([layersOut, developKey, image, measuring], develop);

/** The layers brought out on the stage, once they are there. */
const openLayers = async () => {
    tool.value = 'layers';
    await nextTick();
    await develop();
};

/** A tool for the photo itself taken up. */
const pick = (id: 'crop' | 'hide' | 'mark') => {
    tool.value = id;
    // A mark has words to type; the other two have all they need over the picture
    side.value = id === 'mark' ? 'properties' : 'develop';
};

const showSide = (id: Side) => {
    side.value = id;

    if (id === 'develop' && tool.value !== 'layers') {
        tool.value = 'adjust';
    } else if (
        id === 'properties' &&
        tool.value !== 'layers' &&
        tool.value !== 'mark'
    ) {
        void openLayers();
    }
};

/** A layer, or the photo, clicked in the list: what it is set to. */
const showProperties = () => {
    side.value = 'properties';

    if (tool.value !== 'layers') {
        void openLayers();
    }
};

const families = useToolFamilies(workspace);
const { held, heldFamily } = families;

/** A tool for the layers taken up: what is done with what it chooses is under Properties. */
const hold = (hand: (typeof held)['value']['hand']) => {
    tool.value = 'layers';
    families.takeUp(hand);

    if (hand.kind === 'select') {
        side.value = 'properties';
    }
};

// A layer chosen, in the list or on the stage: its settings beside it --
// not one a brush has just made, or the panel would change under the hand
watch(chosenLayer, (id) => {
    if (!id || !desk.value) {
        return;
    }

    if (tool.value !== 'layers') {
        void openLayers();
    }

    if (!paint.tool.value) {
        side.value = 'properties';
    }
});

const layerChosen = computed(() =>
    layers.value?.items.find((each) => each.id === chosenLayer.value),
);
const changeLayer = (patch: Partial<Layer>, whole: boolean) => {
    workspace.layerItems.value = workspace.layerItems.value.map((each) =>
        each.id === chosenLayer.value ? changedLayer(each, patch) : each,
    );

    if (whole) {
        record();
    }
};

/** Something is about to be laid over it: the tool in hand put down, so it can be moved. */
const beforeAdding = async () => {
    families.takeUp({ kind: 'move' });
    await openLayers();
};

/** Adding a layer, for the tools and the menus too. */
const adding = shallowRef<InstanceType<typeof LayerAdd> | null>(null);
const keepAdding = (made: unknown) => {
    adding.value = made as InstanceType<typeof LayerAdd> | null;

    if (adding.value) {
        workspace.panel.value = adding.value;
    }
};

/** The size layers are placed in, before they have been out on the stage. */
const placed = computed<Layers['size']>(() => {
    if (layers.value) {
        return layers.value.size;
    }

    const full = outputSize(size.value, edit.value);

    return { width: Math.round(full.width), height: Math.round(full.height) };
});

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

    // A tool's letter takes it up from the photo's own tools too
    const typing = (event.target as HTMLElement | null)?.closest?.(
        'input, textarea, select, [contenteditable="true"]',
    );
    const wanted =
        desk.value && !layersOut.value && !typing && !command && !event.altKey
            ? workspace.handTools.find(
                  (each) => each.key === key && !!each.shift === event.shiftKey,
              )
            : undefined;

    if (wanted) {
        event.preventDefault();

        if (event.type === 'keydown' && image.value) {
            hold(wanted.hand);
        }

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

// ---- every tool, down the side ----

/** The photo's own tools and what is laid over it, among the layers' tools. */
const rail = computed(() => {
    const inHand = tool.value === 'layers';
    const own = (
        id: 'crop' | 'hide' | 'mark',
        label: string,
        icon: Component,
        group = false,
    ) => ({
        id: id as string,
        label,
        icon,
        group,
        more: false,
        held: tool.value === id,
        test: `photo-tab-${id}`,
        take: () => pick(id) as void,
    });
    const of = families.families.map((family) => {
        const front = families.frontOf(family);

        return {
            id: family.id,
            label: families.keysOf(family),
            icon: front.icon,
            group: ['eyedropper'].includes(family.id),
            more: family.tools.length > 1,
            held: inHand && heldFamily.value === family,
            // One of a kind goes by its own name; the rest by the family's
            test:
                family.tools.length > 1
                    ? `tool-${family.id}`
                    : families.testId(front.hand),
            take: () => hold(front.hand) as void,
        };
    });
    const after = of.findIndex((each) => each.id === 'wand') + 1;

    return [
        ...of.slice(0, after),
        own('crop', 'Crop and straighten', CropIcon),
        ...of.slice(after),
        {
            id: 'text',
            label: 'Add words',
            icon: Type as Component,
            group: true,
            more: false,
            held: false,
            test: 'layer-add-text',
            take: () => void adding.value?.addText(),
        },
        {
            id: 'shape',
            label: 'Add a shape',
            icon: Shapes as Component,
            group: false,
            more: false,
            held: false,
            test: 'layer-add-shape',
            take: () => {},
        },
        own('mark', 'Number, label and point at things', Tag),
        own('hide', 'Hide part of it', EyeOff),
    ];
});

const paintColour = (which: 'colour' | 'colour2', colour: string) => {
    paint.settings.value = { ...paint.settings.value, [which]: colour };
};

// ---- its menus ----

const optionsOpen = ref(false);
const { turnBy, flipAcross } = usePhotoTurn(edit, ratio, () => record());

const menus = usePhotoMenus({
    workspace,
    layers,
    adding,
    record: (name) => record(name),
    ready: () => !!image.value,
    page: () => !!props.page,
    changed: () => changed.value,
    saving: () => saving.value,
    replaceable: () => opened.value !== null,
    unedited: () => isUnedited(edit.value),
    canUndo,
    canRedo,
    zoomed: () => zoom.value > 1,
    openLayers,
    saveAs: (how) => {
        saveAs.value = how;
        void save();
    },
    showSaveOptions: () => {
        // Once the menu has gone, or its closing would close this too
        setTimeout(() => (optionsOpen.value = true), 50);
    },
    close: () => {
        open.value = false;
    },
    undo,
    redo,
    reset,
    turnBy,
    flipAcross,
    pick,
    develop: () => showSide('develop'),
    properties: () => {
        side.value = 'properties';
    },
    zoomIn,
    zoomOut,
    actualSize,
    fit: () => zoomTo(1),
});

/** How large it comes out, said under the picture and on the save options. */
const comesOut = computed(() => {
    const out = outputSize(
        size.value,
        edit.value,
        saveScale(size.value, edit.value, mime.value),
    );

    return `${out.width} × ${out.height}`;
});

// Last, once everything it uses is set up
watch(open, (now) => now && begin(), { immediate: true });
</script>
<template>
    <WorkspaceShell
        v-model:open="open"
        :page="page"
        title="Edit photo"
        description="Crop, turn, adjust and mark it. The original stays in your Drive, so you can come back to it."
        class="dark bg-background text-foreground"
        data-test="photo-editor"
        @keydown="onKey"
        @keyup="onKey"
    >
        <div ref="frame" class="flex min-h-0 flex-1 flex-col">
            <!-- Leaving, the menus, undoing, saving -->
            <header
                v-if="desk"
                class="flex h-11 shrink-0 items-center gap-1 border-b px-2"
                data-test="photo-top"
            >
                <Tip :text="page ? 'Back' : 'Close (Esc)'">
                    <Button
                        variant="ghost"
                        size="icon-sm"
                        :aria-label="page ? 'Back' : 'Close'"
                        data-test="photo-close"
                        @click="open = false"
                    >
                        <ArrowLeft v-if="page" class="size-4" />
                        <X v-else class="size-4" />
                    </Button>
                </Tip>
                <EditorMenus :menus="menus" />
                <p
                    class="text-muted-foreground mx-2 min-w-0 flex-1 truncate text-center text-xs"
                    data-test="photo-name"
                >
                    {{ fileName || 'A picture' }}
                </p>
                <Tip text="Undo (Ctrl+Z)">
                    <Button
                        variant="ghost"
                        size="icon-sm"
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
                        size="icon-sm"
                        aria-label="Redo"
                        :disabled="!canRedo"
                        data-test="photo-redo"
                        @click="redo"
                    >
                        <Redo2 class="size-4" />
                    </Button>
                </Tip>
                <Tip text="Size and format"
                    ><span class="inline-flex shrink-0"
                        ><Popover v-model:open="optionsOpen">
                            <PopoverTrigger as-child>
                                <Button
                                    variant="ghost"
                                    size="icon-sm"
                                    aria-label="Size and format"
                                    :disabled="!image"
                                    data-test="photo-save-options"
                                >
                                    <Settings2 class="size-4" />
                                </Button>
                            </PopoverTrigger>

                            <PopoverContent align="end" class="w-80 p-3">
                                <PhotoSaveOptions
                                    v-model:edit="edit"
                                    :image="image"
                                    :size="size"
                                    :mime="mime"
                                    @settle="record"
                                />
                                <label
                                    v-if="hasLayers"
                                    class="text-muted-foreground mt-3 flex items-center gap-1.5 text-xs"
                                >
                                    <input
                                        v-model="keepLayered"
                                        type="checkbox"
                                        data-test="photo-keep-layered"
                                    />
                                    Keep a layered file (.ora) beside it, for
                                    GIMP and Krita
                                </label>
                            </PopoverContent>
                        </Popover></span
                    ></Tip
                >
                <PhotoSaveButton
                    v-model:save-as="saveAs"
                    small
                    :ready="!!image"
                    :changed="changed"
                    :saving="saving"
                    :opened="opened"
                    :replacing="replacing"
                    @save="save"
                />
            </header>

            <!-- On a phone: leaving, its name, undoing, comparing -->
            <header
                v-else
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
                                (
                                    $event.currentTarget as Element
                                ).setPointerCapture($event.pointerId);
                                comparing = true;
                            "
                            @pointerup="comparing = false"
                            @pointercancel="comparing = false"
                        >
                            <Eye class="size-3.5" />
                            <span class="hidden sm:inline"
                                >Hold to compare</span
                            >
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

            <!-- What the tool in hand is set to -->
            <div
                v-if="desk"
                class="flex h-11 shrink-0 items-center gap-4 overflow-x-auto border-b px-3 text-xs"
                data-test="photo-bar"
            >
                <template v-if="tool === 'crop'">
                    <span class="flex shrink-0 items-center gap-2 font-medium">
                        <CropIcon class="text-primary size-4" /> Crop
                    </span>
                    <PhotoCropPanel
                        v-model:edit="edit"
                        v-model:ratio="ratio"
                        bar
                        :size="size"
                        @settle="record"
                    />
                </template>
                <template v-else-if="tool === 'hide'">
                    <span class="flex shrink-0 items-center gap-2 font-medium">
                        <EyeOff class="text-primary size-4" /> Hide
                    </span>
                    <div class="flex gap-0.5">
                        <button
                            v-for="each in hideStyles"
                            :key="each.style"
                            type="button"
                            class="hover:bg-accent flex items-center gap-1.5 rounded-md border px-2 py-0.5 whitespace-nowrap"
                            :data-test="`hide-${each.style}`"
                            @click="hideArea(each.style)"
                        >
                            <component :is="each.icon" class="size-3.5" />
                            {{ each.label }}
                        </button>
                    </div>
                    <span class="text-muted-foreground shrink-0">
                        Cover a face, a number plate or a password. A black box
                        hides text for certain.
                    </span>
                </template>
                <template v-else-if="tool === 'mark'">
                    <span class="flex shrink-0 items-center gap-2 font-medium">
                        <Tag class="text-primary size-4" /> Mark
                    </span>
                    <span class="text-muted-foreground shrink-0">
                        Numbers, labels and arrows, added and named under
                        Properties.
                    </span>
                </template>
                <template v-else-if="tool === 'adjust'">
                    <span class="flex shrink-0 items-center gap-2 font-medium">
                        <SlidersHorizontal class="text-primary size-4" />
                        Develop
                    </span>
                    <span class="text-muted-foreground shrink-0">
                        The photo’s own light and colour, under everything laid
                        over it.
                    </span>
                </template>
                <template v-else>
                    <span class="flex shrink-0 items-center gap-2 font-medium">
                        <component
                            :is="held.icon"
                            class="text-primary size-4"
                        />
                        <span data-test="paint-tool-name">{{
                            held.label
                        }}</span>
                    </span>
                    <!-- The others of its kind -->
                    <div
                        v-if="heldFamily.tools.length > 1"
                        class="bg-muted flex shrink-0 gap-0.5 rounded-md p-0.5"
                        role="radiogroup"
                        :aria-label="heldFamily.label"
                    >
                        <Tip
                            v-for="each in heldFamily.tools"
                            :key="families.testId(each.hand)"
                            :text="
                                workspace.keyName(each)
                                    ? `${each.label} (${workspace.keyName(each)})`
                                    : each.label
                            "
                            side="bottom"
                        >
                            <button
                                type="button"
                                role="radio"
                                class="rounded p-1"
                                :class="
                                    each === held
                                        ? 'bg-background text-foreground shadow-sm'
                                        : 'text-muted-foreground hover:text-foreground'
                                "
                                :aria-label="each.label"
                                :aria-checked="each === held"
                                :aria-pressed="each === held"
                                :data-test="families.testId(each.hand)"
                                @click="hold(each.hand)"
                            >
                                <component :is="each.icon" class="size-3.5" />
                            </button>
                        </Tip>
                    </div>
                    <PaintPanel v-if="paint.tool.value" bar :paint="paint" />
                    <SelectionPanel
                        v-else-if="selection.tool.value"
                        part="tool"
                        :selection="selection"
                        :photo-masked="!!layers?.photoMask"
                    />
                    <span v-else class="text-muted-foreground shrink-0">
                        Drag a layer to move it, its corners to make it larger,
                        the handle over it to turn it. Double-click words to
                        type in them.
                    </span>
                </template>
            </div>
            <p
                v-if="desk && error"
                class="bg-destructive/15 text-destructive-on-surface shrink-0 px-3 py-2 text-sm"
                data-test="photo-error"
            >
                {{ error }}
            </p>

            <!-- On a phone, one column scrolled as a whole, the picture held at the top -->
            <div
                class="flex min-h-0 flex-1"
                :class="
                    desk
                        ? 'flex-row overflow-hidden'
                        : 'flex-col overflow-y-auto'
                "
            >
                <!-- Every tool, in one column -->
                <div
                    v-if="desk"
                    class="flex w-12 shrink-0 flex-col items-center gap-0.5 overflow-y-auto border-r py-2"
                    role="toolbar"
                    aria-label="Tools"
                    aria-orientation="vertical"
                    data-test="photo-rail"
                >
                    <template v-for="each in rail" :key="each.id">
                        <span
                            v-if="each.group"
                            class="bg-border my-1 h-px w-6 shrink-0"
                        />
                        <Tip
                            v-if="each.id === 'shape'"
                            :text="each.label"
                            side="right"
                            ><span class="inline-flex shrink-0"
                                ><DropdownMenu>
                                    <DropdownMenuTrigger as-child>
                                        <button
                                            type="button"
                                            class="text-muted-foreground hover:bg-accent hover:text-foreground shrink-0 rounded-md p-2 disabled:opacity-50"
                                            :disabled="!image"
                                            :aria-label="each.label"
                                            data-test="layer-add-shape"
                                        >
                                            <component
                                                :is="each.icon"
                                                class="size-4"
                                            />
                                        </button>
                                    </DropdownMenuTrigger>

                                    <DropdownMenuContent
                                        side="right"
                                        align="start"
                                    >
                                        <DropdownMenuItem
                                            v-for="shape in SHAPES"
                                            :key="shape.id"
                                            :data-test="`layer-shape-${shape.id}`"
                                            @select="adding?.addShape(shape.id)"
                                        >
                                            {{ shape.label }}
                                        </DropdownMenuItem>
                                    </DropdownMenuContent>
                                </DropdownMenu></span
                            ></Tip
                        >
                        <Tip v-else :text="each.label" side="right">
                            <button
                                type="button"
                                class="relative shrink-0 rounded-md p-2 disabled:opacity-50"
                                :class="
                                    each.held
                                        ? 'bg-primary text-primary-foreground'
                                        : 'text-muted-foreground hover:bg-accent hover:text-foreground'
                                "
                                :disabled="!image"
                                :aria-label="each.label"
                                :aria-pressed="each.held"
                                :data-test="each.test"
                                @click="each.take"
                            >
                                <component :is="each.icon" class="size-4" />
                                <!-- It has others behind it, in the bar over the picture -->
                                <span
                                    v-if="each.more"
                                    class="absolute right-1 bottom-1 size-0 border-b-4 border-l-4 border-b-current border-l-transparent opacity-60"
                                />
                            </button>
                        </Tip>
                    </template>
                    <div
                        class="mt-auto flex shrink-0 flex-col items-center pt-2"
                    >
                        <ColourChip
                            :colour="paint.settings.value.colour"
                            label="Colour"
                            side="right"
                            @pick="paintColour('colour', $event)"
                        />
                        <ColourChip
                            :colour="paint.settings.value.colour2"
                            label="Second colour"
                            side="right"
                            @pick="paintColour('colour2', $event)"
                        />
                    </div>
                </div>

                <!-- The tools, one at a time, under the picture on a phone -->
                <div
                    v-else
                    class="order-2 flex shrink-0 gap-1 border-b p-1.5"
                    role="tablist"
                    aria-label="Tools"
                    aria-orientation="horizontal"
                >
                    <button
                        v-for="each in tools"
                        :key="each.id"
                        type="button"
                        role="tab"
                        class="relative flex flex-1 flex-col items-center gap-0.5 rounded-md py-1.5 text-[11px]"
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
                    class="bg-muted min-w-0"
                    :class="
                        desk
                            ? 'relative flex flex-1 flex-col'
                            : 'sticky top-0 z-10 order-1 h-[38dvh] shrink-0 @2xl:h-[50dvh]'
                    "
                    data-test="photo-stage-area"
                    @wheel="onWheel"
                >
                    <div
                        class="relative min-h-0 flex-1"
                        :class="!desk && 'h-full'"
                    >
                        <div
                            v-if="loading"
                            class="flex size-full items-center justify-center"
                        >
                            <LoaderCircle
                                class="text-muted-foreground size-6 animate-spin"
                            />
                        </div>
                        <!-- Its layers, over the photo as developed -->
                        <template v-else-if="layersOut">
                            <LayerStage
                                v-if="developed && layers"
                                :workspace="workspace"
                                :base="developed"
                                :layers="layers"
                                :zoom="zoom"
                                :bare="desk || tool !== 'layers'"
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
                            <!-- Held to compare: the original over it all -->
                            <PhotoStage
                                v-if="comparing && image"
                                v-model:edit="edit"
                                class="bg-muted absolute inset-0 z-30"
                                :image="image"
                                :size="size"
                                :ratio="heldAt"
                                tool="adjust"
                                comparing
                                :mime="mime"
                                :zoom="zoom"
                            />
                        </template>
                        <PhotoStage
                            v-else-if="image"
                            v-model:edit="edit"
                            :image="image"
                            :size="size"
                            :ratio="heldAt"
                            v-model:mark="markChosen"
                            :tool="tool === 'layers' ? 'adjust' : tool"
                            :comparing="comparing"
                            :mime="mime"
                            :measure="measuring"
                            :zoom="zoom"
                            @settle="record"
                            @compare="comparing = $event"
                            @measured="histogram = $event"
                            @fit="fit = $event"
                        />
                    </div>
                    <!-- How large it comes out, comparing, zooming -->
                    <footer
                        v-if="desk"
                        class="bg-background text-muted-foreground flex h-9 shrink-0 items-center gap-3 border-t px-3 text-xs"
                        data-test="photo-status"
                    >
                        <span class="truncate tabular-nums">
                            {{ image ? `${comesOut} px` : '' }}
                        </span>
                        <div class="ml-auto flex items-center gap-2">
                            <Tip text="Hold to see the original (or hold \)">
                                <button
                                    type="button"
                                    class="hover:bg-accent flex h-7 touch-none items-center gap-1.5 rounded-md border px-2 text-xs select-none"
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
                                    <span class="hidden sm:inline"
                                        >Hold to compare</span
                                    >
                                </button>
                            </Tip>
                            <div
                                class="flex items-center"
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
                    </footer>
                </div>

                <!-- Beside it: Develop, Properties and History, over the layers -->
                <div
                    v-if="desk"
                    class="flex w-80 shrink-0 flex-col border-l"
                    data-test="photo-side"
                >
                    <div
                        class="flex shrink-0 border-b"
                        role="tablist"
                        aria-label="Panels"
                    >
                        <button
                            v-for="each in sides"
                            :key="each.id"
                            type="button"
                            role="tab"
                            class="flex-1 border-b-2 py-2.5 text-xs"
                            :class="
                                side === each.id
                                    ? 'border-primary font-medium'
                                    : 'text-muted-foreground hover:text-foreground border-transparent'
                            "
                            :aria-selected="side === each.id"
                            :data-test="
                                each.id === 'develop'
                                    ? 'photo-tab-adjust'
                                    : `photo-side-${each.id}`
                            "
                            @click="showSide(each.id)"
                        >
                            {{ each.label }}
                        </button>
                    </div>
                    <div class="min-h-0 flex-1 overflow-y-auto p-4">
                        <PhotoAdjustPanel
                            v-show="side === 'develop'"
                            v-model:edit="edit"
                            v-model:expert-open="expertOpen"
                            :image="image"
                            :size="size"
                            :histogram="histogram"
                            @settle="record"
                        />
                        <PhotoHistory
                            v-if="side === 'history'"
                            :steps="steps"
                            :at="stepAt"
                            @go="goToStep"
                        />
                        <template v-if="side === 'properties'">
                            <PhotoMarkPanel
                                v-if="tool === 'mark'"
                                v-model:edit="edit"
                                v-model:mark="markChosen"
                                v-model:colour="markColour"
                                @settle="record"
                            />
                            <div v-else class="flex flex-col gap-4">
                                <template v-if="layerChosen">
                                    <LayerSettings
                                        v-model:items="
                                            workspace.layerItems.value
                                        "
                                        v-model:chosen="chosenLayer"
                                        v-model:photo-filters="
                                            workspace.photoFilters.value
                                        "
                                        brief
                                        :size="placed"
                                        @settle="record"
                                    />
                                    <hr />
                                </template>
                                <template v-else-if="workspace.cutout.on">
                                    <CutoutPanel
                                        :workspace="workspace"
                                        :photo-masked="!!layers?.photoMask"
                                    />
                                    <hr />
                                </template>
                                <SelectionPanel
                                    part="actions"
                                    :selection="selection"
                                    :photo-masked="!!layers?.photoMask"
                                />
                                <hr />
                                <EffectsShelf
                                    :base="developed"
                                    @add="workspace.addEffect"
                                />
                                <LayerSettings
                                    v-if="!layerChosen"
                                    v-model:items="workspace.layerItems.value"
                                    v-model:chosen="chosenLayer"
                                    v-model:photo-filters="
                                        workspace.photoFilters.value
                                    "
                                    brief
                                    :size="placed"
                                    @settle="record"
                                />
                            </div>
                        </template>
                    </div>

                    <!-- The layers, always there -->
                    <section
                        class="flex max-h-[45%] shrink-0 flex-col border-t"
                        data-test="photo-layers"
                    >
                        <div
                            class="flex shrink-0 items-center gap-2 py-1.5 pr-2 pl-4"
                        >
                            <button
                                type="button"
                                class="flex flex-1 items-center gap-2 text-left text-xs font-medium"
                                data-test="photo-tab-layers"
                                :disabled="!image"
                                @click="
                                    hold({ kind: 'move' });
                                    side = 'properties';
                                "
                            >
                                <LayersIcon class="size-3.5" /> Layers
                                <span
                                    v-if="workspace.layerItems.value.length"
                                    class="text-muted-foreground tabular-nums"
                                    >{{
                                        workspace.layerItems.value.length
                                    }}</span
                                >
                            </button>
                            <LayerAdd
                                :ref="keepAdding"
                                v-model:items="workspace.layerItems.value"
                                v-model:chosen="chosenLayer"
                                brief
                                :size="placed"
                                :ready="beforeAdding"
                                @settle="record"
                            />
                        </div>
                        <LayerBlend
                            v-if="layerChosen"
                            row
                            class="shrink-0 px-4 pb-2"
                            :layer="layerChosen"
                            @change="changeLayer"
                            @settle="record"
                        />
                        <div class="min-h-0 overflow-y-auto px-2 pb-3">
                            <LayerStack
                                v-model:items="workspace.layerItems.value"
                                v-model:chosen="chosenLayer"
                                :size="placed"
                                @settle="record"
                                @choose="showProperties"
                                @develop="showSide('develop')"
                            />
                        </div>
                    </section>
                </div>

                <!-- On a phone: what the tool in hand does, and keeping it -->
                <div v-else class="order-3 flex min-w-0 flex-col">
                    <div class="p-4">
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
                                    Cover a face, a number plate or a password.
                                    A black box hides text for certain.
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
                                        <component
                                            :is="each.icon"
                                            class="size-4"
                                        />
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
                            Keep a layered file (.ora) beside it, for GIMP and
                            Krita
                        </label>
                        <PhotoSaveOptions
                            v-model:edit="edit"
                            :image="image"
                            :size="size"
                            :mime="mime"
                            @settle="record"
                        />
                        <PhotoSaveButton
                            v-model:save-as="saveAs"
                            :ready="!!image"
                            :changed="changed"
                            :saving="saving"
                            :opened="opened"
                            :replacing="replacing"
                            @save="save"
                        />
                    </div>
                </div>
            </div>
        </div>
    </WorkspaceShell>
</template>
