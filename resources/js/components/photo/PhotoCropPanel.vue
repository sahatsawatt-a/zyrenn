<script setup lang="ts">
import RangeField from '@/components/common/RangeField.vue';
import {
    Circle,
    FlipHorizontal2,
    FlipVertical2,
    RectangleHorizontal,
    RotateCcw,
    RotateCw,
    Squircle,
} from '@lucide/vue';
import type { Component } from 'vue';
import { Button } from '@/components/ui/button';
import type { PhotoEdit, Shape, Size } from '@/lib/photo';
import { CROP_RATIOS as ratios, heldRatio, largestCrop } from '@/lib/photo';
import Tip from '@/components/common/Tip.vue';
import { usePhotoTurn } from './composables/usePhotoTurn';

// The photo editor's Crop tab: the ratio and shape it is cut to, a quarter
// turn or a flip, and straightening. Each change is worked out once from the
// edit as it is, then told: what is told is read back only once it is shown.

const props = defineProps<{
    size: Size;
    /** Side by side in the bar over the picture. */
    bar?: boolean;
}>();
const edit = defineModel<PhotoEdit>('edit', { required: true });
/** The ratio the crop is held to, by its id. */
const ratio = defineModel<string>('ratio', { required: true });
/** A change to keep as a step to undo. */
const emit = defineEmits<{ settle: [] }>();

/** A ratio chosen: the crop the largest of it there is room for, on `start`. */
const chooseRatio = (id: string, start = edit.value) => {
    const held = heldRatio(id, props.size, start.rotate);
    ratio.value = id;
    edit.value = held ? { ...start, crop: largestCrop(held) } : start;
    emit('settle');
};

const shapes: { shape: Shape; label: string; icon: Component }[] = [
    { shape: 'rect', label: 'Rectangle', icon: RectangleHorizontal },
    { shape: 'rounded', label: 'Rounded', icon: Squircle },
    { shape: 'circle', label: 'Circle', icon: Circle },
];

/** A circle starts square; any other ratio can be chosen after. */
const chooseShape = (shape: Shape) => {
    const shaped = { ...edit.value, shape };

    if (shape === 'circle' && ratio.value !== '1:1') {
        chooseRatio('1:1', shaped);
    } else {
        edit.value = shaped;
        emit('settle');
    }
};

const setAngle = (angle: number) => {
    edit.value = { ...edit.value, angle };
};

const { turnBy, flipAcross } = usePhotoTurn(edit, ratio, () => emit('settle'));
</script>

<template>
    <div
        class="flex"
        :class="bar ? 'items-center gap-4' : 'flex-col gap-5'"
        :data-test="`photo-panel-crop`"
    >
        <section :class="bar && 'flex shrink-0 items-center gap-3'">
            <h3 v-if="!bar" class="mb-2 text-xs font-medium">
                Ratio and shape
            </h3>
            <div :class="bar ? 'flex gap-0.5' : 'grid grid-cols-4 gap-1'">
                <button
                    v-for="each in ratios"
                    :key="each.id"
                    type="button"
                    class="rounded-md border px-1 py-1 text-xs"
                    :class="[
                        bar && 'px-2 py-0.5 whitespace-nowrap',
                        ratio === each.id
                            ? 'bg-primary text-primary-foreground border-primary'
                            : 'hover:bg-accent',
                        !bar && each.id === 'original' && 'col-span-2',
                    ]"
                    :data-test="`ratio-${each.id}`"
                    @click="chooseRatio(each.id)"
                >
                    {{ each.label }}
                </button>
            </div>
            <div
                :class="bar ? 'flex gap-0.5' : 'mt-1.5 grid grid-cols-3 gap-1'"
            >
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
                    :aria-label="each.label"
                    :title="bar ? each.label : undefined"
                    :data-test="`shape-${each.shape}`"
                    @click="chooseShape(each.shape)"
                >
                    <component :is="each.icon" class="size-3.5" />
                    {{ bar ? '' : each.label }}
                </button>
            </div>
        </section>

        <section :class="bar && 'flex shrink-0 items-center gap-3'">
            <h3 v-if="!bar" class="mb-2 text-xs font-medium">Turn & flip</h3>
            <div :class="bar ? 'flex gap-0.5' : 'grid grid-cols-4 gap-1'">
                <Tip text="Turn left">
                    <Button
                        :variant="bar ? 'ghost' : 'outline'"
                        :size="bar ? 'icon-sm' : 'icon'"
                        aria-label="Turn left"
                        data-test="turn-left"
                        @click="turnBy(false)"
                    >
                        <RotateCcw class="size-4" />
                    </Button>
                </Tip>
                <Tip text="Turn right">
                    <Button
                        :variant="bar ? 'ghost' : 'outline'"
                        :size="bar ? 'icon-sm' : 'icon'"
                        aria-label="Turn right"
                        data-test="turn-right"
                        @click="turnBy(true)"
                    >
                        <RotateCw class="size-4" />
                    </Button>
                </Tip>
                <Tip text="Flip left to right">
                    <Button
                        :variant="bar ? 'ghost' : 'outline'"
                        :size="bar ? 'icon-sm' : 'icon'"
                        aria-label="Flip left to right"
                        data-test="flip-x"
                        @click="flipAcross('x')"
                    >
                        <FlipHorizontal2 class="size-4" />
                    </Button>
                </Tip>
                <Tip text="Flip upside down">
                    <Button
                        :variant="bar ? 'ghost' : 'outline'"
                        :size="bar ? 'icon-sm' : 'icon'"
                        aria-label="Flip upside down"
                        data-test="flip-y"
                        @click="flipAcross('y')"
                    >
                        <FlipVertical2 class="size-4" />
                    </Button>
                </Tip>
            </div>
            <label
                :class="
                    bar
                        ? 'flex items-center gap-2 whitespace-nowrap'
                        : 'mt-3 block'
                "
            >
                <span
                    class="text-muted-foreground flex items-center text-xs"
                    :class="!bar && 'mb-1'"
                >
                    Straighten
                    <span
                        class="tabular-nums"
                        :class="bar ? 'ml-1.5 w-10' : 'ml-auto'"
                        >{{ edit.angle > 0 ? '+' : '' }}{{ edit.angle }}°</span
                    >
                </span>
                <RangeField
                    :model-value="edit.angle"
                    label="Straighten"
                    :min="-45"
                    :max="45"
                    :step="0.5"
                    :format="false"
                    :class="bar ? 'w-36' : 'w-full'"
                    data-test="straighten"
                    @update:model-value="setAngle($event)"
                    @change="emit('settle')"
                    @dblclick="
                        setAngle(0);
                        emit('settle');
                    "
                />
            </label>
        </section>
    </div>
</template>
