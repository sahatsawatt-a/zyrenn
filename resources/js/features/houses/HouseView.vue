<script setup lang="ts">
import { reactive, ref } from 'vue';
import type { PlanItem, PlanSettings } from '@/features/floorplans/model';
import { useHouseStage } from './useHouseStage';
import type { HouseMode, HouseQuality, Where } from './useHouseStage';

// A house in 3D (#140), raised from its floor plan: looked at from outside
// (`mode` orbit) or walked through (walk). Only what walking needs is on it
// -- a line saying how, and two thumb pads on a phone; the page round it has
// the rest (which storey, the hour, quality, roof, lights, eye height).
//
// Its root says how it is drawing for browser tests: `data-fps` (frames a
// second, as last measured), `data-quality` (what 'auto' settled on),
// `data-builds` (houses built so far), `data-mode` and, walking,
// `data-storey`.
const props = withDefaults(
    defineProps<{
        /** The board's items: the plan's own are picked out. */
        items: PlanItem[];
        settings: Partial<PlanSettings> | null;
        quality?: HouseQuality;
        mode?: HouseMode;
        /** Looked at from outside, the storeys over this one are lifted away. */
        storey?: string | null;
        /** The hour, 6 to 19, for the sun. */
        time?: number;
        /** The day, for the sun; left out, today. */
        date?: Date | string | null;
        roof?: boolean;
        lights?: boolean;
        /** Eye height walking, metres. */
        eye?: number;
        /** Walking pace, metres a second. */
        speed?: number;
        /** Kept on this device under this name: where the view was left. */
        remember?: string | null;
    }>(),
    {
        quality: 'auto',
        mode: 'orbit',
        storey: null,
        time: 10,
        date: null,
        roof: true,
        lights: false,
        eye: 1.6,
        speed: 3,
        remember: null,
    },
);

const emit = defineEmits<{
    /** Where the walker is, at most ten times a second. */
    where: [where: Where];
    /** Walking began (walkFrom) or stopped (Escape). */
    mode: [mode: HouseMode];
}>();

const host = ref<HTMLElement>();
const stage = useHouseStage(host, props, {
    where: (where) => emit('where', where),
    mode: (mode) => emit('mode', mode),
});
const { failed, fps, level, walking, locked, touch, builds, walkStorey, pads } =
    stage;

// ---- the thumb pads ----

/** Each pad's knob, where a thumb has pushed it (pixels from its middle). */
const knobs = reactive({ move: { x: 0, y: 0 }, look: { x: 0, y: 0 } });
const holding: Record<'move' | 'look', number | null> = {
    move: null,
    look: null,
};

const push = (which: 'move' | 'look', event: PointerEvent) => {
    const pad = event.currentTarget as HTMLElement;
    const box = pad.getBoundingClientRect();
    const radius = box.width / 2;
    let x = event.clientX - (box.left + radius);
    let y = event.clientY - (box.top + radius);
    const far = Math.hypot(x, y);

    if (far > radius) {
        x = (x / far) * radius;
        y = (y / far) * radius;
    }

    knobs[which] = { x, y };
    pads[which] = { x: x / radius, y: -y / radius };
};

const press = (which: 'move' | 'look', event: PointerEvent) => {
    holding[which] = event.pointerId;
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    push(which, event);
};

const drag = (which: 'move' | 'look', event: PointerEvent) => {
    if (holding[which] === event.pointerId) {
        push(which, event);
    }
};

const lift = (which: 'move' | 'look', event: PointerEvent) => {
    if (holding[which] === event.pointerId) {
        holding[which] = null;
        knobs[which] = { x: 0, y: 0 };
        pads[which] = { x: 0, y: 0 };
    }
};

defineExpose({
    /** Walk from a point on the plan (board units) on a storey. */
    walkFrom: stage.walkFrom,
    /** A PNG of the view as it is. */
    picture: stage.picture,
    /** A JPEG of the house from where a shot says. */
    shoot: stage.shoot,
    /** The house as a binary glTF (.glb). */
    exportGlb: stage.exportGlb,
});
</script>

<template>
    <div
        ref="host"
        class="house-view"
        tabindex="0"
        :data-fps="fps"
        :data-quality="level"
        :data-builds="builds"
        :data-mode="walking ? 'walk' : 'orbit'"
        :data-storey="walking ? walkStorey : undefined"
    >
        <p v-if="failed" class="house-failed">This browser can’t draw 3D.</p>
        <p v-else-if="walking && !locked && !touch" class="house-hint">
            Click to walk · WASD · Esc
        </p>
        <template v-if="walking && touch">
            <div
                class="house-pad is-move"
                aria-label="Walk"
                @pointerdown="press('move', $event)"
                @pointermove="drag('move', $event)"
                @pointerup="lift('move', $event)"
                @pointercancel="lift('move', $event)"
            >
                <span
                    class="house-knob"
                    :style="{
                        transform: `translate(${knobs.move.x}px, ${knobs.move.y}px)`,
                    }"
                />
            </div>
            <div
                class="house-pad is-look"
                aria-label="Look"
                @pointerdown="press('look', $event)"
                @pointermove="drag('look', $event)"
                @pointerup="lift('look', $event)"
                @pointercancel="lift('look', $event)"
            >
                <span
                    class="house-knob"
                    :style="{
                        transform: `translate(${knobs.look.x}px, ${knobs.look.y}px)`,
                    }"
                />
            </div>
        </template>
    </div>
</template>

<style scoped>
.house-view {
    position: relative;
    width: 100%;
    height: 100%;
    overflow: hidden;
    outline: none;
    background-color: #a9c9ea;
}

.house-view :deep(.house-canvas) {
    display: block;
    width: 100%;
    height: 100%;
    touch-action: none;
}

.house-hint,
.house-failed {
    position: absolute;
    left: 50%;
    bottom: 12px;
    transform: translateX(-50%);
    margin: 0;
    padding: 4px 10px;
    border-radius: 999px;
    background: rgb(0 0 0 / 0.55);
    color: #fff;
    font-size: 12px;
    white-space: nowrap;
    pointer-events: none;
}

.house-failed {
    bottom: 50%;
}

.house-pad {
    position: absolute;
    bottom: 20px;
    width: 104px;
    height: 104px;
    border-radius: 50%;
    background: rgb(255 255 255 / 0.18);
    border: 1px solid rgb(255 255 255 / 0.45);
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
    display: flex;
    align-items: center;
    justify-content: center;
}

.house-pad.is-move {
    left: 20px;
}

.house-pad.is-look {
    right: 20px;
}

.house-knob {
    width: 44px;
    height: 44px;
    border-radius: 50%;
    background: rgb(255 255 255 / 0.7);
    box-shadow: 0 1px 4px rgb(0 0 0 / 0.3);
    pointer-events: none;
}
</style>
