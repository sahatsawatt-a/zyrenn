<script setup lang="ts">
import RangeField from '@/components/common/RangeField.vue';
import {
    Aperture,
    Blend,
    Check,
    ChevronDown,
    Circle,
    Contrast,
    Crop as CropIcon,
    Droplet,
    Eye,
    EyeOff,
    FlipHorizontal2,
    FlipVertical2,
    Grid3x3,
    Hash,
    LoaderCircle,
    MoveUpRight,
    RectangleHorizontal,
    Redo2,
    RotateCcw,
    RotateCw,
    SlidersHorizontal,
    Square,
    Squircle,
    Sun,
    Tag,
    Thermometer,
    Undo2,
    X,
} from '@lucide/vue';
import type { Component } from 'vue';
import { useLocalStorage } from '@vueuse/core';
import { computed, ref, shallowRef, watch } from 'vue';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
} from '@/components/ui/select';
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
import type {
    HideStyle,
    Light,
    LightKey,
    MarkKind,
    MarkSize,
    PhotoEdit,
    Shape,
    Size,
} from '@/lib/photo';
import {
    flip,
    inkOn,
    MARK_COLOURS,
    newMark,
    fractionRatio,
    fullEdit,
    isUnedited,
    largestCrop,
    newHidden,
    outputSize,
    renderPhoto,
    SAVE_SIZES,
    saveScale,
    turn,
    turnedSize,
    UNEDITED,
} from '@/lib/photo';
import PhotoLooks from './PhotoLooks.vue';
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

// ---- cropping to a ratio ----

type Ratio = {
    id: string;
    label: string;
    value: number | null;
    inverse: string;
};

const ratios: Ratio[] = [
    { id: 'free', label: 'Free', value: null, inverse: 'free' },
    { id: 'original', label: 'Original', value: 0, inverse: 'original' },
    { id: '1:1', label: '1:1', value: 1, inverse: '1:1' },
    { id: '4:3', label: '4:3', value: 4 / 3, inverse: '3:4' },
    { id: '3:4', label: '3:4', value: 3 / 4, inverse: '4:3' },
    { id: '16:9', label: '16:9', value: 16 / 9, inverse: '9:16' },
    { id: '9:16', label: '9:16', value: 9 / 16, inverse: '16:9' },
];
const ratio = ref('free');

/** The ratio held to, in fractions of the picture, or none. */
const held = computed(() => {
    const chosen = ratios.find((each) => each.id === ratio.value);

    if (!chosen || chosen.value === null) {
        return null;
    }

    return chosen.value === 0
        ? 1
        : fractionRatio(
              chosen.value,
              turnedSize(size.value, edit.value.rotate),
          );
});

// ---- undo and redo ----

type Step = { edit: PhotoEdit; ratio: string };

const history = ref<Step[]>([]);
const at = ref(0);

/** Keep where the edit has got to, as one step to go back over. */
const record = () => {
    const last = history.value[at.value];

    if (
        last &&
        last.ratio === ratio.value &&
        JSON.stringify(last.edit) === JSON.stringify(edit.value)
    ) {
        return;
    }

    history.value = [
        ...history.value.slice(0, at.value + 1),
        { edit: edit.value, ratio: ratio.value },
    ];
    at.value = history.value.length - 1;
};

const goTo = (step: number) => {
    at.value = step;
    edit.value = history.value[step].edit;
    ratio.value = history.value[step].ratio;
};

const canUndo = computed(() => at.value > 0);
const canRedo = computed(() => at.value < history.value.length - 1);
const undo = () => canUndo.value && goTo(at.value - 1);
const redo = () => canRedo.value && goTo(at.value + 1);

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
        history.value = [{ edit: start, ratio: 'free' }];
        at.value = 0;
        image.value = loaded;
    } catch (thrown) {
        error.value = (thrown as Error).message;
    } finally {
        loading.value = false;
    }
};

// ---- the tools ----

const chooseRatio = (id: string) => {
    ratio.value = id;

    if (held.value) {
        edit.value = { ...edit.value, crop: largestCrop(held.value) };
    }

    record();
};

const shapes: { shape: Shape; label: string; icon: Component }[] = [
    { shape: 'rect', label: 'Rectangle', icon: RectangleHorizontal },
    { shape: 'rounded', label: 'Rounded', icon: Squircle },
    { shape: 'circle', label: 'Circle', icon: Circle },
];

/** A circle starts square; any other ratio can be chosen after. */
const chooseShape = (shape: Shape) => {
    edit.value = { ...edit.value, shape };

    if (shape === 'circle' && ratio.value !== '1:1') {
        chooseRatio('1:1');
    } else {
        record();
    }
};

const setAngle = (angle: number) => {
    edit.value = { ...edit.value, angle };
};

/** The size to save at, as the select holds it. */
const saveSize = computed({
    get: () => String(edit.value.maxSide),
    set: (value: string) => {
        edit.value = { ...edit.value, maxSide: Number(value) };
        record();
    },
});

const sizeName = computed(
    () =>
        SAVE_SIZES.find((option) => option.value === edit.value.maxSide)
            ?.label ?? 'Full size',
);

/** How large each size comes out, in pixels, for this picture as edited. */
const sizeLabel = (maxSide: number) => {
    const sized = { ...edit.value, maxSide };
    const out = outputSize(
        size.value,
        sized,
        saveScale(size.value, sized, mime.value),
    );

    return `${out.width} × ${out.height}`;
};

const turnBy = (clockwise: boolean) => {
    edit.value = turn(edit.value, clockwise);
    // A 16:9 crop turned is a 9:16 one
    ratio.value =
        ratios.find((each) => each.id === ratio.value)?.inverse ?? 'free';
    record();
};

const flipAcross = (across: 'x' | 'y') => {
    edit.value = flip(edit.value, across);
    record();
};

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

const markKinds: { kind: MarkKind; label: string; icon: Component }[] = [
    { kind: 'number', label: 'Number', icon: Hash },
    { kind: 'label', label: 'Label', icon: Tag },
    { kind: 'arrow', label: 'Arrow', icon: MoveUpRight },
];

const markSizes: { size: MarkSize; label: string }[] = [
    { size: 'small', label: 'S' },
    { size: 'medium', label: 'M' },
    { size: 'large', label: 'L' },
];

/** The mark chosen on the picture, or in the list. */
const markChosen = ref<number | null>(null);
/** The colour new marks come in: the last one picked. */
const markColour = ref(MARK_COLOURS[0].value);

const addMark = (kind: MarkKind) => {
    edit.value = {
        ...edit.value,
        marks: [
            ...edit.value.marks,
            newMark(
                edit.value.crop,
                kind,
                markColour.value,
                edit.value.marks.length,
            ),
        ],
    };
    record();
};

/** The colour picked, for the mark chosen and those to come. */
const colourMarks = (colour: string) => {
    markColour.value = colour;

    if (markChosen.value !== null) {
        changeMark(markChosen.value, { colour });
        record();
    }
};

const changeMark = (
    index: number,
    change: Partial<PhotoEdit['marks'][number]>,
) => {
    edit.value = {
        ...edit.value,
        marks: edit.value.marks.map((mark, each) =>
            each === index ? { ...mark, ...change } : mark,
        ),
    };
};

const removeMark = (index: number) => {
    edit.value = {
        ...edit.value,
        marks: edit.value.marks.filter((_, each) => each !== index),
    };
    markChosen.value = null;
    record();
};

/** What each mark is called in the list: numbers counted in order. */
const markNames = computed(() => {
    let number = 0;

    return edit.value.marks.map((mark) =>
        mark.kind === 'number' ? String(++number) : mark.kind,
    );
});

// Where the numbers' names go: nowhere, under the picture, or down its side
const keyPlaces = [
    { id: 'off', label: 'Off' },
    { id: 'below', label: 'Below' },
    { id: 'side', label: 'Side' },
] as const;

const keyChoice = computed(() =>
    edit.value.markKey ? edit.value.keyPlace : 'off',
);

const chooseKey = (place: 'off' | 'below' | 'side') => {
    edit.value =
        place === 'off'
            ? { ...edit.value, markKey: false }
            : { ...edit.value, markKey: true, keyPlace: place };
    record();
};

const hasNumbers = computed(() =>
    edit.value.marks.some((mark) => mark.kind === 'number'),
);

const sliders: {
    key: LightKey;
    label: string;
    icon: Component;
    min: number;
    max: number;
}[] = [
    { key: 'brightness', label: 'Brightness', icon: Sun, min: 0, max: 200 },
    { key: 'contrast', label: 'Contrast', icon: Contrast, min: 0, max: 200 },
    { key: 'saturation', label: 'Saturation', icon: Droplet, min: 0, max: 200 },
    { key: 'warmth', label: 'Warmth', icon: Thermometer, min: -100, max: 100 },
    { key: 'vignette', label: 'Vignette', icon: Aperture, min: 0, max: 100 },
];

/** A slider's setting as it reads: 0 for as the picture was taken. */
const reading = (key: LightKey) => {
    const away = edit.value[key] - UNEDITED[key];

    return `${away > 0 ? '+' : ''}${away}`;
};

const setLight = (key: LightKey, value: number) => {
    edit.value = { ...edit.value, [key]: value };
};

const pickLook = (light: Light) => {
    edit.value = { ...edit.value, ...light };
    record();
};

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
                <div
                    class="relative h-[min(42dvh,360px)] min-w-0 shrink-0 md:h-[min(60vh,560px)] md:flex-1 md:shrink"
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
                        @settle="record"
                    >
                        <Tip text="Hold to see the original (or hold \)">
                            <button
                                type="button"
                                class="bg-background/90 hover:bg-background absolute top-2 right-2 flex touch-none items-center gap-1.5 rounded-md border px-2 py-1 text-xs shadow-sm select-none"
                                :class="comparing && 'ring-primary ring-2'"
                                :aria-pressed="comparing"
                                data-test="photo-compare"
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
                    <div
                        v-show="tool === 'crop'"
                        class="flex flex-col gap-5"
                        :data-test="`photo-panel-crop`"
                    >
                        <section>
                            <h3 class="mb-2 text-xs font-medium">
                                Ratio and shape
                            </h3>
                            <div class="grid grid-cols-4 gap-1">
                                <button
                                    v-for="each in ratios"
                                    :key="each.id"
                                    type="button"
                                    class="rounded-md border px-1 py-1 text-xs"
                                    :class="[
                                        ratio === each.id
                                            ? 'bg-primary text-primary-foreground border-primary'
                                            : 'hover:bg-accent',
                                        each.id === 'original' && 'col-span-2',
                                    ]"
                                    :data-test="`ratio-${each.id}`"
                                    @click="chooseRatio(each.id)"
                                >
                                    {{ each.label }}
                                </button>
                            </div>
                            <div class="mt-1.5 grid grid-cols-3 gap-1">
                                <button
                                    v-for="each in shapes"
                                    :key="each.shape"
                                    type="button"
                                    class="flex items-center justify-center gap-1 rounded-md border px-1 py-1 text-xs"
                                    :class="
                                        edit.shape === each.shape
                                            ? 'bg-primary text-primary-foreground border-primary'
                                            : 'hover:bg-accent'
                                    "
                                    :aria-pressed="edit.shape === each.shape"
                                    :data-test="`shape-${each.shape}`"
                                    @click="chooseShape(each.shape)"
                                >
                                    <component
                                        :is="each.icon"
                                        class="size-3.5"
                                    />
                                    {{ each.label }}
                                </button>
                            </div>
                        </section>

                        <section>
                            <h3 class="mb-2 text-xs font-medium">
                                Turn & flip
                            </h3>
                            <div class="grid grid-cols-4 gap-1">
                                <Tip text="Turn left">
                                    <Button
                                        variant="outline"
                                        size="icon"
                                        aria-label="Turn left"
                                        data-test="turn-left"
                                        @click="turnBy(false)"
                                    >
                                        <RotateCcw class="size-4" />
                                    </Button>
                                </Tip>
                                <Tip text="Turn right">
                                    <Button
                                        variant="outline"
                                        size="icon"
                                        aria-label="Turn right"
                                        data-test="turn-right"
                                        @click="turnBy(true)"
                                    >
                                        <RotateCw class="size-4" />
                                    </Button>
                                </Tip>
                                <Tip text="Flip left to right">
                                    <Button
                                        variant="outline"
                                        size="icon"
                                        aria-label="Flip left to right"
                                        data-test="flip-x"
                                        @click="flipAcross('x')"
                                    >
                                        <FlipHorizontal2 class="size-4" />
                                    </Button>
                                </Tip>
                                <Tip text="Flip upside down">
                                    <Button
                                        variant="outline"
                                        size="icon"
                                        aria-label="Flip upside down"
                                        data-test="flip-y"
                                        @click="flipAcross('y')"
                                    >
                                        <FlipVertical2 class="size-4" />
                                    </Button>
                                </Tip>
                            </div>
                            <label class="mt-3 block">
                                <span
                                    class="text-muted-foreground mb-1 flex items-center text-xs"
                                >
                                    Straighten
                                    <span class="ml-auto tabular-nums"
                                        >{{ edit.angle > 0 ? '+' : ''
                                        }}{{ edit.angle }}°</span
                                    >
                                </span>
                                <RangeField
                                    :model-value="edit.angle"
                                    label="Straighten"
                                    :min="-45"
                                    :max="45"
                                    :step="0.5"
                                    :format="false"
                                    class="w-full"
                                    data-test="straighten"
                                    @update:model-value="setAngle($event)"
                                    @change="record"
                                    @dblclick="
                                        setAngle(0);
                                        record();
                                    "
                                />
                            </label>
                        </section>
                    </div>
                    <div
                        v-show="tool === 'adjust'"
                        class="flex flex-col gap-5"
                        :data-test="`photo-panel-adjust`"
                    >
                        <section v-if="image">
                            <h3 class="mb-2 text-xs font-medium">Looks</h3>
                            <PhotoLooks
                                :image="image"
                                :size="size"
                                :edit="edit"
                                @pick="pickLook"
                            />
                        </section>

                        <section class="space-y-3">
                            <h3 class="text-xs font-medium">Light & colour</h3>
                            <label
                                v-for="slider in sliders"
                                :key="slider.key"
                                class="block"
                            >
                                <span
                                    class="text-muted-foreground mb-1 flex items-center gap-1.5 text-xs"
                                >
                                    <component
                                        :is="slider.icon"
                                        class="size-3.5"
                                    />
                                    {{ slider.label }}
                                    <span class="ml-auto tabular-nums">
                                        {{ reading(slider.key) }}
                                    </span>
                                </span>
                                <RangeField
                                    :model-value="edit[slider.key]"
                                    :label="slider.label"
                                    :min="slider.min"
                                    :max="slider.max"
                                    :format="false"
                                    class="w-full"
                                    :data-test="`light-${slider.key}`"
                                    @update:model-value="
                                        setLight(slider.key, $event)
                                    "
                                    @change="record"
                                    @dblclick="
                                        setLight(
                                            slider.key,
                                            UNEDITED[slider.key],
                                        );
                                        record();
                                    "
                                />
                            </label>
                        </section>
                    </div>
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
                    <div
                        v-show="tool === 'mark'"
                        class="flex flex-col gap-5"
                        :data-test="`photo-panel-mark`"
                    >
                        <section data-test="photo-marks">
                            <h3 class="mb-1 text-xs font-medium">Add a mark</h3>
                            <p class="text-muted-foreground mb-2 text-xs">
                                Number its parts and name them, or point at one.
                                Drag a mark, or the dot it points at.
                            </p>
                            <div class="grid grid-cols-3 gap-1">
                                <button
                                    v-for="each in markKinds"
                                    :key="each.kind"
                                    type="button"
                                    class="hover:bg-accent flex flex-col items-center gap-1 rounded-md border px-1 py-1.5 text-xs"
                                    :data-test="`mark-add-${each.kind}`"
                                    @click="addMark(each.kind)"
                                >
                                    <component :is="each.icon" class="size-4" />
                                    {{ each.label }}
                                </button>
                            </div>
                            <div
                                v-if="edit.marks.length"
                                class="mt-2 flex items-center gap-1"
                            >
                                <Tip
                                    v-for="colour in MARK_COLOURS"
                                    :key="colour.value"
                                    :text="colour.label"
                                >
                                    <button
                                        type="button"
                                        class="size-5 rounded-full border"
                                        :class="
                                            (markChosen !== null
                                                ? edit.marks[markChosen]?.colour
                                                : markColour) ===
                                                colour.value &&
                                            'ring-primary ring-offset-background ring-2 ring-offset-1'
                                        "
                                        :style="{
                                            backgroundColor: colour.value,
                                        }"
                                        :aria-label="colour.label"
                                        :data-test="`mark-colour-${colour.label.toLowerCase()}`"
                                        @click="colourMarks(colour.value)"
                                    />
                                </Tip>
                                <div class="ml-auto flex rounded-md border">
                                    <button
                                        v-for="each in markSizes"
                                        :key="each.size"
                                        type="button"
                                        class="px-1.5 py-0.5 text-xs"
                                        :class="
                                            edit.markSize === each.size
                                                ? 'bg-primary text-primary-foreground'
                                                : 'hover:bg-accent'
                                        "
                                        :aria-pressed="
                                            edit.markSize === each.size
                                        "
                                        :aria-label="`${each.label} marks`"
                                        :data-test="`mark-size-${each.size}`"
                                        @click="
                                            edit = {
                                                ...edit,
                                                markSize: each.size,
                                            };
                                            record();
                                        "
                                    >
                                        {{ each.label }}
                                    </button>
                                </div>
                            </div>
                            <ul v-if="edit.marks.length" class="mt-2 space-y-1">
                                <li
                                    v-for="(mark, index) in edit.marks"
                                    :key="index"
                                    class="flex items-center gap-1.5"
                                >
                                    <button
                                        type="button"
                                        class="flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold"
                                        :class="
                                            markChosen === index &&
                                            'ring-primary ring-offset-background ring-2 ring-offset-1'
                                        "
                                        :style="{
                                            backgroundColor: mark.colour,
                                            color: inkOn(mark.colour),
                                        }"
                                        :aria-label="`Choose ${markNames[index]}`"
                                        @click="markChosen = index"
                                    >
                                        <Tag
                                            v-if="mark.kind === 'label'"
                                            class="size-3"
                                        />
                                        <MoveUpRight
                                            v-else-if="mark.kind === 'arrow'"
                                            class="size-3"
                                        />
                                        <template v-else>{{
                                            markNames[index]
                                        }}</template>
                                    </button>
                                    <input
                                        v-if="mark.kind !== 'arrow'"
                                        class="min-w-0 flex-1 rounded-md border bg-transparent px-2 py-1 text-xs"
                                        maxlength="80"
                                        :placeholder="
                                            mark.kind === 'number'
                                                ? 'Its name, for the key'
                                                : 'Its words'
                                        "
                                        :value="mark.text"
                                        :data-test="`mark-${index}-text`"
                                        @focus="markChosen = index"
                                        @input="
                                            changeMark(index, {
                                                text: (
                                                    $event.target as HTMLInputElement
                                                ).value,
                                            })
                                        "
                                        @change="record"
                                    />
                                    <span
                                        v-else
                                        class="text-muted-foreground flex-1 text-xs"
                                        >Arrow</span
                                    >
                                    <Tip text="Take it away">
                                        <button
                                            type="button"
                                            class="hover:bg-accent rounded p-1"
                                            :aria-label="`Take ${markNames[index]} away`"
                                            @click="removeMark(index)"
                                        >
                                            <X class="size-3" />
                                        </button>
                                    </Tip>
                                </li>
                            </ul>
                            <div
                                v-if="hasNumbers"
                                class="mt-2 flex items-center justify-between gap-2 text-xs"
                            >
                                The names
                                <div
                                    class="flex rounded-md border"
                                    role="radiogroup"
                                    aria-label="Where the names go"
                                >
                                    <button
                                        v-for="place in keyPlaces"
                                        :key="place.id"
                                        type="button"
                                        role="radio"
                                        class="px-2 py-0.5 text-xs"
                                        :class="
                                            keyChoice === place.id
                                                ? 'bg-primary text-primary-foreground'
                                                : 'hover:bg-accent'
                                        "
                                        :aria-checked="keyChoice === place.id"
                                        :data-test="`mark-key-${place.id}`"
                                        @click="chooseKey(place.id)"
                                    >
                                        {{ place.label }}
                                    </button>
                                </div>
                            </div>
                        </section>
                    </div>
                </div>
            </div>

            <p
                v-if="error"
                class="bg-destructive/10 text-destructive rounded-md px-3 py-2 text-sm"
                data-test="photo-error"
            >
                {{ error }}
            </p>

            <DialogFooter class="gap-2 sm:justify-between">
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
                <div class="flex flex-wrap gap-2 sm:flex-nowrap">
                    <Select v-model="saveSize">
                        <SelectTrigger
                            class="w-full sm:w-44"
                            aria-label="Size to save at"
                            data-test="save-size"
                        >
                            <!-- Its own words: the size follows the picture as it changes -->
                            <span class="truncate">
                                {{ sizeName }}
                                <span class="text-muted-foreground">{{
                                    sizeLabel(edit.maxSide)
                                }}</span>
                            </span>
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem
                                v-for="option in SAVE_SIZES"
                                :key="option.value"
                                :value="String(option.value)"
                                :data-test="`save-size-${option.value}`"
                            >
                                {{ option.label }}
                                <span class="text-muted-foreground text-xs">
                                    {{ sizeLabel(option.value) }}
                                </span>
                            </SelectItem>
                        </SelectContent>
                    </Select>
                    <Button
                        variant="outline"
                        class="flex-1 sm:flex-none"
                        @click="open = false"
                        >Cancel</Button
                    >
                    <!-- Save, and beside it how: as a new picture, or in this one's place -->
                    <div class="flex flex-1 sm:flex-none">
                        <Button
                            class="flex-1 rounded-r-none sm:flex-none"
                            :disabled="!image || !changed || saving"
                            data-test="photo-save"
                            @click="save"
                        >
                            <LoaderCircle
                                v-if="saving"
                                class="size-4 animate-spin"
                            />
                            {{ replacing ? 'Replace' : 'Save as new' }}
                        </Button>
                        <DropdownMenu>
                            <DropdownMenuTrigger as-child>
                                <Button
                                    class="border-primary-foreground/20 rounded-l-none border-l px-2"
                                    :disabled="!image || saving"
                                    aria-label="How to save it"
                                    data-test="photo-save-as"
                                >
                                    <ChevronDown class="size-4" />
                                </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" class="w-64">
                                <DropdownMenuItem
                                    class="items-start gap-2"
                                    data-test="photo-save-new"
                                    @select="saveAs = 'new'"
                                >
                                    <Check
                                        class="mt-0.5 size-4"
                                        :class="replacing && 'invisible'"
                                    />
                                    <span>
                                        <span class="block"
                                            >Save as a new picture</span
                                        >
                                        <span
                                            class="text-muted-foreground block text-xs"
                                            >Beside this one, which stays as it
                                            is</span
                                        >
                                    </span>
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                    class="items-start gap-2"
                                    :disabled="!opened"
                                    data-test="photo-save-replace"
                                    @select="saveAs = 'replace'"
                                >
                                    <Check
                                        class="mt-0.5 size-4"
                                        :class="!replacing && 'invisible'"
                                    />
                                    <span>
                                        <span class="block"
                                            >Replace this picture</span
                                        >
                                        <span
                                            class="text-muted-foreground block text-xs"
                                            >{{
                                                opened
                                                    ? 'Everywhere it is shown. The original is kept in your Drive.'
                                                    : 'Only a picture in your Drive can be replaced.'
                                            }}</span
                                        >
                                    </span>
                                </DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </div>
                </div>
            </DialogFooter>
        </DialogContent>
    </Dialog>
</template>
