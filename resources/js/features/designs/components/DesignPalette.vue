<script setup lang="ts">
import { Cog, Package } from '@lucide/vue';
import Tip from '@/components/common/Tip.vue';
import type { BasicShape } from '../lang/parse';
import { SHAPE_PALETTE } from '../lib/shapes';

// The row of shapes to add to a design, built by hand, and another design
// to use whole, and a real part from the library (#150).
const emit = defineEmits<{
    add: [kind: BasicShape];
    component: [];
    parts: [];
}>();
</script>

<template>
    <div
        class="flex flex-wrap items-center gap-0.5 rounded-md border p-0.5"
        role="group"
        aria-label="Add a part"
        data-test="design-palette"
    >
        <span class="text-muted-foreground px-1.5 text-xs max-sm:hidden"
            >Add</span
        >
        <Tip
            v-for="shape in SHAPE_PALETTE"
            :key="shape.kind"
            :text="`Add a ${shape.label.toLowerCase()}`"
        >
            <button
                type="button"
                class="hover:bg-accent text-muted-foreground hover:text-foreground flex size-10 items-center justify-center rounded md:size-7"
                :aria-label="`Add a ${shape.label.toLowerCase()}`"
                :data-test="`palette-${shape.kind}`"
                @click="emit('add', shape.kind)"
            >
                <component :is="shape.icon" class="size-4" />
            </button>
        </Tip>
        <Tip text="Use another design whole">
            <button
                type="button"
                class="hover:bg-accent text-muted-foreground hover:text-foreground flex size-10 items-center justify-center rounded md:size-7"
                aria-label="Use another design whole"
                data-test="palette-component"
                @click="emit('component')"
            >
                <Package class="size-4" />
            </button>
        </Tip>
        <Tip text="A real part: servos, motors, nuts and bolts, bearings">
            <button
                type="button"
                class="hover:bg-accent text-muted-foreground hover:text-foreground flex h-10 items-center gap-1 rounded px-2 text-xs md:h-7"
                aria-label="Add a real part"
                data-test="palette-parts"
                @click="emit('parts')"
            >
                <Cog class="size-4" /> Parts
            </button>
        </Tip>
    </div>
</template>
