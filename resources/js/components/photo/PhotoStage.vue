<script setup lang="ts">
import { useElementSize } from '@vueuse/core';
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { Circle, Square, Squircle, X } from '@lucide/vue';
import type { Component } from 'vue';
import type {
    HideStyle,
    Handle,
    Hidden,
    Mark,
    PhotoEdit,
    Point,
    Rect,
    Shape,
    Size,
} from '@/lib/photo';
import {
    adjustPixels,
    dragCrop,
    drawMarks,
    drawPhoto,
    keyBand,
    labelWidth,
    markUnit,
    HANDLES,
    HIDDEN_ROUNDING,
    hidePixels,
    ROUNDING,
    turnedSize,
    UNEDITED,
    WHOLE,
} from '@/lib/photo';
import Tip from '@/components/common/Tip.vue';

// The picture being edited, drawn by the same arithmetic that makes the saved
// one -- so what is seen is what is kept -- with the crop box over it and a
// box for each area hidden, each moved by dragging or the arrow keys. The
// chosen hidden area can be taken away with its button or Delete. The marks
// are drawn into the picture as they are saved, a handle over each to drag
// it, and the dot it points at by its own. Comparing shows the original,
// untouched.

const props = defineProps<{
    image: HTMLImageElement;
    size: Size;
    /** The ratio the crop is held to, in fractions of the picture. */
    ratio: number | null;
    comparing: boolean;
    /**
     * The tool open: only its boxes are shown and handled. Off cropping,
     * what the crop keeps fills the stage, cut to its shape.
     */
    tool?: 'crop' | 'adjust' | 'hide' | 'mark';
}>();
const edit = defineModel<PhotoEdit>('edit', { required: true });
/** The mark chosen, by its place: the editor's list shows it too. */
const markChosen = defineModel<number | null>('mark', { default: null });
/** A drag, or a run of arrow keys, has come to rest. */
const emit = defineEmits<{ settle: [] }>();

const view = computed(() => (props.comparing ? UNEDITED : edit.value));

const stage = ref<HTMLElement>();
const { width: stageWidth, height: stageHeight } = useElementSize(stage);
const preview = ref<HTMLCanvasElement>();

const turned = computed(() => turnedSize(props.size, view.value.rotate));

/** Cropping, the whole picture is shown round the box; else just what it keeps. */
const cropping = computed(
    () => (props.tool ?? 'crop') === 'crop' || props.comparing,
);
const kept = computed(() => (cropping.value ? WHOLE : edit.value.crop));

/** How big the key by the picture is drawn, in screen pixels: room is kept for it. */
const bandSize = ref({ width: 0, height: 0 });
const keySide = computed(() => edit.value.keyPlace === 'side');

/** The whole turned picture's size on screen: larger when only the crop is shown. */
const shown = computed(() => {
    const scale = Math.min(
        (stageWidth.value - 32 - (keySide.value ? bandSize.value.width : 0)) /
            (turned.value.width * kept.value.width),
        (stageHeight.value - 32 - (keySide.value ? 0 : bandSize.value.height)) /
            (turned.value.height * kept.value.height),
    );

    return {
        width: Math.max(1, turned.value.width * scale),
        height: Math.max(1, turned.value.height * scale),
    };
});

// ---- drawing ----

/** The picture turned and flipped at the size shown, before light. */
let base: ImageData | null = null;
let frame = 0;

const paint = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
        if (!base || !preview.value) {
            return;
        }

        const pixels = new ImageData(
            new Uint8ClampedArray(base.data),
            base.width,
            base.height,
        );

        if (!props.comparing) {
            const { crop } = edit.value;
            hidePixels(pixels, edit.value.hidden);
            adjustPixels(pixels, edit.value, {
                x: crop.x * base.width,
                y: crop.y * base.height,
                width: crop.width * base.width,
                height: crop.height * base.height,
            });
        }

        preview.value.width = base.width;
        preview.value.height = base.height;
        const context = preview.value.getContext('2d');
        context?.putImageData(pixels, 0, 0);

        // As big against the crop as they are drawn on what is saved
        if (context && !props.comparing) {
            drawMarks(
                context,
                edit.value.marks,
                { x: 0, y: 0, width: base.width, height: base.height },
                unitFor(base),
            );
        }
    });
};

/** A mark's size on pixels of the whole turned picture, `whole` that large. */
const unitFor = (whole: Size) =>
    markUnit(
        {
            width: edit.value.crop.width * whole.width,
            height: edit.value.crop.height * whole.height,
        },
        edit.value.markSize,
    );

// Drawn afresh only when it turns, flips or is shown at another size
const rebuild = async () => {
    await nextTick();

    if (shown.value.width < 2) {
        return;
    }

    const scale = Math.min(
        1,
        (shown.value.width * window.devicePixelRatio) / turned.value.width,
    );
    const drawn = drawPhoto(props.image, props.size, view.value, {
        scale,
        whole: true,
    });
    base = drawn
        .getContext('2d')!
        .getImageData(0, 0, drawn.width, drawn.height);
    paint();
};

watch(
    () => [
        props.image,
        view.value.rotate,
        view.value.flipX,
        view.value.flipY,
        view.value.angle,
        Math.round(shown.value.width),
    ],
    rebuild,
    { immediate: true },
);

// Light is put into the pixels again as it changes; the vignette follows the crop
watch(
    () => [
        props.comparing,
        edit.value.brightness,
        edit.value.contrast,
        edit.value.saturation,
        edit.value.warmth,
        edit.value.vignette,
        edit.value.vignette ? JSON.stringify(edit.value.crop) : '',
        JSON.stringify(edit.value.hidden),
        JSON.stringify(edit.value.marks),
        edit.value.markSize,
        edit.value.marks.length ? JSON.stringify(edit.value.crop) : '',
    ],
    paint,
);

onBeforeUnmount(() => cancelAnimationFrame(frame));

// ---- the crop box, and the hidden areas ----

/** What is being moved: the crop box, or a hidden area by its place. */
type Target = 'crop' | number;

/** The hidden area chosen, to move with the keys or take away. */
const chosen = ref<number | null>(null);

// One just added is the one chosen; one gone is chosen no longer
watch(
    () => edit.value.hidden.length,
    (now, before) => {
        if (now > before) {
            chosen.value = now - 1;
        } else if (chosen.value !== null && chosen.value >= now) {
            chosen.value = null;
        }
    },
);

const rectOf = (target: Target): Rect =>
    target === 'crop' ? edit.value.crop : edit.value.hidden[target];

const place = (target: Target, rect: Rect) => {
    edit.value =
        target === 'crop'
            ? { ...edit.value, crop: rect }
            : {
                  ...edit.value,
                  hidden: edit.value.hidden.map((area, index) =>
                      index === target ? { ...area, ...rect } : area,
                  ),
              };
};

let dragging: {
    target: Target;
    handle: Handle;
    x: number;
    y: number;
    rect: Rect;
} | null = null;

const grab = (target: Target, handle: Handle, event: PointerEvent) => {
    (event.currentTarget as Element).setPointerCapture(event.pointerId);
    chosen.value = target === 'crop' ? null : target;
    markChosen.value = null;
    dragging = {
        target,
        handle,
        x: event.clientX,
        y: event.clientY,
        rect: rectOf(target),
    };
};

const drag = (event: PointerEvent) => {
    if (!dragging) {
        return;
    }

    place(
        dragging.target,
        dragCrop(
            dragging.rect,
            dragging.handle,
            (event.clientX - dragging.x) / shown.value.width,
            (event.clientY - dragging.y) / shown.value.height,
            dragging.target === 'crop' ? props.ratio : null,
        ),
    );
};

const drop = () => {
    if (dragging) {
        dragging = null;
        emit('settle');
    }
};

const ARROWS: Record<string, [number, number]> = {
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
    ArrowUp: [0, -1],
    ArrowDown: [0, 1],
};

const remove = (index: number) => {
    edit.value = {
        ...edit.value,
        hidden: edit.value.hidden.filter((_, each) => each !== index),
    };
    chosen.value = null;
    emit('settle');
};

/**
 * An arrow key moves the box a pixel as shown; with Shift, ten. Delete takes
 * a hidden area away.
 */
const nudge = (target: Target, event: KeyboardEvent) => {
    if (
        target !== 'crop' &&
        (event.key === 'Delete' || event.key === 'Backspace')
    ) {
        event.preventDefault();
        remove(target);

        return;
    }

    const arrow = ARROWS[event.key];

    if (!arrow) {
        return;
    }

    event.preventDefault();
    const step = event.shiftKey ? 10 : 1;
    place(
        target,
        dragCrop(
            rectOf(target),
            'move',
            (arrow[0] * step) / shown.value.width,
            (arrow[1] * step) / shown.value.height,
        ),
    );
};

const rest = (event: KeyboardEvent) => {
    if (ARROWS[event.key]) {
        emit('settle');
    }
};

const reshape = (index: number, shape: Shape) => {
    edit.value = {
        ...edit.value,
        hidden: edit.value.hidden.map((area, each) =>
            each === index ? { ...area, shape } : area,
        ),
    };
    emit('settle');
};

const AREA_SHAPES: { shape: Shape; label: string; icon: Component }[] = [
    { shape: 'rect', label: 'Rectangle', icon: Square },
    { shape: 'rounded', label: 'Rounded', icon: Squircle },
    { shape: 'circle', label: 'Oval', icon: Circle },
];

/** A hidden area's box drawn in its shape. */
const areaRounding = (area: Hidden) =>
    area.shape === 'circle'
        ? '50%'
        : area.shape === 'rounded'
          ? `${
                Math.min(
                    area.width * shown.value.width,
                    area.height * shown.value.height,
                ) * HIDDEN_ROUNDING
            }px`
          : '0';

const STYLES: Record<HideStyle, string> = {
    blur: 'Blur',
    pixelate: 'Pixelate',
    fill: 'Black box',
};

/** The crop box drawn in the shape it will be cut to. */
const cropRounding = computed(() =>
    edit.value.shape === 'circle'
        ? '50%'
        : edit.value.shape === 'rounded'
          ? `${
                Math.min(
                    edit.value.crop.width * shown.value.width,
                    edit.value.crop.height * shown.value.height,
                ) * ROUNDING
            }px`
          : '0',
);

// ---- the marks ----

// One just added is the one chosen; one gone is chosen no longer
watch(
    () => edit.value.marks.length,
    (now, before) => {
        if (now > before) {
            markChosen.value = now - 1;
        } else if (markChosen.value !== null && markChosen.value >= now) {
            markChosen.value = null;
        }
    },
);

/** A mark's size as shown, in screen pixels. */
const shownUnit = computed(() => unitFor(shown.value));

let measurer: CanvasRenderingContext2D | null = null;

/** The box a mark's handle covers, in screen pixels about its place. */
const handleSize = (mark: Mark) => {
    const unit = shownUnit.value;

    if (mark.kind === 'label') {
        measurer ??= document.createElement('canvas').getContext('2d');

        return {
            width: measurer ? labelWidth(measurer, mark.text, unit) : unit * 4,
            height: unit * 1.9,
        };
    }

    const across =
        mark.kind === 'number' ? unit * 2.2 : Math.max(18, unit * 1.4);

    return { width: across, height: across };
};

/** A handle's place: its middle on the point, as percentages. */
const handleOn = (point: Point, box: { width: number; height: number }) => ({
    left: `calc(${point.x * 100}% - ${box.width / 2}px)`,
    top: `calc(${point.y * 100}% - ${box.height / 2}px)`,
    width: `${box.width}px`,
    height: `${box.height}px`,
});

const DOT = 18;

let markDrag: {
    index: number;
    end: 'from' | 'to';
    x: number;
    y: number;
    at: Point;
} | null = null;

const grabMark = (index: number, end: 'from' | 'to', event: PointerEvent) => {
    (event.currentTarget as Element).setPointerCapture(event.pointerId);
    markChosen.value = index;
    chosen.value = null;
    const mark = edit.value.marks[index];
    markDrag = {
        index,
        end,
        x: event.clientX,
        y: event.clientY,
        at: end === 'to' && mark.to ? mark.to : { x: mark.x, y: mark.y },
    };
};

const clampPoint = (point: Point): Point => ({
    x: Math.min(1, Math.max(0, point.x)),
    y: Math.min(1, Math.max(0, point.y)),
});

const moveMark = (index: number, end: 'from' | 'to', point: Point) => {
    edit.value = {
        ...edit.value,
        marks: edit.value.marks.map((mark, each) =>
            each !== index
                ? mark
                : end === 'to'
                  ? { ...mark, to: clampPoint(point) }
                  : { ...mark, ...clampPoint(point) },
        ),
    };
};

const dragMark = (event: PointerEvent) => {
    if (!markDrag) {
        return;
    }

    moveMark(markDrag.index, markDrag.end, {
        x: markDrag.at.x + (event.clientX - markDrag.x) / shown.value.width,
        y: markDrag.at.y + (event.clientY - markDrag.y) / shown.value.height,
    });
};

const dropMark = () => {
    if (markDrag) {
        markDrag = null;
        emit('settle');
    }
};

const removeMark = (index: number) => {
    edit.value = {
        ...edit.value,
        marks: edit.value.marks.filter((_, each) => each !== index),
    };
    markChosen.value = null;
    emit('settle');
};

/** Arrow keys move a mark a pixel as shown (ten with Shift); Delete takes it away. */
const nudgeMark = (index: number, end: 'from' | 'to', event: KeyboardEvent) => {
    if (event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault();
        removeMark(index);

        return;
    }

    const arrow = ARROWS[event.key];

    if (!arrow) {
        return;
    }

    event.preventDefault();
    const step = event.shiftKey ? 10 : 1;
    const mark = edit.value.marks[index];
    const at = end === 'to' && mark.to ? mark.to : mark;
    moveMark(index, end, {
        x: at.x + (arrow[0] * step) / shown.value.width,
        y: at.y + (arrow[1] * step) / shown.value.height,
    });
};

// ---- the key under it, as it is saved ----

const keyShown = ref<HTMLCanvasElement>();

/** The key drawn by what the crop keeps, at the size it is shown; none while cropping. */
const drawKey = () => {
    const canvas = keyShown.value;
    const dpr = window.devicePixelRatio || 1;
    const band =
        cropping.value || !canvas
            ? null
            : keyBand(
                  {
                      width: shown.value.width * kept.value.width * dpr,
                      height: shown.value.height * kept.value.height * dpr,
                  },
                  edit.value,
                  shownUnit.value * dpr,
              );

    if (!band || !canvas) {
        // Set only when it changes: anything else shown would be worked out again
        if (bandSize.value.width || bandSize.value.height) {
            bandSize.value = { width: 0, height: 0 };
        }

        return;
    }

    canvas.width = band.width;
    canvas.height = band.height;
    canvas.getContext('2d')?.drawImage(band, 0, 0);

    // Only a real change: the picture and the key share the room
    const width = band.width / dpr;
    const height = band.height / dpr;

    if (
        Math.abs(width - bandSize.value.width) > 1 ||
        Math.abs(height - bandSize.value.height) > 1
    ) {
        bandSize.value = { width, height };
    }
};

// Each by its own value, so the same values again draw nothing
watch(
    [
        () => JSON.stringify(edit.value.marks),
        () => edit.value.markKey,
        () => edit.value.markSize,
        () => edit.value.keyPlace,
        () => Math.round(shown.value.width * kept.value.width),
        () => Math.round(shown.value.height * kept.value.height),
        cropping,
    ],
    () => nextTick(drawKey),
    { immediate: true },
);

const MARK_NAMES: Record<Mark['kind'], string> = {
    number: 'Number',
    label: 'Label',
    arrow: 'Arrow',
};

/** The window the picture is seen through: what the crop keeps, in its shape, or all of it. */
const seenThrough = computed(() => ({
    width: `${shown.value.width * kept.value.width}px`,
    height: `${shown.value.height * kept.value.height}px`,
    borderRadius: cropping.value ? '0' : cropRounding.value,
}));

/** A box's place on the picture, as percentages. */
const boxAt = (rect: Rect) => ({
    left: `${rect.x * 100}%`,
    top: `${rect.y * 100}%`,
    width: `${rect.width * 100}%`,
    height: `${rect.height * 100}%`,
});

const cursors: Record<Handle, string> = {
    move: 'move',
    n: 'ns-resize',
    s: 'ns-resize',
    e: 'ew-resize',
    w: 'ew-resize',
    ne: 'nesw-resize',
    sw: 'nesw-resize',
    nw: 'nwse-resize',
    se: 'nwse-resize',
};

/** Where a handle sits on the crop box, as percentages. */
const handleAt = (handle: Handle) => ({
    left: handle.includes('w') ? '0%' : handle.includes('e') ? '100%' : '50%',
    top: handle.includes('n') ? '0%' : handle.includes('s') ? '100%' : '50%',
    cursor: cursors[handle],
});
</script>

<template>
    <div
        ref="stage"
        class="photo-stage relative flex size-full items-center justify-center overflow-hidden rounded-md"
    >
        <div
            class="flex"
            :class="keySide ? 'flex-row items-start' : 'flex-col items-center'"
        >
            <div
                class="relative shrink-0"
                :class="!cropping && 'overflow-hidden'"
                :style="seenThrough"
            >
                <div
                    class="absolute touch-none select-none"
                    data-test="photo-picture"
                    :style="{
                        left: `${-kept.x * shown.width}px`,
                        top: `${-kept.y * shown.height}px`,
                        width: `${shown.width}px`,
                        height: `${shown.height}px`,
                    }"
                    @pointermove="
                        drag($event);
                        dragMark($event);
                    "
                    @pointerup="
                        drop();
                        dropMark();
                    "
                    @pointercancel="
                        drop();
                        dropMark();
                    "
                >
                    <canvas ref="preview" class="block size-full" />
                    <div
                        v-if="!comparing && cropping"
                        class="photo-crop absolute"
                        tabindex="0"
                        role="group"
                        aria-label="Crop box. Drag it or its handles; arrow keys move it."
                        data-test="photo-crop"
                        :style="{
                            ...boxAt(edit.crop),
                            borderRadius: cropRounding,
                            cursor: 'move',
                        }"
                        @pointerdown="grab('crop', 'move', $event)"
                        @keydown="nudge('crop', $event)"
                        @keyup="rest"
                    >
                        <span class="photo-thirds" />
                        <span
                            v-for="handle in HANDLES"
                            :key="handle"
                            class="photo-handle"
                            :data-test="`crop-${handle}`"
                            :style="handleAt(handle)"
                            @pointerdown.stop="grab('crop', handle, $event)"
                        />
                    </div>
                    <template v-if="!comparing && tool === 'hide'">
                        <div
                            v-for="(area, index) in edit.hidden"
                            :key="index"
                            class="photo-hidden absolute"
                            :class="chosen === index && 'is-chosen'"
                            tabindex="0"
                            role="group"
                            :aria-label="`${STYLES[area.style]}. Drag it or its handles; arrow keys move it, Delete takes it away.`"
                            :data-test="`hidden-${index}`"
                            :style="{
                                ...boxAt(area),
                                borderRadius: areaRounding(area),
                                cursor: 'move',
                            }"
                            @pointerdown.stop="grab(index, 'move', $event)"
                            @keydown="nudge(index, $event)"
                            @keyup="rest"
                        >
                            <template v-if="chosen === index">
                                <span
                                    v-for="handle in HANDLES"
                                    :key="handle"
                                    class="photo-handle is-small"
                                    :style="handleAt(handle)"
                                    @pointerdown.stop="
                                        grab(index, handle, $event)
                                    "
                                />
                                <div
                                    class="photo-hidden-tools"
                                    @pointerdown.stop
                                >
                                    <Tip
                                        v-for="each in AREA_SHAPES"
                                        :key="each.shape"
                                        :text="each.label"
                                    >
                                        <button
                                            type="button"
                                            :class="
                                                area.shape === each.shape &&
                                                'is-on'
                                            "
                                            :aria-label="each.label"
                                            :aria-pressed="
                                                area.shape === each.shape
                                            "
                                            :data-test="`hidden-shape-${each.shape}`"
                                            @click.stop="
                                                reshape(index, each.shape)
                                            "
                                        >
                                            <component
                                                :is="each.icon"
                                                class="size-3"
                                            />
                                        </button>
                                    </Tip>
                                    <Tip text="Take it away">
                                        <button
                                            type="button"
                                            :aria-label="`Take the ${STYLES[area.style].toLowerCase()} away`"
                                            data-test="hidden-remove"
                                            @click.stop="remove(index)"
                                        >
                                            <X class="size-3" />
                                        </button>
                                    </Tip>
                                </div>
                            </template>
                        </div>
                    </template>
                    <template v-if="!comparing && tool === 'mark'">
                        <template
                            v-for="(mark, index) in edit.marks"
                            :key="`m${index}`"
                        >
                            <div
                                v-if="mark.to"
                                class="photo-mark-dot absolute"
                                :class="markChosen === index && 'is-chosen'"
                                tabindex="0"
                                role="group"
                                :aria-label="`What the ${MARK_NAMES[mark.kind].toLowerCase()} points at. Drag it; arrow keys move it.`"
                                :data-test="`mark-${index}-to`"
                                :style="
                                    handleOn(mark.to, {
                                        width: DOT,
                                        height: DOT,
                                    })
                                "
                                @pointerdown.stop="
                                    grabMark(index, 'to', $event)
                                "
                                @keydown="nudgeMark(index, 'to', $event)"
                                @keyup="rest"
                            />
                            <div
                                class="photo-mark absolute"
                                :class="[
                                    markChosen === index && 'is-chosen',
                                    mark.kind === 'label' && 'is-label',
                                ]"
                                tabindex="0"
                                role="group"
                                :aria-label="`${MARK_NAMES[mark.kind]}${mark.text ? `: ${mark.text}` : ''}. Drag it; arrow keys move it, Delete takes it away.`"
                                :data-test="`mark-${index}`"
                                :style="handleOn(mark, handleSize(mark))"
                                @pointerdown.stop="
                                    grabMark(index, 'from', $event)
                                "
                                @keydown="nudgeMark(index, 'from', $event)"
                                @keyup="rest"
                            >
                                <div
                                    v-if="markChosen === index"
                                    class="photo-hidden-tools"
                                    @pointerdown.stop
                                >
                                    <Tip text="Take it away">
                                        <button
                                            type="button"
                                            :aria-label="`Take the ${MARK_NAMES[mark.kind].toLowerCase()} away`"
                                            data-test="mark-remove"
                                            @click.stop="removeMark(index)"
                                        >
                                            <X class="size-3" />
                                        </button>
                                    </Tip>
                                </div>
                            </div>
                        </template>
                    </template>
                </div>
            </div>
            <canvas
                v-show="bandSize.height > 0"
                ref="keyShown"
                class="block shrink-0"
                data-test="photo-key"
                :style="{
                    width: `${bandSize.width}px`,
                    height: `${bandSize.height}px`,
                }"
            />
        </div>
        <slot />
    </div>
</template>

<style scoped>
/* A see-through picture shows as see-through */
.photo-stage {
    background-color: var(--muted);
    background-image:
        linear-gradient(45deg, var(--border) 25%, transparent 25%),
        linear-gradient(-45deg, var(--border) 25%, transparent 25%),
        linear-gradient(45deg, transparent 75%, var(--border) 75%),
        linear-gradient(-45deg, transparent 75%, var(--border) 75%);
    background-size: 16px 16px;
    background-position:
        0 0,
        0 8px,
        8px -8px,
        -8px 0;
}

/* What is cut off is dimmed, all round the box */
.photo-crop {
    outline: 1px solid rgb(255 255 255 / 0.9);
    box-shadow: 0 0 0 9999px rgb(0 0 0 / 0.55);
}
.photo-crop:focus-visible {
    outline: 2px solid var(--ring);
}

.photo-thirds {
    position: absolute;
    inset: 0;
    pointer-events: none;
    background:
        linear-gradient(
            to right,
            transparent calc(33.33% - 0.5px),
            rgb(255 255 255 / 0.45) calc(33.33% - 0.5px),
            rgb(255 255 255 / 0.45) calc(33.33% + 0.5px),
            transparent calc(33.33% + 0.5px),
            transparent calc(66.66% - 0.5px),
            rgb(255 255 255 / 0.45) calc(66.66% - 0.5px),
            rgb(255 255 255 / 0.45) calc(66.66% + 0.5px),
            transparent calc(66.66% + 0.5px)
        ),
        linear-gradient(
            to bottom,
            transparent calc(33.33% - 0.5px),
            rgb(255 255 255 / 0.45) calc(33.33% - 0.5px),
            rgb(255 255 255 / 0.45) calc(33.33% + 0.5px),
            transparent calc(33.33% + 0.5px),
            transparent calc(66.66% - 0.5px),
            rgb(255 255 255 / 0.45) calc(66.66% - 0.5px),
            rgb(255 255 255 / 0.45) calc(66.66% + 0.5px),
            transparent calc(66.66% + 0.5px)
        );
}

.photo-hidden {
    outline: 1.5px dashed rgb(255 255 255 / 0.85);
    box-shadow: 0 0 0 1px rgb(0 0 0 / 0.35);
}
.photo-hidden.is-chosen,
.photo-hidden:focus-visible {
    outline: 2px solid var(--primary);
}
.photo-hidden-tools {
    /* Above the box, clear of its handles */
    position: absolute;
    bottom: calc(100% + 10px);
    left: 50%;
    display: flex;
    gap: 1px;
    padding: 2px;
    transform: translateX(-50%);
    border-radius: 6px;
    background: var(--background);
    color: var(--foreground);
    box-shadow: 0 0 0 1px rgb(0 0 0 / 0.3);
    cursor: default;
}
.photo-hidden-tools button {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 20px;
    height: 20px;
    border-radius: 4px;
    cursor: pointer;
}
.photo-hidden-tools button:hover,
.photo-hidden-tools button.is-on {
    background: var(--accent);
}
.photo-mark,
.photo-mark-dot {
    border-radius: 999px;
    cursor: move;
    touch-action: none;
}
.photo-mark.is-label {
    border-radius: 999px;
}
.photo-mark.is-chosen,
.photo-mark:focus-visible,
.photo-mark-dot.is-chosen,
.photo-mark-dot:focus-visible {
    outline: 2px solid var(--primary);
    outline-offset: 2px;
}
.photo-handle.is-small {
    width: 10px;
    height: 10px;
    margin: -5px 0 0 -5px;
}

.photo-handle {
    position: absolute;
    width: 14px;
    height: 14px;
    margin: -7px 0 0 -7px;
    border-radius: 3px;
    background: white;
    box-shadow: 0 0 0 1px rgb(0 0 0 / 0.4);
    touch-action: none;
}
</style>
