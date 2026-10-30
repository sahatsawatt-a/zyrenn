<script setup lang="ts">
import { Maximize2 } from '@lucide/vue';
import { computed, ref } from 'vue';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { symbolOf, wordsOf } from '@/features/boards/circuit/symbols';
import type { Item } from '@/features/boards/model/items';
import { modelOf } from './models';
import PartModel from './PartModel.vue';
import PartRatings from './PartRatings.vue';

// The part picked on a breadboard, in 3D: what it looks like in the hand,
// turned with the pointer, and larger at a click.
const props = defineProps<{ item: Item }>();

const source = computed(() =>
    modelOf(props.item.symbol, wordsOf(props.item).value),
);
// What its design says it is, on its first line, up to the detail after a colon
const about = computed(
    () =>
        /^\/\/\s*([^:\n]+)/m.exec(source.value ?? '')?.[1] ??
        symbolOf(props.item.symbol)?.label ??
        '',
);
const larger = ref(false);
// A viewer of its own for each part (the key), framed on that part: a stage
// keeps its camera when what it shows changes
</script>

<template>
    <section v-if="source" class="space-y-2" data-test="part-model">
        <div class="flex items-center gap-2">
            <p class="flex-1 text-xs leading-snug">
                <span class="font-medium">{{ wordsOf(item).name }}</span>
                <span class="text-muted-foreground"> · {{ about }}</span>
            </p>
            <!-- Not on a phone, where the sheet is the larger already -->
            <Button
                variant="ghost"
                size="icon-sm"
                class="max-sm:hidden"
                aria-label="See it larger"
                data-test="part-model-larger"
                @click="larger = true"
            >
                <Maximize2 />
            </Button>
        </div>
        <div class="aspect-[4/3] overflow-hidden rounded-md border">
            <PartModel :key="item.id" :source="source" />
        </div>

        <Dialog v-model:open="larger">
            <DialogContent class="sm:max-w-3xl" data-test="part-model-dialog">
                <DialogHeader>
                    <DialogTitle>{{ wordsOf(item).name }}</DialogTitle>
                    <DialogDescription>{{ about }}</DialogDescription>
                </DialogHeader>
                <div class="aspect-[4/3] overflow-hidden rounded-md border">
                    <PartModel :key="item.id" :source="source" />
                </div>
                <PartRatings
                    :symbol="item.symbol"
                    :value="wordsOf(item).value"
                />
            </DialogContent>
        </Dialog>
    </section>
</template>
