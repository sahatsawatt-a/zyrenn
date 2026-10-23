<script setup lang="ts">
import { computed, ref } from 'vue';
import type { DocRegion } from '@/features/lab/api';
import { KINDS, colorOf } from '@/features/lab/documents/kinds';

// The page, with the regions a method found drawn over it -- each in its
// kind's colour, numbered in the order it reads them -- and a legend of the
// kinds it found. Boxes are in the picture's own pixels.
const props = defineProps<{
    src: string;
    regions: DocRegion[];
    // The size the boxes are measured in, when known; else the picture's own
    width?: number;
    height?: number;
    numbers?: boolean;
}>();

const natural = ref<{ w: number; h: number } | null>(null);
const size = computed(() =>
    props.width && props.height
        ? { w: props.width, h: props.height }
        : natural.value,
);
const found = computed(() =>
    KINDS.filter((k) => props.regions.some((r) => r.kind === k.kind)),
);
const loaded = (event: Event) => {
    const img = event.target as HTMLImageElement;
    natural.value = { w: img.naturalWidth, h: img.naturalHeight };
};
</script>

<template>
    <figure class="flex flex-col gap-2">
        <div class="bg-muted relative overflow-hidden rounded-md border">
            <img
                :src="src"
                alt="The page"
                class="block w-full"
                loading="lazy"
                @load="loaded"
            />
            <svg
                v-if="size"
                :viewBox="`0 0 ${size.w} ${size.h}`"
                class="absolute inset-0 h-full w-full"
                preserveAspectRatio="none"
                data-test="doc-regions"
            >
                <g v-for="(r, i) in regions" :key="i">
                    <rect
                        :x="r.box[0]"
                        :y="r.box[1]"
                        :width="Math.max(1, r.box[2] - r.box[0])"
                        :height="Math.max(1, r.box[3] - r.box[1])"
                        :stroke="colorOf(r.kind)"
                        :fill="colorOf(r.kind)"
                        fill-opacity="0.08"
                        :stroke-width="Math.max(2, size.w / 400)"
                    >
                        <title>
                            {{ r.label ?? r.kind
                            }}{{ r.text ? `: ${r.text.slice(0, 120)}` : '' }}
                        </title>
                    </rect>
                    <text
                        v-if="numbers && r.order !== undefined"
                        :x="r.box[0] + size.w / 200"
                        :y="r.box[1] + size.w / 40"
                        :font-size="size.w / 45"
                        :fill="colorOf(r.kind)"
                        font-weight="700"
                    >
                        {{ (r.order ?? i) + 1 }}
                    </text>
                </g>
            </svg>
        </div>
        <figcaption
            v-if="found.length"
            class="text-muted-foreground flex flex-wrap gap-x-3 gap-y-1 text-xs"
        >
            <span
                v-for="k in found"
                :key="k.kind"
                class="inline-flex items-center gap-1"
                ><span
                    class="inline-block size-2.5 rounded-sm"
                    :style="{ background: k.color }"
                />{{ k.label }}</span
            >
        </figcaption>
    </figure>
</template>
