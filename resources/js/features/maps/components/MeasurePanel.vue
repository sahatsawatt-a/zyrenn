<script setup lang="ts">
import { Ruler, Undo2, X } from '@lucide/vue';
import { useEventListener } from '@vueuse/core';
import { Button } from '@/components/ui/button';
import type { Measure } from '@/features/maps/composables/useMeasure';
import { said } from '@/features/maps/lib/measure';
import Tip from '@/components/common/Tip.vue';

// A ruler under the map's styles: folded to one button until used, then
// the length of the line clicked out, its last leg, and a way to take a
// point back, start again or stop.

const props = defineProps<{ measure: Measure }>();

// Esc stops measuring, as it closes other things
useEventListener('keydown', (event: KeyboardEvent) => {
    if (event.key === 'Escape' && props.measure.active.value) {
        props.measure.stop();
    }
});
</script>

<template>
    <div class="absolute top-14 right-14 z-10 flex flex-col items-end gap-2">
        <Tip v-if="!measure.active.value" text="Measure a distance">
            <Button
                variant="outline"
                size="icon-sm"
                class="bg-background/95 shadow-md backdrop-blur"
                aria-label="Measure a distance"
                data-test="map-measure"
                @click="measure.active.value = true"
            >
                <Ruler />
            </Button>
        </Tip>
        <div
            v-else
            class="bg-background/95 w-56 rounded-lg border p-3 text-sm shadow-md backdrop-blur"
            data-test="map-measure-panel"
        >
            <div class="flex items-center gap-2">
                <Ruler class="text-muted-foreground size-4" />
                <span
                    class="font-semibold tabular-nums"
                    data-test="map-measure-total"
                    >{{ said(measure.total.value) }}</span
                >
                <Button
                    variant="ghost"
                    size="icon-sm"
                    class="ml-auto"
                    aria-label="Stop measuring"
                    data-test="map-measure-stop"
                    @click="measure.stop()"
                >
                    <X />
                </Button>
            </div>
            <p class="text-muted-foreground mt-1 text-xs">
                <template v-if="!measure.points.value.length">
                    Click the map where it starts.
                </template>
                <template v-else-if="measure.points.value.length === 1">
                    Click where it goes next.
                </template>
                <template v-else>
                    {{ measure.points.value.length }} points · last leg
                    {{
                        said(measure.legs.value[measure.legs.value.length - 1])
                    }}
                </template>
            </p>
            <div v-if="measure.points.value.length" class="mt-2 flex gap-1">
                <Button
                    variant="outline"
                    size="sm"
                    class="h-7 px-2 text-xs"
                    data-test="map-measure-undo"
                    @click="measure.undo()"
                >
                    <Undo2 class="size-3.5" />
                    Take back
                </Button>
                <Button
                    variant="ghost"
                    size="sm"
                    class="h-7 px-2 text-xs"
                    data-test="map-measure-clear"
                    @click="measure.clear()"
                >
                    Start again
                </Button>
            </div>
        </div>
    </div>
</template>
