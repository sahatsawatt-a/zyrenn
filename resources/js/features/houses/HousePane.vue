<script setup lang="ts">
// A house in 3D with what it is looked at by (#140): to look round it or walk
// through it, the hour of the sun, the roof on or off, the lights, how high
// the eyes are, how finely it is drawn, and a picture or a GLB of it. Shown
// beside its floor plan, and on a house's own page.
import {
    Box,
    Camera,
    Download,
    Footprints,
    House,
    Lamp,
    Rotate3d,
    ScanEye,
} from '@lucide/vue';
import { computed, defineAsyncComponent, ref, watch } from 'vue';
import RangeField from '@/components/common/RangeField.vue';
import SegmentTabs from '@/components/common/SegmentTabs.vue';
import Tip from '@/components/common/Tip.vue';
import { Button } from '@/components/ui/button';
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from '@/components/ui/popover';
import type { PlanItem, PlanSettings } from '@/features/floorplans/model';
import { isRoom, settingsOf } from '@/features/floorplans/model';
import { deliver } from '@/lib/exporting';
import type HouseViewOf from './HouseView.vue';
import type { HouseMode, HouseQuality, Where } from './useHouseStage';

// three.js comes with the view, loaded when the pane is first shown: a plan's
// board opens without it
const HouseView = defineAsyncComponent(() => import('./HouseView.vue'));

const props = defineProps<{
    items: PlanItem[];
    settings: Partial<PlanSettings> | null;
    /** The storey looked at from outside, and walked from. */
    storey: string;
    /** Its title, for the files it gives. */
    title: string;
    /** A room picked on the plan: walking starts there. */
    startAt?: { x: number; y: number } | null;
    /**
     * Where the walker was dropped on the plan (board units): walking starts
     * there at once, a new drop each time `seq` changes.
     */
    dropAt?: { x: number; y: number; storey: string; seq: number } | null;
    /** Where the view was left is kept under this name (a board's ref). */
    remember?: string | null;
}>();

const emit = defineEmits<{ where: [where: Where | null] }>();

const view = ref<InstanceType<typeof HouseViewOf> | null>(null);
const mode = ref<HouseMode>('orbit');
const time = ref(10);
const roof = ref(true);
// Looked into from above: the storey drawn on, with what is over it lifted off
const inside = ref(false);
// On unless put out: a building is seen lit inside
const lights = ref(true);
const eye = ref(1.6);
// Brisker than a real 1.4 m/s: a big house is crossed in a few seconds
const speed = ref(3);
const quality = ref<HouseQuality>('auto');
const busy = ref(false);

/** Where to start walking: the room picked, or the biggest one on this storey. */
const start = computed(() => {
    if (props.startAt) {
        return props.startAt;
    }

    const rooms = props.items
        .filter(isRoom)
        .filter((room) => room.plan.storey === props.storey);
    // A living room, or a hall (a lobby, an aisle), before anything else
    const living =
        rooms.find((room) => room.plan.use === 'living') ??
        rooms.find((room) => room.plan.use === 'hall') ??
        rooms[0];

    return living
        ? { x: living.x + living.width / 2, y: living.y + living.height / 2 }
        : null;
});

const setMode = (next: HouseMode) => {
    if (next === 'walk') {
        const at = start.value;

        if (at) {
            view.value?.walkFrom(at, props.storey);
        }

        mode.value = 'walk';
    } else {
        mode.value = 'orbit';
        emit('where', null);
    }
};

// The walker dropped on the plan: walk from there, as soon as the view is up
let walked = 0;
watch(
    () => [props.dropAt, view.value] as const,
    ([drop, house]) => {
        if (drop && house && drop.seq !== walked) {
            walked = drop.seq;
            house.walkFrom({ x: drop.x, y: drop.y }, drop.storey);
            mode.value = 'walk';
        }
    },
    { immediate: true },
);

const onMode = (next: HouseMode) => {
    mode.value = next;

    if (next === 'orbit') {
        emit('where', null);
    }
};

const fileName = (ending: string) =>
    `${(props.title || 'House').replace(/[/\\:*?"<>|]+/g, '-')}.${ending}`;

const save = async (what: 'glb' | 'png') => {
    if (!view.value || busy.value) {
        return;
    }

    busy.value = true;

    try {
        const blob =
            what === 'glb'
                ? await view.value.exportGlb()
                : await view.value.picture();
        await deliver(
            new File([blob], fileName(what), {
                type: what === 'glb' ? 'model/gltf-binary' : 'image/png',
            }),
            'download',
        );
    } finally {
        busy.value = false;
    }
};

const hasStoreysAbove = computed(
    () => settingsOf(props.settings).storeys.length > 1,
);

const QUALITIES: { value: HouseQuality; label: string }[] = [
    { value: 'auto', label: 'Auto' },
    { value: 'low', label: 'Low' },
    { value: 'medium', label: 'Medium' },
    { value: 'high', label: 'High' },
];

defineExpose({
    walkFrom: (at: { x: number; y: number }, storey: string) =>
        view.value?.walkFrom(at, storey),
});
</script>

<template>
    <div class="house-pane" data-test="house-pane">
        <HouseView
            ref="view"
            :items="items"
            :settings="settings"
            :mode="mode"
            :storey="mode === 'orbit' && inside ? storey : null"
            :time="time"
            :roof="roof && !(mode === 'orbit' && inside)"
            :lights="lights"
            :eye="eye"
            :speed="speed"
            :remember="remember ?? null"
            :quality="quality"
            @where="emit('where', $event)"
            @mode="onMode"
        />

        <div class="house-bar">
            <Tip
                :text="
                    mode === 'walk'
                        ? 'Look round it from outside'
                        : 'Walk through it at eye height'
                "
            >
                <Button
                    size="sm"
                    :variant="mode === 'walk' ? 'default' : 'secondary'"
                    data-test="house-walk"
                    :data-value="mode"
                    @click="setMode(mode === 'walk' ? 'orbit' : 'walk')"
                >
                    <Footprints v-if="mode === 'orbit'" class="size-4" />
                    <Rotate3d v-else class="size-4" />
                    {{ mode === 'walk' ? 'Look round' : 'Walk' }}
                </Button>
            </Tip>

            <Tip
                :text="
                    inside
                        ? 'The whole house'
                        : hasStoreysAbove
                          ? 'Look inside this storey, from above'
                          : 'Look inside, from above'
                "
            >
                <button
                    v-if="mode === 'orbit'"
                    type="button"
                    class="house-toggle"
                    :class="{ 'is-on': inside }"
                    :aria-pressed="inside"
                    aria-label="Look inside"
                    data-test="house-inside"
                    @click="inside = !inside"
                >
                    <ScanEye class="size-4" />
                </button>
            </Tip>

            <Tip :text="roof ? 'Take the roof off' : 'Put the roof on'">
                <button
                    type="button"
                    class="house-toggle"
                    :class="{ 'is-on': roof }"
                    :aria-pressed="roof"
                    aria-label="Roof"
                    data-test="house-roof"
                    @click="roof = !roof"
                >
                    <House class="size-4" />
                </button>
            </Tip>

            <Tip :text="lights ? 'Lights off' : 'Lights on'">
                <button
                    type="button"
                    class="house-toggle"
                    :class="{ 'is-on': lights }"
                    :aria-pressed="lights"
                    aria-label="Lights"
                    data-test="house-lights"
                    @click="lights = !lights"
                >
                    <Lamp class="size-4" />
                </button>
            </Tip>

            <Popover>
                <PopoverTrigger as-child>
                    <button
                        type="button"
                        class="house-toggle"
                        aria-label="More"
                        data-test="house-more"
                    >
                        <Box class="size-4" />
                    </button>
                </PopoverTrigger>
                <PopoverContent class="w-64 space-y-3 p-3" align="end">
                    <label class="block space-y-1 text-xs">
                        <span class="text-muted-foreground"
                            >Sun at {{ time }}:00</span
                        >
                        <RangeField
                            v-model="time"
                            label="The hour of the sun"
                            :min="0"
                            :max="23"
                            :step="1"
                            :format="false"
                            data-test="house-time"
                        />
                    </label>
                    <label class="block space-y-1 text-xs">
                        <span class="text-muted-foreground"
                            >Walking {{ speed.toFixed(1) }} m/s; Shift runs at
                            twice it</span
                        >
                        <RangeField
                            v-model="speed"
                            label="Walking speed"
                            :min="1"
                            :max="10"
                            :step="0.5"
                            :format="false"
                            data-test="house-speed"
                        />
                    </label>
                    <label class="block space-y-1 text-xs">
                        <span class="text-muted-foreground"
                            >Eyes {{ eye.toFixed(2) }} m off the floor,
                            walking</span
                        >
                        <RangeField
                            v-model="eye"
                            label="Eye height"
                            :min="1.0"
                            :max="2.0"
                            :step="0.05"
                            :format="false"
                            data-test="house-eye"
                        />
                    </label>
                    <div class="space-y-1 text-xs">
                        <span class="text-muted-foreground"
                            >How finely it is drawn</span
                        >
                        <SegmentTabs
                            v-model="quality"
                            :options="QUALITIES"
                            label="Quality"
                        />
                    </div>
                    <div class="flex gap-1.5">
                        <Button
                            variant="outline"
                            size="sm"
                            class="flex-1"
                            :disabled="busy"
                            data-test="house-picture"
                            @click="save('png')"
                        >
                            <Camera class="size-4" /> Picture
                        </Button>
                        <Button
                            variant="outline"
                            size="sm"
                            class="flex-1"
                            :disabled="busy"
                            data-test="house-glb"
                            @click="save('glb')"
                        >
                            <Download class="size-4" /> GLB
                        </Button>
                    </div>
                    <p class="text-muted-foreground text-[11px]">
                        For planning and seeing a house: not checked for
                        structure, the law or cost.
                    </p>
                </PopoverContent>
            </Popover>
        </div>
    </div>
</template>

<style scoped>
.house-pane {
    position: relative;
    width: 100%;
    height: 100%;
    min-height: 0;
    /* The view's sky, while the view itself is still on its way */
    background-color: #a9c9ea;
}

.house-bar {
    position: absolute;
    top: 0.75rem;
    left: 50%;
    z-index: 10;
    display: flex;
    align-items: center;
    gap: 0.25rem;
    padding: 0.25rem;
    transform: translateX(-50%);
    background-color: var(--background);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    box-shadow: 0 4px 16px -4px rgb(15 23 42 / 0.14);
}

.house-toggle {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 2rem;
    height: 2rem;
    color: var(--muted-foreground);
    border-radius: var(--radius-md);
}

.house-toggle:hover {
    background-color: var(--muted);
}

.house-toggle.is-on {
    color: var(--primary);
}
</style>
