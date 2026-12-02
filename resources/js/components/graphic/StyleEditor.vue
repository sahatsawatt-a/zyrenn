<script setup lang="ts">
import RangeField from '@/components/common/RangeField.vue';
import ColourChip from '@/features/boards/inspector/ColourChip.vue';
import { STYLE_STARTS } from '@/lib/graphic/layers';
import type { LayerStyle } from '@/lib/graphic/layers';

// A layer's style, drawn round whatever it is -- words, a shape, a picture,
// paint: a drop shadow, a glow and an outline, each turned on and set.

const style = defineModel<LayerStyle | undefined>('style');
const emit = defineEmits<{ settle: [] }>();

type Part = keyof LayerStyle;

const set = (made: LayerStyle, settle = true) => {
    style.value = made.shadow || made.glow || made.outline ? made : undefined;

    if (settle) {
        emit('settle');
    }
};

const toggle = (part: Part) => {
    const now = { ...style.value };

    if (now[part]) {
        delete now[part];
    } else {
        Object.assign(now, { [part]: { ...STYLE_STARTS[part] } });
    }

    set(now);
};

const change = <P extends Part>(
    part: P,
    patch: Partial<NonNullable<LayerStyle[P]>>,
    settle = true,
) =>
    set(
        { ...style.value, [part]: { ...style.value?.[part], ...patch } },
        settle,
    );

const PARTS: { id: Part; label: string }[] = [
    { id: 'shadow', label: 'Drop shadow' },
    { id: 'glow', label: 'Glow' },
    { id: 'outline', label: 'Outline' },
];
</script>

<template>
    <section class="flex flex-col gap-2" data-test="layer-style">
        <h4 class="text-xs font-medium">Style</h4>
        <div class="flex flex-wrap gap-3 text-xs">
            <label
                v-for="part in PARTS"
                :key="part.id"
                class="flex items-center gap-1.5"
            >
                <input
                    type="checkbox"
                    :checked="!!style?.[part.id]"
                    :data-test="`style-${part.id}`"
                    @change="toggle(part.id)"
                />
                {{ part.label }}
            </label>
        </div>

        <div v-if="style?.shadow" class="grid gap-1.5 rounded-md border p-2">
            <div class="flex items-center justify-between text-xs">
                <span class="font-medium">Drop shadow</span>
                <ColourChip
                    :colour="style.shadow.colour"
                    label="Shadow colour"
                    side="left"
                    @pick="change('shadow', { colour: $event })"
                />
            </div>
            <RangeField
                :model-value="Math.round(style.shadow.opacity * 100)"
                label="How dark"
                unit="%"
                @update:model-value="
                    change('shadow', { opacity: $event / 100 }, false)
                "
                @change="emit('settle')"
            />
            <RangeField
                :model-value="style.shadow.distance"
                label="How far"
                :min="0"
                :max="200"
                unit=" px"
                data-test="style-shadow-distance"
                @update:model-value="
                    change('shadow', { distance: $event }, false)
                "
                @change="emit('settle')"
            />
            <RangeField
                :model-value="style.shadow.blur"
                label="How soft"
                :min="0"
                :max="200"
                unit=" px"
                @update:model-value="change('shadow', { blur: $event }, false)"
                @change="emit('settle')"
            />
            <RangeField
                :model-value="style.shadow.angle"
                label="Which way"
                :min="0"
                :max="360"
                unit="°"
                @update:model-value="change('shadow', { angle: $event }, false)"
                @change="emit('settle')"
            />
        </div>

        <div v-if="style?.glow" class="grid gap-1.5 rounded-md border p-2">
            <div class="flex items-center justify-between text-xs">
                <span class="font-medium">Glow</span>
                <ColourChip
                    :colour="style.glow.colour"
                    label="Glow colour"
                    side="left"
                    @pick="change('glow', { colour: $event })"
                />
            </div>
            <RangeField
                :model-value="style.glow.size"
                label="How far it reaches"
                :min="1"
                :max="200"
                unit=" px"
                data-test="style-glow-size"
                @update:model-value="change('glow', { size: $event }, false)"
                @change="emit('settle')"
            />
            <RangeField
                :model-value="Math.round(style.glow.opacity * 100)"
                label="How strong"
                unit="%"
                @update:model-value="
                    change('glow', { opacity: $event / 100 }, false)
                "
                @change="emit('settle')"
            />
        </div>

        <div v-if="style?.outline" class="grid gap-1.5 rounded-md border p-2">
            <div class="flex items-center justify-between text-xs">
                <span class="font-medium">Outline</span>
                <ColourChip
                    :colour="style.outline.colour"
                    label="Outline colour"
                    side="left"
                    @pick="change('outline', { colour: $event })"
                />
            </div>
            <RangeField
                :model-value="style.outline.width"
                label="How thick"
                :min="1"
                :max="100"
                unit=" px"
                data-test="style-outline-width"
                @update:model-value="
                    change('outline', { width: $event }, false)
                "
                @change="emit('settle')"
            />
        </div>
    </section>
</template>
