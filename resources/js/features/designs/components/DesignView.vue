<script setup lang="ts">
import { onMounted, ref, shallowRef } from 'vue';
import type { Built } from '../engine/build';
import { buildDesign } from '../engine/build';
import { evaluateDesign } from '../lang/evaluate';
import { UNITS, parseDesign } from '../lang/parse';
import { designSource } from '../lib/designs';
import DesignPreview from './DesignPreview.vue';

// One of the space's designs shown somewhere else -- in a note -- built as
// it is now, still until clicked. Says when it is drawn, so a printer can
// wait for it.
const props = defineProps<{ refId: string; still?: boolean }>();
const emit = defineEmits<{ ready: []; failed: [message: string] }>();

const built = shallowRef<Built | null>(null);
const color = ref<string | null>(null);
const problem = ref('');

onMounted(async () => {
    try {
        const { source, components } = await designSource(props.refId);
        const read = parseDesign(source);
        color.value = read.settings.color;
        built.value = await buildDesign(
            evaluateDesign(read).parts,
            UNITS[read.settings.units],
            components,
        );
        // Said once it is on the screen
        requestAnimationFrame(() => requestAnimationFrame(() => emit('ready')));
    } catch (error) {
        problem.value =
            (error as Error).message || 'Couldn’t show this design.';
        emit('failed', problem.value);
    }
});
</script>

<template>
    <DesignPreview :built="built" :color="color" :holes="false" :still="still">
        <p
            v-if="problem"
            class="text-muted-foreground absolute inset-0 flex items-center justify-center p-4 text-center text-[13px]"
            data-test="design-view-problem"
        >
            {{ problem }}
        </p>
    </DesignPreview>
</template>
