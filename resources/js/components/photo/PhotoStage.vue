<script setup lang="ts">
import { useElementSize } from '@vueuse/core';
import { computed, nextTick, ref, watch } from 'vue';
import { X } from '@lucide/vue';
import type { Hidden, Histogram, PhotoEdit, Size } from '@/lib/photo';
import {
    HANDLES,
    HIDDEN_ROUNDING,
    ROUNDING,
    turnedSize,
    UNEDITED,
    WHOLE,
} from '@/lib/photo';
import Tip from '@/components/common/Tip.vue';
import { useStageBoxes } from './composables/useStageBoxes';
import { useStageKey } from './composables/useStageKey';
import { useStageMarks } from './composables/useStageMarks';
import { useStagePreview } from './composables/useStagePreview';
import {
    AREA_SHAPES,
    boxAt,
    DOT,
    handleAt,
    handleOn,
    MARK_NAMES,
    roundingOf,
    STYLES,
    unitFor,
} from './stage';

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
    /** The kind of file it came as, for the size it is saved at. */
    mime?: string | null;
    /** A histogram of the picture is being looked at. */
    measure?: boolean;
    /** How much larger than fitting the stage it is shown: 1 fits; more scrolls. */
    zoom?: number;
}>();
const edit = defineModel<PhotoEdit>('edit', { required: true });
/** The mark chosen, by its place: the editor's list shows it too. */
const markChosen = defineModel<number | null>('mark', { default: null });
const emit = defineEmits<{
    /** A drag, or a run of arrow keys, has come to rest. */
    settle: [];
    /** The picture itself is held, or let go, to see the original. */
    compare: [holding: boolean];
    /** How its pixels are spread, as it is now. */
    measured: [histogram: Histogram];
    /** Screen pixels to a picture's pixel when it fits the stage: zoom is counted from it. */
    fit: [scale: number];
}>();

/** With no boxes to handle on Adjust, holding the picture itself shows the original. */
const holdPicture = (event: PointerEvent) => {
    if (props.tool === 'adjust') {
        (event.currentTarget as Element).setPointerCapture(event.pointerId);
        emit('compare', true);
    }
};

const letGoPicture = () => {
    if (props.tool === 'adjust' && props.comparing) {
        emit('compare', false);
    }
};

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
const fitScale = computed(() =>
    Math.min(
        (stageWidth.value - 32 - (keySide.value ? bandSize.value.width : 0)) /
            (turned.value.width * kept.value.width),
        (stageHeight.value - 32 - (keySide.value ? 0 : bandSize.value.height)) /
            (turned.value.height * kept.value.height),
    ),
);

watch(fitScale, (scale) => scale > 0 && emit('fit', scale), {
    immediate: true,
});

// Zoomed, what was in the middle stays in the middle
watch(
    () => props.zoom ?? 1,
    async () => {
        const box = stage.value;

        if (!box) {
            return;
        }

        const across = (box.scrollLeft + box.clientWidth / 2) / box.scrollWidth;
        const down = (box.scrollTop + box.clientHeight / 2) / box.scrollHeight;
        await nextTick();
        box.scrollLeft = across * box.scrollWidth - box.clientWidth / 2;
        box.scrollTop = down * box.scrollHeight - box.clientHeight / 2;
    },
    { flush: 'pre' },
);

const shown = computed(() => {
    const scale = fitScale.value * Math.max(1, props.zoom ?? 1);

    return {
        width: Math.max(1, turned.value.width * scale),
        height: Math.max(1, turned.value.height * scale),
    };
});

/** A mark's size as shown, in screen pixels. */
const shownUnit = computed(() => unitFor(edit.value, shown.value));

useStagePreview(props, {
    preview,
    edit,
    view,
    turned,
    shown,
    measured: (histogram) => emit('measured', histogram),
});

const { chosen, grab, drag, drop, remove, nudge, rest, reshape } =
    useStageBoxes({
        edit,
        ratio: () => props.ratio,
        shown,
        markChosen,
        settle: () => emit('settle'),
    });

const { handleSize, grabMark, dragMark, dropMark, removeMark, nudgeMark } =
    useStageMarks({
        edit,
        shown,
        shownUnit,
        markChosen,
        chosen,
        settle: () => emit('settle'),
    });

const { keyShown } = useStageKey({
    edit,
    bandSize,
    cropping,
    kept,
    shown,
    shownUnit,
});

/** A hidden area's box drawn in its shape. */
const areaRounding = (area: Hidden) =>
    roundingOf(
        area.shape,
        area.width * shown.value.width,
        area.height * shown.value.height,
        HIDDEN_ROUNDING,
    );

/** The crop box drawn in the shape it will be cut to. */
const cropRounding = computed(() =>
    roundingOf(
        edit.value.shape,
        edit.value.crop.width * shown.value.width,
        edit.value.crop.height * shown.value.height,
        ROUNDING,
    ),
);

/** The window the picture is seen through: what the crop keeps, in its shape, or all of it. */
const seenThrough = computed(() => ({
    width: `${shown.value.width * kept.value.width}px`,
    height: `${shown.value.height * kept.value.height}px`,
    borderRadius: cropping.value ? '0' : cropRounding.value,
}));
</script>

<template>
    <div
        ref="stage"
        class="photo-stage relative flex size-full rounded-md"
        :class="(zoom ?? 1) > 1 ? 'overflow-auto' : 'overflow-hidden'"
    >
        <!-- In the middle while it fits; larger, scrolled about -->
        <div
            class="m-auto flex shrink-0 p-4"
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
                    @pointerdown="holdPicture"
                    @contextmenu="tool === 'adjust' && $event.preventDefault()"
                    @pointermove="
                        drag($event);
                        dragMark($event);
                    "
                    @pointerup="
                        drop();
                        dropMark();
                        letGoPicture();
                    "
                    @pointercancel="
                        drop();
                        dropMark();
                        letGoPicture();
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
