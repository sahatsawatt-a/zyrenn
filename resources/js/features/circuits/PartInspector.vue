<script setup lang="ts">
import { Maximize2 } from '@lucide/vue';
import { computed, ref } from 'vue';
import { Button } from '@/components/ui/button';
import { symbolOf, wordsOf } from '@/features/boards/circuit/symbols';
import type { Item } from '@/features/boards/model/items';
import { recordOf } from './catalogue';
import { modelOf } from './models';
import LightTint from './LightTint.vue';
import type { Live, Tint } from './motion';
import { shines, tints } from './motion';
import PartModel from './PartModel.vue';
import PartModelDialog from './PartModelDialog.vue';
import PartRatings from './PartRatings.vue';
import RoomLights from './RoomLights.vue';

// The part picked on a breadboard, in 3D: what it looks like in the hand,
// turned with the pointer, and larger at a click -- doing what it does on
// the circuit: its knob where it is turned to, lit as the bench says, and
// seen in the dark if it shines.
const props = defineProps<{ item: Item; live?: Live }>();

const motion = computed(() => recordOf(props.item.symbol ?? '')?.motion);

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
const lightsOut = ref(false);
const tint = ref<Tint>('warm');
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
        <div class="relative aspect-[4/3] overflow-hidden rounded-md border">
            <PartModel
                :key="item.id"
                :source="source"
                :motion="motion"
                :live="live"
                :lights-out="lightsOut"
                :tint="tint"
            />
            <div
                v-if="shines(motion)"
                class="absolute top-2 right-2 flex gap-1"
            >
                <LightTint v-if="tints(motion)" v-model="tint" />
                <RoomLights v-model="lightsOut" />
            </div>
        </div>

        <PartModelDialog
            v-model:open="larger"
            v-model:lights-out="lightsOut"
            v-model:tint="tint"
            :title="wordsOf(item).name"
            :about="about"
            :source="source"
            :motion="motion"
            :live="live"
        >
            <PartRatings :symbol="item.symbol" :value="wordsOf(item).value" />
        </PartModelDialog>
    </section>
</template>
