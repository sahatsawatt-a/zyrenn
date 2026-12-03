<script setup lang="ts">
import { ArrowLeftRight, Crosshair } from '@lucide/vue';
import { computed } from 'vue';
import RangeField from '@/components/common/RangeField.vue';
import { Button } from '@/components/ui/button';
import ColourChip from '@/features/boards/inspector/ColourChip.vue';
import { PAINT_LABELS } from '@/lib/graphic/paint';
import type { PaintTool } from '@/lib/graphic/paint';
import type { PaintSettings, usePaint } from './usePaint';

// What the paint tool in hand does, above the selection and the layers: its
// size, how soft its edge is, how solid, its colours, and what each tool has
// of its own -- dodge and burn's tones, the bucket's tolerance, a gradient's
// shape, where the clone stamp copies from, what a pen's pressure changes.

const props = defineProps<{
    paint: ReturnType<typeof usePaint>;
    /** Side by side in the bar over the picture, which names the tool itself. */
    bar?: boolean;
}>();

const field = computed(() =>
    props.bar
        ? 'flex shrink-0 items-center gap-2 text-xs whitespace-nowrap'
        : 'grid gap-1 text-xs',
);
const slider = computed(() => (props.bar ? 'w-36' : ''));

const { tool, settings, onWhat, cloneFrom, pickingSource } = props.paint;

const HINTS: Record<PaintTool, string> = {
    brush: 'Paint on a layer of its own. Alt+click picks a colour from the photo.',
    eraser: 'Takes paint away. On a picture, words or the photo, it hides what you brush by a mask.',
    restore:
        'Brush back what a mask hides, such as a part a removed background took with it.',
    bucket: 'Click to fill what is alike with the colour.',
    gradient: 'Drag across the photo, from the first colour to the second.',
    clone: 'Alt+click where to copy from, then paint where it goes.',
    heal: 'Brush over a spot, a mark or a stray hair: let go and it is mended from what is round it.',
    dodge: 'Brush to lighten.',
    burn: 'Brush to darken.',
    blur: 'Brush to soften.',
    sharpen: 'Brush to bring out detail.',
    smudge: 'Drag to push colour along, as a finger does.',
    eyedropper:
        'Click to take a colour from the photo. Alt+click takes the second colour.',
    redeye: 'Click on a red eye.',
};

const set = <K extends keyof PaintSettings>(
    part: K,
    value: PaintSettings[K],
) => {
    settings.value = { ...settings.value, [part]: value };
};

const sized = computed(() =>
    tool.value
        ? !['bucket', 'gradient', 'eyedropper'].includes(tool.value)
        : false,
);
const soft = computed(() =>
    tool.value
        ? !['bucket', 'gradient', 'eyedropper', 'redeye'].includes(tool.value)
        : false,
);
const solid = computed(() =>
    tool.value
        ? [
              'brush',
              'eraser',
              'restore',
              'bucket',
              'gradient',
              'clone',
          ].includes(tool.value)
        : false,
);
const strong = computed(() =>
    tool.value
        ? ['dodge', 'burn', 'blur', 'sharpen', 'smudge'].includes(tool.value)
        : false,
);
const coloured = computed(() =>
    tool.value
        ? ['brush', 'bucket', 'gradient', 'eyedropper'].includes(tool.value)
        : false,
);
const pressed = computed(() => sized.value && tool.value !== 'redeye');
</script>

<template>
    <section
        v-if="tool"
        class="flex"
        :class="bar ? 'items-center gap-4' : 'flex-col gap-3'"
        data-test="paint-panel"
    >
        <div v-if="!bar" class="flex items-center justify-between gap-2">
            <h3 class="text-xs font-medium" data-test="paint-tool-name">
                {{ PAINT_LABELS[tool] }}
            </h3>
            <span
                class="text-muted-foreground max-w-44 truncate text-xs"
                data-test="paint-target"
            >
                On: {{ onWhat }}
            </span>
        </div>
        <p v-if="!bar" class="text-muted-foreground -mt-1 text-xs">
            {{ HINTS[tool] }}
        </p>

        <div v-if="coloured" class="flex items-center gap-2">
            <ColourChip
                :colour="settings.colour"
                label="Colour"
                side="left"
                @pick="set('colour', $event)"
            />
            <span
                class="text-muted-foreground text-xs"
                data-test="paint-colour"
                >{{ settings.colour }}</span
            >
            <template v-if="tool === 'gradient' || tool === 'eyedropper'">
                <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Swap the colours (X)"
                    title="Swap the colours (X)"
                    data-test="paint-swap"
                    @click="paint.swapColours()"
                >
                    <ArrowLeftRight class="size-3.5" />
                </Button>
                <ColourChip
                    :colour="settings.colour2"
                    label="Second colour"
                    side="left"
                    @pick="set('colour2', $event)"
                />
            </template>
        </div>

        <label v-if="sized" :class="field">
            <span class="text-muted-foreground"
                >Size{{ bar ? '' : ' ([ and ])' }}</span
            >
            <RangeField
                :class="slider"
                :model-value="settings.size"
                label="Size"
                :min="1"
                :max="1000"
                unit=" px"
                data-test="paint-size"
                @update:model-value="set('size', $event)"
            />
        </label>
        <label v-if="soft" :class="field">
            <span class="text-muted-foreground"
                >Hardness{{ bar ? '' : ' (Shift+[ and ])' }}</span
            >
            <RangeField
                :class="slider"
                :model-value="settings.hardness"
                label="Hardness"
                unit="%"
                data-test="paint-hardness"
                @update:model-value="set('hardness', $event)"
            />
        </label>
        <label v-if="solid" :class="field">
            <span class="text-muted-foreground">Opacity</span>
            <RangeField
                :class="slider"
                :model-value="settings.opacity"
                label="Opacity"
                :min="1"
                unit="%"
                data-test="paint-opacity"
                @update:model-value="set('opacity', $event)"
            />
        </label>
        <label v-if="strong" :class="field">
            <span class="text-muted-foreground">{{
                tool === 'dodge' || tool === 'burn' ? 'Exposure' : 'Strength'
            }}</span>
            <RangeField
                :class="slider"
                :model-value="settings.strength"
                label="Strength"
                :min="1"
                unit="%"
                data-test="paint-strength"
                @update:model-value="set('strength', $event)"
            />
        </label>

        <div
            v-if="tool === 'dodge' || tool === 'burn'"
            class="bg-muted grid shrink-0 grid-cols-3 gap-0.5 rounded-md p-0.5"
            role="radiogroup"
            aria-label="Tones"
        >
            <button
                v-for="range in ['shadows', 'midtones', 'highlights'] as const"
                :key="range"
                type="button"
                role="radio"
                class="rounded px-1 py-1 text-[11px] capitalize"
                :class="
                    settings.range === range
                        ? 'bg-background font-medium shadow-sm'
                        : 'text-muted-foreground hover:text-foreground'
                "
                :aria-checked="settings.range === range"
                :data-test="`paint-range-${range}`"
                @click="set('range', range)"
            >
                {{ range }}
            </button>
        </div>

        <template v-if="tool === 'bucket'">
            <label :class="field">
                <span class="text-muted-foreground">How alike</span>
                <RangeField
                    :class="slider"
                    :model-value="settings.tolerance"
                    label="Tolerance"
                    :min="0"
                    :max="255"
                    data-test="paint-tolerance"
                    @update:model-value="set('tolerance', $event)"
                />
            </label>
            <label class="flex shrink-0 items-center gap-1.5 text-xs">
                <input
                    :checked="settings.touching"
                    type="checkbox"
                    @change="
                        set(
                            'touching',
                            ($event.target as HTMLInputElement).checked,
                        )
                    "
                />
                Only what touches where you click
            </label>
        </template>

        <template v-if="tool === 'gradient'">
            <div
                class="bg-muted grid shrink-0 grid-cols-2 gap-0.5 rounded-md p-0.5"
                role="radiogroup"
                aria-label="Shape"
            >
                <button
                    v-for="kind in ['linear', 'radial'] as const"
                    :key="kind"
                    type="button"
                    role="radio"
                    class="rounded px-1 py-1 text-[11px]"
                    :class="
                        settings.gradient === kind
                            ? 'bg-background font-medium shadow-sm'
                            : 'text-muted-foreground hover:text-foreground'
                    "
                    :aria-checked="settings.gradient === kind"
                    :data-test="`paint-gradient-${kind}`"
                    @click="set('gradient', kind)"
                >
                    {{ kind === 'linear' ? 'Straight' : 'Round' }}
                </button>
            </div>
            <label class="flex shrink-0 items-center gap-1.5 text-xs">
                <input
                    :checked="settings.fade"
                    type="checkbox"
                    data-test="paint-fade"
                    @change="
                        set('fade', ($event.target as HTMLInputElement).checked)
                    "
                />
                Fade to see-through, not the second colour
            </label>
        </template>

        <div v-if="tool === 'clone'" class="flex items-center gap-2">
            <Button
                variant="outline"
                size="sm"
                class="text-xs"
                :class="pickingSource && 'ring-primary ring-2'"
                :aria-pressed="pickingSource"
                data-test="paint-clone-source"
                @click="pickingSource = !pickingSource"
            >
                <Crosshair class="size-3.5" /> Set where to copy from
            </Button>
            <span class="text-muted-foreground text-xs">
                {{ cloneFrom ? 'Set' : 'Not set yet' }}
            </span>
        </div>

        <div
            v-if="pressed"
            class="flex shrink-0 items-center gap-x-3 gap-y-1 text-xs"
            :class="!bar && 'flex-wrap'"
        >
            <span class="text-muted-foreground">Pen pressure:</span>
            <label class="flex items-center gap-1">
                <input
                    :checked="settings.pressureSize"
                    type="checkbox"
                    @change="
                        set(
                            'pressureSize',
                            ($event.target as HTMLInputElement).checked,
                        )
                    "
                />
                size
            </label>
            <label class="flex items-center gap-1">
                <input
                    :checked="settings.pressureOpacity"
                    type="checkbox"
                    @change="
                        set(
                            'pressureOpacity',
                            ($event.target as HTMLInputElement).checked,
                        )
                    "
                />
                {{ strong ? 'strength' : 'opacity' }}
            </label>
        </div>
        <span
            v-if="bar"
            class="text-muted-foreground shrink-0 text-xs"
            :title="HINTS[tool]"
            data-test="paint-target"
        >
            On: {{ onWhat }}
        </span>
    </section>
</template>
