<script setup lang="ts">
import { router } from '@inertiajs/vue3';
import { Box, Combine, Merge, Scissors, SquareMinus } from '@lucide/vue';
import type { Component } from 'vue';
import { computed, ref } from 'vue';
import { toast } from 'vue-sonner';
import NumberField from '@/components/common/NumberField.vue';
import SegmentTabs from '@/components/common/SegmentTabs.vue';
import Tip from '@/components/common/Tip.vue';
import { Button } from '@/components/ui/button';
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from '@/components/ui/popover';
import type { useBoard } from '@/features/boards/canvas/useBoard';
import { owned } from '@/lib/projects';
import { store as designStore } from '@/routes/designs';
import { store as projectDesignStore } from '@/routes/projects/designs';
import type { Combine as How } from './combine';
import { asPath, combine } from './combine';
import type { CadSettings, LaserOp } from './context';
import { LASER, laserOf, mm, units } from './context';
import { outlinesOf } from './outline';
import { materialOf } from './materials';
import { stitches } from './stitch';
import { designOf } from './to3d';

// What a CAD board's inspector shows above the rest: what the laser does
// along what is chosen, where it is and how big in millimetres (and turned
// how far), and making shapes into one -- joined, cut out, or where they
// overlap -- or into a 3D design as thick as the sheet.
const props = defineProps<{
    board: ReturnType<typeof useBoard>;
    cad: CadSettings;
    title: string;
}>();

const chosen = computed(() =>
    props.board.selected.value.filter(
        (item) => !(item.kind === 'frame' && item.locked),
    ),
);
const one = computed(() =>
    chosen.value.length === 1 ? chosen.value[0] : null,
);
const outlined = computed(() =>
    chosen.value.filter((item) => outlinesOf(item).closed.length > 0),
);

// ---- what the laser does ----

const op = computed<LaserOp | 'mixed'>(() => {
    const ops = new Set(chosen.value.map(laserOf));

    return ops.size === 1 ? [...ops][0] : 'mixed';
});

const setOp = (next: LaserOp | 'mixed') => {
    if (next === 'mixed') {
        return;
    }

    const look = LASER[next];
    props.board.commit();
    props.board.updateEach(
        new Map(
            chosen.value.map((item) => [
                item.id,
                { laser: next, stroke: look.stroke, fill: look.fill },
            ]),
        ),
    );
};

const OPS = (Object.keys(LASER) as LaserOp[]).map((key) => ({
    value: key,
    label: LASER[key].label,
    test: `cad-op-${key}`,
}));

// ---- where and how big, in mm ----

const field = (key: 'x' | 'y' | 'width' | 'height') =>
    one.value ? mm(one.value[key]) : null;

const place = (
    key: 'x' | 'y' | 'width' | 'height' | 'rotation',
    value: number | null,
) => {
    const item = one.value;

    if (!item || value === null || !Number.isFinite(value)) {
        return;
    }

    props.board.commit();
    props.board.updateEach(
        new Map([
            [
                item.id,
                key === 'rotation'
                    ? { rotation: value }
                    : {
                          [key]:
                              key === 'x' || key === 'y'
                                  ? units(value)
                                  : Math.max(12, units(value)),
                      },
            ],
        ]),
    );
};

// ---- many into one ----

const working = ref(false);

const COMBINES: { how: How; label: string; tip: string; icon: Component }[] = [
    {
        how: 'join',
        label: 'Join',
        tip: 'Join them into one outline',
        icon: Merge,
    },
    {
        how: 'cut',
        label: 'Cut out',
        tip: 'Cut the others out of the lowest',
        icon: SquareMinus,
    },
    {
        how: 'overlap',
        label: 'Overlap',
        tip: 'Keep only where they all overlap',
        icon: Combine,
    },
];

const together = async (how: How) => {
    // In the order they are drawn: the lowest first
    const order = new Map(
        props.board.items.value.map((item, at) => [item.id, at]),
    );
    const items = [...outlined.value].sort(
        (a, b) => order.get(a.id)! - order.get(b.id)!,
    );

    if (items.length < 2) {
        return;
    }

    working.value = true;

    try {
        const contours = await combine(items, how);

        if (!contours.length) {
            toast.info('Nothing is left of them: they don’t overlap.');

            return;
        }

        const first = items[0];
        const op = laserOf(first);
        const path = Object.assign(
            props.board.makeItem('path', 0, 0, LASER[op]),
            asPath(contours),
            { laser: op, lineWidth: first.lineWidth },
        );
        props.board.remove(items.map((item) => item.id));
        props.board.place([path]);
    } finally {
        working.value = false;
    }
};

// ---- stitch holes, for leather ----

const stitching = ref({ inset: 3, spacing: 4, hole: 1.2 });
const stitchOpen = ref(false);

const STITCH_FIELDS = [
    { key: 'inset', label: 'In from the edge' },
    { key: 'spacing', label: 'Apart' },
    { key: 'hole', label: 'Hole' },
] as const;

const stitch = async () => {
    const item = one.value;

    if (!item) {
        return;
    }

    working.value = true;

    try {
        const holes = await stitches(outlinesOf(item).closed, {
            inset: units(stitching.value.inset),
            spacing: units(stitching.value.spacing),
            hole: units(stitching.value.hole),
        });

        if (!holes.length) {
            toast.info('It is too small for stitches that far in.');

            return;
        }

        props.board.place([
            Object.assign(
                props.board.makeItem('path', 0, 0, LASER.cut),
                asPath(holes),
                { laser: 'cut' as const },
            ),
        ]);
        stitchOpen.value = false;
    } finally {
        working.value = false;
    }
};

// ---- into 3D ----

const toDesign = async () => {
    working.value = true;

    try {
        const contours = await combine(outlined.value, 'join');

        if (!contours.length) {
            return;
        }

        router.post(owned(designStore, projectDesignStore).url(), {
            title: `${props.title || 'Drawing'} in 3D`,
            source: designOf(
                contours,
                props.cad.thickness,
                props.title || 'Drawing',
                materialOf(props.cad.material).colour,
            ),
        });
    } finally {
        working.value = false;
    }
};
</script>

<template>
    <div
        v-if="chosen.length"
        class="inspector-section space-y-3"
        data-test="cad-inspector"
    >
        <SegmentTabs
            :model-value="op"
            :options="OPS"
            label="What the laser does"
            @update:model-value="setOp"
        />

        <div
            v-if="one"
            class="grid grid-cols-3 gap-2 text-xs"
            data-test="cad-geometry"
        >
            <label
                v-for="key in ['x', 'y'] as const"
                :key="key"
                class="text-muted-foreground space-y-1"
            >
                {{ key.toUpperCase() }} mm
                <NumberField
                    :model-value="field(key)"
                    :label="`${key.toUpperCase()} in mm`"
                    :step="0.1"
                    :data-test="`cad-${key}`"
                    @update:model-value="place(key, $event)"
                />
            </label>
            <label class="text-muted-foreground space-y-1">
                Turn °
                <NumberField
                    :model-value="Math.round((one.rotation ?? 0) * 10) / 10"
                    label="Turned, in degrees"
                    :step="1"
                    data-test="cad-rotation"
                    @update:model-value="place('rotation', $event)"
                />
            </label>
            <label
                v-for="key in ['width', 'height'] as const"
                :key="key"
                class="text-muted-foreground space-y-1"
            >
                {{ key === 'width' ? 'W' : 'H' }} mm
                <NumberField
                    :model-value="field(key)"
                    :label="`${key} in mm`"
                    :min="1.2"
                    :step="0.1"
                    :data-test="`cad-${key}`"
                    @update:model-value="place(key, $event)"
                />
            </label>
        </div>

        <div
            v-if="outlined.length > 1"
            class="flex flex-wrap gap-1.5"
            data-test="cad-combine"
        >
            <Tip
                v-for="option in COMBINES"
                :key="option.how"
                :text="option.tip"
            >
                <Button
                    variant="outline"
                    size="sm"
                    :disabled="working"
                    :data-test="`cad-${option.how}`"
                    @click="together(option.how)"
                >
                    <component :is="option.icon" class="size-4" />
                    {{ option.label }}
                </Button>
            </Tip>
        </div>

        <Popover v-if="one && outlined.length === 1" v-model:open="stitchOpen">
            <PopoverTrigger as-child>
                <Button
                    variant="outline"
                    size="sm"
                    class="w-full"
                    data-test="cad-stitch"
                >
                    <Scissors class="size-4" /> Stitch holes
                </Button>
            </PopoverTrigger>
            <PopoverContent class="w-64 space-y-3" align="end">
                <p class="text-muted-foreground text-xs">
                    A ring of holes inside its edge, to sew it to another part
                    through.
                </p>
                <div class="grid grid-cols-3 gap-2">
                    <label
                        v-for="field in STITCH_FIELDS"
                        :key="field.key"
                        class="text-muted-foreground space-y-1 text-xs"
                    >
                        {{ field.label }}
                        <NumberField
                            :model-value="stitching[field.key]"
                            :label="`${field.label} (mm)`"
                            :min="0.5"
                            :step="0.1"
                            unit="mm"
                            compact
                            @update:model-value="
                                stitching[field.key] = Number($event) || 0
                            "
                        />
                    </label>
                </div>
                <Button
                    size="sm"
                    class="w-full"
                    :disabled="working"
                    data-test="cad-stitch-add"
                    @click="stitch"
                    >Add the holes</Button
                >
            </PopoverContent>
        </Popover>

        <Tip
            v-if="outlined.length"
            :text="`A 3D design of it, ${cad.thickness} mm thick`"
        >
            <Button
                variant="outline"
                size="sm"
                class="w-full"
                :disabled="working"
                data-test="cad-to-3d"
                @click="toDesign"
            >
                <Box class="size-4" /> Make it 3D
            </Button>
        </Tip>
    </div>
</template>
