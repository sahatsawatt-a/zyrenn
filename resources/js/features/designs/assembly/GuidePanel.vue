<script setup lang="ts">
import { Clapperboard, LoaderCircle, Pause, Play } from '@lucide/vue';
import { Color, Group, Mesh, MeshStandardMaterial } from 'three';
import {
    computed,
    onBeforeUnmount,
    onMounted,
    ref,
    shallowRef,
    watch,
} from 'vue';
import { toast } from 'vue-sonner';
import RangeField from '@/components/common/RangeField.vue';
import SegmentTabs from '@/components/common/SegmentTabs.vue';
import { useModelStage } from '@/components/model/useModelStage';
import { Button } from '@/components/ui/button';
import { useMediaViewer } from '@/composables/useMediaViewer';
import { uploadToDrive } from '@/lib/drive';
import { MODEL_COLOR } from '@/lib/models';
import type { DesignPlan } from '../composables/useDesign';
import { letGo, paintOf, shaded } from '../engine/meshes';
import { explodeOffsets, scaled } from './explode';
import { film } from './film';
import type { Guide } from './guide';
import {
    doneAt,
    flyFrom,
    guideTracks,
    PACES,
    progressAt,
    stepAt,
} from './play';
import type { Vec3 } from './steps';

// A design's build guide (#156): the design on a stage of its own, pulled
// apart by a slider, and its build played step by step -- each step's parts
// flying in where they go, the step being done lit, those before it staying
// -- with the steps beside it (below it on a phone), and the whole filmed
// into the Drive as a WebM. Made when it is opened (BuildGuide).
const props = defineProps<{ plan: DesignPlan }>();

const viewer = useMediaViewer();
const host = ref<HTMLElement>();
const stage = useModelStage(host, ref(true));

// The design stands on Z; Three.js on Y
const root = new Group();
root.rotation.x = -Math.PI / 2;

const guide = shallowRef<Guide | null>(null);
const making = ref(false);
const failed = ref('');

type Shown = {
    group: Group;
    materials: MeshStandardMaterial[];
    step: number;
    apart: Vec3;
};
let shown: Shown[] = [];
/** How far a part flies in from, in the design's units. */
let far = 1;

const apart = ref(0);
const pace = ref<keyof typeof PACES>('normal');
const played = computed(() =>
    guideTracks(guide.value?.steps.length ?? 0, PACES[pace.value]),
);
const at = ref(0);
const playing = ref(false);
const filming = ref(false);
const current = computed(() =>
    at.value >= played.value.length ? -1 : stepAt(played.value, at.value),
);

const LIT = new Color('#f59e0b');
const UNLIT = new Color('#000000');

/** Everything where it is at the time on the timeline, apart as the slider says. */
const place = () => {
    const now = current.value;

    for (const one of shown) {
        const progress = progressAt(played.value, one.step, at.value);
        const notYet =
            progress <= 0 && at.value < played.value.starts[one.step];
        one.group.visible = !notYet;
        const from = flyFrom(one.apart, far);
        const spread = scaled(one.apart, apart.value);
        one.group.position.set(
            spread[0] + from[0] * (1 - progress),
            spread[1] + from[1] * (1 - progress),
            spread[2] + from[2] * (1 - progress),
        );

        for (const material of one.materials) {
            material.emissive.copy(one.step === now ? LIT : UNLIT);
            material.emissiveIntensity = one.step === now ? 0.45 : 0;
        }
    }

    stage.draw();
};

const draw = (made: Guide) => {
    letGo(root);
    root.clear();
    shown = [];

    const stepOf = new Map<string, number>();
    made.steps.forEach((step, i) =>
        step.parts.forEach((part) => stepOf.set(part, i)),
    );
    const offsets = explodeOffsets(
        made.copies.map((copy) => ({ key: copy.key, box: copy.box })),
    );
    const colour = props.plan.read.value.settings.color;

    for (const copy of made.copies) {
        const group = new Group();
        const materials: MeshStandardMaterial[] = [];

        for (const piece of copy.pieces) {
            const material = new MeshStandardMaterial({
                ...paintOf(piece.color || colour || MODEL_COLOR),
                metalness: 0.1,
                roughness: piece.clear ? 0.25 : 0.6,
            });
            materials.push(material);
            group.add(new Mesh(shaded(piece.mesh), material));
        }

        root.add(group);
        shown.push({
            group,
            materials,
            step: stepOf.get(copy.part) ?? made.steps.length - 1,
            apart: offsets.get(copy.key) ?? [0, 0, 0],
        });
    }

    const box = made.copies.reduce(
        (size, copy) =>
            Math.max(size, ...copy.box.max.map((v, k) => v - copy.box.min[k])),
        0,
    );
    far = Math.max(box, 1e-3) * 0.6;

    // Framed with it halfway apart, so pulled apart it is still in sight
    at.value = played.value.length;
    const was = apart.value;
    apart.value = 0.5;
    place();
    root.updateMatrixWorld(true);
    stage.show(root, { centre: false, reframe: true });
    apart.value = was;
    place();
};

const make = async () => {
    making.value = true;
    failed.value = '';

    try {
        const { buildGuide } = await import('./guide');
        const made = await buildGuide(
            props.plan.worked.value.parts,
            props.plan.mmPerUnit.value,
            props.plan.components.value,
        );
        guide.value = made;
        draw(made);
    } catch (error) {
        failed.value = (error as Error).message || 'It could not be built.';
    } finally {
        making.value = false;
    }
};

onMounted(() => void make());

watch([at, apart, pace], place);

// ---- playing ----

let frame = 0;
let last = 0;

const tick = (time: number) => {
    // In time, however slowly it draws: a quarter second at most at once
    const step = Math.min(0.25, (time - last) / 1000);
    last = time;
    at.value = Math.min(played.value.length, at.value + step);

    if (at.value >= played.value.length) {
        playing.value = false;

        return;
    }

    frame = requestAnimationFrame(tick);
};

watch(playing, (now) => {
    cancelAnimationFrame(frame);

    if (now) {
        if (at.value >= played.value.length) {
            at.value = 0;
        }

        last = performance.now();
        frame = requestAnimationFrame(tick);
    }
});

const togglePlay = () => (playing.value = !playing.value);

/** Shown built up to a step, that step lit. */
const goTo = (step: number) => {
    playing.value = false;
    at.value = doneAt(played.value, step, PACES[pace.value]);
};

onBeforeUnmount(() => {
    cancelAnimationFrame(frame);
    letGo(root);
});

// ---- as a video ----

const caption = (time: number) => {
    const steps = guide.value?.steps ?? [];
    const i = stepAt(played.value, time);

    return i < 0
        ? props.plan.title.value || 'Build guide'
        : `${i + 1} of ${steps.length} · ${steps[i].title}`;
};

const toVideo = async () => {
    playing.value = false;
    filming.value = true;

    try {
        const video = await film({
            source: () => stage.element(),
            length: played.value.length,
            // Placed now, so the stage draws it in the frame filmed next
            show: (time) => {
                at.value = time;
                place();
            },
            caption,
        });
        const name = `${(props.plan.title.value || 'Design').replace(/[\\/:*?"<>|]+/g, '-')} build guide.webm`;
        const stored = await uploadToDrive(
            new File([video], name, { type: 'video/webm' }),
        );
        toast.success(`${stored.name} is in the Drive.`, {
            action: {
                label: 'Watch it',
                onClick: () =>
                    viewer.open([
                        { type: 'video', src: stored.url, title: stored.name },
                    ]),
            },
        });
    } catch (error) {
        toast.error((error as Error).message || 'The video couldn’t be made.');
    } finally {
        filming.value = false;
    }
};

const PACE_OPTIONS = [
    { value: 'slow' as const, label: 'Slow', test: 'guide-pace-slow' },
    { value: 'normal' as const, label: 'Normal', test: 'guide-pace-normal' },
    { value: 'fast' as const, label: 'Fast', test: 'guide-pace-fast' },
];
</script>

<template>
    <div
        class="flex min-h-0 flex-1 flex-col gap-3 md:flex-row"
        data-test="design-guide"
        :data-steps="guide?.steps.length ?? 0"
        :data-current="current"
    >
        <div class="flex min-h-0 flex-1 flex-col gap-2">
            <div
                ref="host"
                class="guide-stage relative min-h-[40dvh] flex-1 touch-none overflow-hidden rounded-md border md:min-h-0"
                data-test="guide-stage"
            >
                <div
                    v-if="making || failed"
                    class="text-muted-foreground absolute inset-0 flex items-center justify-center gap-2 text-sm"
                >
                    <LoaderCircle v-if="making" class="size-4 animate-spin" />
                    {{ making ? 'Building each part…' : failed }}
                </div>
            </div>

            <div class="flex flex-wrap items-center gap-2">
                <Button
                    size="sm"
                    :disabled="!guide || filming"
                    data-test="guide-play"
                    @click="togglePlay"
                >
                    <Pause v-if="playing" class="size-4" />
                    <Play v-else class="size-4" />
                    {{ playing ? 'Pause' : 'Play' }}
                </Button>
                <RangeField
                    v-model="at"
                    label="Time"
                    class="min-w-32 flex-1"
                    :min="0"
                    :max="played.length"
                    :step="0.01"
                    :format="(value) => `${value.toFixed(1)} s`"
                    :disabled="!guide || filming"
                    data-test="guide-time"
                    @input="playing = false"
                />
            </div>
            <div class="flex flex-wrap items-center gap-2">
                <RangeField
                    v-model="apart"
                    label="Together to apart"
                    class="min-w-40 flex-1"
                    :min="0"
                    :max="1"
                    :step="0.01"
                    :format="(value) => `${Math.round(value * 100)}% apart`"
                    :disabled="!guide"
                    data-test="guide-apart"
                />
                <SegmentTabs
                    v-model="pace"
                    :options="PACE_OPTIONS"
                    label="How fast it plays"
                />
                <Button
                    size="sm"
                    variant="outline"
                    :disabled="!guide || filming"
                    data-test="guide-video"
                    @click="toVideo"
                >
                    <LoaderCircle v-if="filming" class="size-4 animate-spin" />
                    <Clapperboard v-else class="size-4" />
                    {{ filming ? 'Filming…' : 'Video to the Drive' }}
                </Button>
            </div>
        </div>

        <ol
            class="flex max-h-[30dvh] shrink-0 flex-col gap-1 overflow-y-auto md:max-h-none md:w-72"
            data-test="guide-steps"
        >
            <li v-for="(step, i) in guide?.steps ?? []" :key="step.key">
                <button
                    type="button"
                    class="hover:bg-accent flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left text-sm"
                    :class="
                        i === current
                            ? 'bg-amber-100 font-medium dark:bg-amber-900/40'
                            : ''
                    "
                    :data-test="`guide-step-${i}`"
                    :aria-current="i === current ? 'step' : undefined"
                    @click="goTo(i)"
                >
                    <span
                        class="text-muted-foreground mt-0.5 w-5 shrink-0 text-right text-xs tabular-nums"
                        >{{ i + 1 }}</span
                    >
                    <span>{{ step.title }}</span>
                </button>
            </li>
        </ol>
    </div>
</template>

<style scoped>
.guide-stage :deep(.model-canvas) {
    display: block;
    width: 100%;
    height: 100%;
}
</style>
