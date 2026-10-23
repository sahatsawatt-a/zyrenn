<script setup lang="ts">
import { shallowRef, watch } from 'vue';
import DesignPreview from '@/features/designs/components/DesignPreview.vue';
import type { Built } from '@/features/designs/engine/build';
import { buildDesign } from '@/features/designs/engine/build';
import { evaluateDesign } from '@/features/designs/lang/evaluate';
import { UNITS, parseDesign } from '@/features/designs/lang/parse';
import { MODEL_COPIES } from './models';

// A breadboard part in 3D, from its design's text (models.ts), on the stage
// a design is drawn on: turned and looked round to see what it is like in
// the hand. Built again when its text does -- a resistor given a new value.
const props = defineProps<{ source: string; still?: boolean }>();

const built = shallowRef<Built | null>(null);
const problem = shallowRef('');

watch(
    () => props.source,
    async (source) => {
        try {
            const read = parseDesign(source);

            built.value = await buildDesign(
                evaluateDesign(read, {}, MODEL_COPIES).parts,
                UNITS[read.settings.units],
            );
            problem.value = '';
        } catch (error) {
            problem.value = (error as Error).message || 'Couldn’t draw it.';
        }
    },
    { immediate: true },
);
</script>

<template>
    <DesignPreview :built="built" :holes="false" :still="still">
        <p
            v-if="problem"
            class="text-muted-foreground absolute inset-0 flex items-center justify-center p-4 text-center text-xs"
        >
            {{ problem }}
        </p>
    </DesignPreview>
</template>
