<script setup lang="ts">
import { Search } from '@lucide/vue';
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { Input } from '@/components/ui/input';
import { BREADBOARD_PARTS, recordOf } from '@/features/circuits/catalogue';
import LightTint from '@/features/circuits/LightTint.vue';
import { MODELLED, modelOf } from '@/features/circuits/models';
import { shines, tints } from '@/features/circuits/motion';
import type { Tint } from '@/features/circuits/motion';
import PartModel from '@/features/circuits/PartModel.vue';
import PartRatings from '@/features/circuits/PartRatings.vue';
import RoomLights from '@/features/circuits/RoomLights.vue';
import SeeItWork from '@/features/circuits/SeeItWork.vue';
import { SYSTEM_DESIGNS, systemDesigns } from '@/features/designs/system';
import { readPartFence } from '@/features/notes/lib/part';

// What a part block shows (PartBlock): the part's 3D to turn and see
// working, what it is rated for -- or, empty, the parts to choose from.
// Loaded only with a part block on the page: it brings every part's record
// and the 3D with it.
const props = defineProps<{
    // The block's text: its ```part fence
    source: string;
    editable: boolean;
    // Let the PDF printer go on (see printReady): drawn, or nothing to draw
    release: () => void;
}>();
const emit = defineEmits<{ choose: [key: string] }>();

const host = ref<HTMLElement>();
let waiting = 0;
onMounted(() => {
    const began = performance.now();
    const look = () => {
        // Drawn, or nothing to draw, or given up on after a while
        if (
            !kept.value ||
            !part.value ||
            host.value?.querySelector('[data-state="ready"]') ||
            performance.now() - began > 10_000
        ) {
            props.release();

            return;
        }

        waiting = requestAnimationFrame(look);
    };
    look();
});
onBeforeUnmount(() => cancelAnimationFrame(waiting));

const kept = computed(() => readPartFence(props.source));

type Choice = { key: string; title: string };

// Every part there is a 3D of: breadboard parts, and the system's own
const choices = computed<Choice[]>(() => [
    ...MODELLED.map((id) => ({
        key: id,
        title: BREADBOARD_PARTS.find((each) => each.id === id)?.label ?? id,
    })),
    ...Object.entries(SYSTEM_DESIGNS).map(([key, design]) => ({
        key,
        title: design.title,
    })),
]);

const part = computed(() => {
    const key = kept.value?.part;

    if (!key) {
        return null;
    }

    const breadboard = BREADBOARD_PARTS.find((each) => each.id === key);
    const value = kept.value?.value || breadboard?.value || '';
    // The system's own parts are found by their folder's name too, without
    // "system:" -- as a lesson writes "part: display_5161as"
    const system = key.startsWith('system:') ? key : `system:${key}`;
    const source = MODELLED.includes(key)
        ? modelOf(key, value)
        : (systemDesigns()[system]?.source ?? SYSTEM_DESIGNS[system]?.source);

    if (!source) {
        return null;
    }

    const found = MODELLED.includes(key) ? key : system;

    return {
        key: found,
        value,
        title: choices.value.find((each) => each.key === found)?.title ?? key,
        source,
        motion: recordOf(found)?.motion,
    };
});

const playing = ref(false);
const lightsOut = ref(false);
const tint = ref<Tint>('warm');

// ---- choosing one (an empty block, from /part) ----

const find = ref('');
const found = computed(() => {
    const words = find.value.trim().toLowerCase();

    return choices.value
        .filter(
            (each) =>
                !words ||
                each.title.toLowerCase().includes(words) ||
                each.key.includes(words),
        )
        .slice(0, 8);
});

const choose = (choice: Choice) => emit('choose', choice.key);
</script>

<template>
    <div v-if="part" ref="host" class="flex flex-col gap-3 p-3 sm:flex-row">
        <div
            class="relative aspect-[4/3] w-full shrink-0 overflow-hidden rounded-md border sm:w-72"
            data-test="part-block-view"
        >
            <PartModel
                :key="`${part.key}-${part.value}`"
                :source="part.source"
                :motion="part.motion"
                :playing="playing"
                :lights-out="lightsOut"
                :tint="tint"
                still
            />
            <div
                v-if="part.motion?.length"
                class="absolute top-2 right-2 flex gap-1 print:hidden"
            >
                <LightTint v-if="tints(part.motion)" v-model="tint" />
                <RoomLights
                    v-if="shines(part.motion)"
                    v-model="lightsOut"
                    @update:model-value="(out) => out && (playing = true)"
                />
                <SeeItWork v-model="playing" />
            </div>
        </div>
        <div class="min-w-0 flex-1 space-y-2">
            <div>
                <p class="text-sm font-medium" data-test="part-block-title">
                    {{ part.title }}
                    <span
                        v-if="part.value"
                        class="text-muted-foreground font-normal"
                        >· {{ part.value }}</span
                    >
                </p>
            </div>
            <PartRatings :symbol="part.key" :value="part.value" />
        </div>
    </div>

    <div
        v-else-if="kept?.part"
        class="text-muted-foreground p-3 text-sm"
        data-test="part-block-missing"
    >
        There is no part called “{{ kept.part }}”.
    </div>

    <div
        v-else-if="editable"
        class="space-y-2 p-3"
        data-test="part-block-choose"
    >
        <p class="text-sm font-medium">A part, to see in 3D</p>
        <div class="relative">
            <Search
                class="text-muted-foreground absolute top-1/2 left-2.5 size-4 -translate-y-1/2"
            />
            <Input
                v-model="find"
                class="pl-8"
                placeholder="Find a part: LED, servo, potentiometer…"
                data-test="part-block-find"
            />
        </div>
        <ul class="divide-y rounded-md border text-sm">
            <li v-for="each in found" :key="each.key">
                <button
                    type="button"
                    class="hover:bg-accent w-full px-3 py-2 text-left"
                    :data-test="`part-block-pick-${each.key}`"
                    @click="choose(each)"
                >
                    {{ each.title }}
                </button>
            </li>
        </ul>
    </div>
</template>
