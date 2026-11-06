<script setup lang="ts">
import { computed } from 'vue';
import { toast } from 'vue-sonner';
import RangeField from '@/components/common/RangeField.vue';
import { Button } from '@/components/ui/button';
import { setGrade, setGradeChannel } from '@/lib/mediaEdit';
import type { MediaEdit } from '@/lib/mediaEdit';

// A piece's colour: the plain numbers, then lift, gamma and gain for each of
// red, green and blue. Each slider's middle changes nothing, and what changes
// nothing is not kept, so opening this never makes the edit a changed one.

const props = defineProps<{ chosen: number }>();
const edit = defineModel<MediaEdit>('edit', { required: true });

const piece = computed(() => edit.value.pieces[props.chosen]);

const signed =
    (digits: number, unit = '') =>
    (value: number) =>
        `${value > 0 ? '+' : ''}${value.toFixed(digits)}${unit}`;
const plain = (value: number) => value.toFixed(2);

const PLAIN = [
    {
        key: 'exposure',
        label: 'Exposure',
        as: 0,
        min: -4,
        max: 4,
        step: 0.05,
        format: signed(2, ' stops'),
    },
    {
        key: 'contrast',
        label: 'Contrast',
        as: 1,
        min: 0.25,
        max: 3,
        step: 0.01,
        format: plain,
    },
    {
        key: 'saturation',
        label: 'Saturation',
        as: 1,
        min: 0,
        max: 3,
        step: 0.01,
        format: plain,
    },
    {
        key: 'temperature',
        label: 'Temperature, cooler to warmer',
        as: 0,
        min: -1,
        max: 1,
        step: 0.01,
        format: signed(2),
    },
    {
        key: 'tint',
        label: 'Tint, green to magenta',
        as: 0,
        min: -1,
        max: 1,
        step: 0.01,
        format: signed(2),
    },
] as const;

const WHEELS = [
    {
        key: 'lift',
        label: 'Lift (shadows)',
        as: 0,
        min: -0.5,
        max: 0.5,
        step: 0.005,
        format: signed(3),
    },
    {
        key: 'gamma',
        label: 'Gamma (midtones)',
        as: 1,
        min: 0.2,
        max: 5,
        step: 0.01,
        format: plain,
    },
    {
        key: 'gain',
        label: 'Gain (highlights)',
        as: 1,
        min: 0,
        max: 4,
        step: 0.01,
        format: plain,
    },
] as const;

const CHANNELS = [
    { at: 0, name: 'Red' },
    { at: 1, name: 'Green' },
    { at: 2, name: 'Blue' },
] as const;

const graded = computed(() => !!piece.value?.grade);
const others = computed(
    () => edit.value.pieces.filter((one) => one !== piece.value).length,
);

/** This piece's colour on every piece: each its own copy, to change after. */
function applyToAll() {
    const grade = piece.value.grade;

    for (const one of edit.value.pieces) {
        if (one === piece.value) {
            continue;
        }

        if (grade) {
            one.grade = JSON.parse(JSON.stringify(grade));
        } else {
            delete one.grade;
        }
    }

    toast.success(
        `This colour is on all ${edit.value.pieces.length} pieces now.`,
    );
}
</script>

<template>
    <div v-if="piece" class="space-y-2 text-sm" data-test="video-grade">
        <label v-for="one in PLAIN" :key="one.key" class="block space-y-0.5">
            <span class="text-muted-foreground text-xs">{{ one.label }}</span>
            <RangeField
                :model-value="piece.grade?.[one.key] ?? one.as"
                :label="one.label"
                :min="one.min"
                :max="one.max"
                :step="one.step"
                :format="one.format"
                :data-test="`video-grade-${one.key}`"
                @update:model-value="setGrade(piece, one.key, $event)"
            />
        </label>
        <div v-for="one in WHEELS" :key="one.key" class="space-y-0.5">
            <span class="text-muted-foreground text-xs">{{ one.label }}</span>
            <div
                v-for="channel in CHANNELS"
                :key="channel.at"
                class="flex items-center gap-2"
            >
                <span class="text-muted-foreground w-3 shrink-0 text-xs">{{
                    channel.name[0]
                }}</span>
                <RangeField
                    class="min-w-0 flex-1"
                    :model-value="
                        piece.grade?.[one.key]?.[channel.at] ?? one.as
                    "
                    :label="`${one.label}, ${channel.name}`"
                    :min="one.min"
                    :max="one.max"
                    :step="one.step"
                    :format="one.format"
                    :data-test="`video-grade-${one.key}-${channel.at}`"
                    @update:model-value="
                        setGradeChannel(piece, one.key, channel.at, $event)
                    "
                />
            </div>
        </div>
        <div class="flex flex-wrap gap-2 pt-1">
            <Button
                size="sm"
                variant="outline"
                :disabled="others === 0"
                data-test="video-grade-all"
                @click="applyToAll"
                >Apply to all pieces</Button
            >
            <Button
                size="sm"
                variant="ghost"
                :disabled="!graded"
                data-test="video-grade-reset"
                @click="delete piece.grade"
                >Reset colour</Button
            >
        </div>
    </div>
</template>
