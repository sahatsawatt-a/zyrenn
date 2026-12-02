<script setup lang="ts">
import { nextTick, ref, watch } from 'vue';
import FoldSection from '@/components/common/FoldSection.vue';
import { compositeOf } from '@/lib/graphic/fabric';
import { drawEffect, EFFECT_GROUPS, EFFECTS } from '@/lib/graphic/effects';
import type { Effect } from '@/lib/graphic/effects';
import { applyFilters, newFilter } from '@/lib/graphic/filters';

// The effects shelf: overlays and looks, each shown small on the photo as it
// would come out, added with a click -- an overlay as a layer of its own,
// blended and faded as it says; a look as a filter on the photo.

const props = defineProps<{
    /** The photo as developed, to show each effect on. */
    base: HTMLCanvasElement | null;
}>();
const emit = defineEmits<{ add: [effect: Effect] }>();

const open = ref(false);
const shown = ref<Record<string, string>>({});

/** The photo small, about as wide as a thumbnail, its shape kept. */
const WIDE = 120;

const draw = async () => {
    const base = props.base;

    if (!base || !open.value) {
        return;
    }

    await nextTick();
    const width = WIDE;
    const height = Math.max(1, Math.round((base.height / base.width) * WIDE));
    const made: Record<string, string> = {};

    for (const effect of EFFECTS) {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext('2d', { willReadFrequently: true })!;
        context.drawImage(base, 0, 0, width, height);

        if (effect.filter) {
            const pixels = context.getImageData(0, 0, width, height);
            const done = applyFilters(
                pixels,
                [newFilter(effect.filter.kind, effect.filter)],
                width / base.width,
            );
            context.putImageData(
                new ImageData(
                    done.data as Uint8ClampedArray<ArrayBuffer>,
                    width,
                    height,
                ),
                0,
                0,
            );
        } else {
            context.globalAlpha = effect.opacity ?? 1;
            context.globalCompositeOperation = compositeOf(
                effect.blend ?? 'normal',
            ) as GlobalCompositeOperation;
            context.drawImage(drawEffect(effect, width, height, 7), 0, 0);
        }

        made[effect.id] = canvas.toDataURL('image/jpeg', 0.8);
    }

    shown.value = made;
};

watch(() => [props.base, open.value], draw);
</script>

<template>
    <FoldSection
        v-model:open="open"
        title="Effects"
        hint="light, texture, weather, colour, looks"
        data-test="effects"
    >
        <div class="mt-2 flex flex-col gap-3">
            <p class="text-muted-foreground text-xs">
                Each lies over the photo as a layer of its own, blended so it
                shows through: move it, fade it, or hide part of it like any
                layer. Looks change the photo itself, as a filter.
            </p>
            <div v-for="group in EFFECT_GROUPS" :key="group.id">
                <h4 class="text-muted-foreground mb-1 text-[11px] font-medium">
                    {{ group.label }}
                </h4>
                <div class="grid grid-cols-3 gap-1.5">
                    <button
                        v-for="effect in EFFECTS.filter(
                            (each) => each.group === group.id,
                        )"
                        :key="effect.id"
                        type="button"
                        class="hover:ring-primary flex flex-col gap-0.5 rounded-md text-left text-[11px] hover:ring-2"
                        :data-test="`effect-${effect.id}`"
                        @click="emit('add', effect)"
                    >
                        <img
                            v-if="shown[effect.id]"
                            :src="shown[effect.id]"
                            alt=""
                            class="aspect-[4/3] w-full rounded-md object-cover"
                        />
                        <span
                            v-else
                            class="bg-muted aspect-[4/3] w-full rounded-md"
                        />
                        <span class="truncate px-0.5">{{ effect.label }}</span>
                    </button>
                </div>
            </div>
        </div>
    </FoldSection>
</template>
