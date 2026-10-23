<script setup lang="ts">
import { ScanSearch } from '@lucide/vue';
import { computed, ref } from 'vue';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import type { LabPick, PicturesResult } from '@/features/lab/api';
import { lookAtPictures } from '@/features/lab/api';
import LabFile from '@/features/lab/components/LabFile.vue';

// DINO, plainly: where it looks in a picture, and how alike two pictures
// look to it
const first = ref<LabPick | null>(null);
const second = ref<LabPick | null>(null);
const busy = ref(false);
const problem = ref<string | null>(null);
const result = ref<PicturesResult | null>(null);
// The map over the picture, or the map alone
const mapOnly = ref(false);

const look = async () => {
    if (!first.value) {
        return;
    }

    busy.value = true;
    problem.value = null;

    try {
        result.value = await lookAtPictures(first.value, second.value);
    } catch (error) {
        problem.value = (error as Error).message;
        result.value = null;
    } finally {
        busy.value = false;
    }
};

const where = computed(() =>
    result.value?.pictures[0]?.device === 'cuda' ? 'the GPU' : 'the CPU',
);
</script>

<template>
    <div class="flex flex-col gap-5">
        <p class="text-muted-foreground text-sm">
            DINOv2 turns a picture into numbers that say how it looks. Give it
            one picture to see where it looks; give it two to see how alike they
            are to it.
        </p>

        <div class="grid gap-4 sm:grid-cols-2">
            <LabFile
                v-model="first"
                label="A picture"
                accept="image/*"
                :kinds="['image']"
            />
            <LabFile
                v-model="second"
                label="Another, to compare (optional)"
                accept="image/*"
                :kinds="['image']"
            />
        </div>

        <div class="flex items-center gap-3">
            <Button
                :disabled="!first || busy"
                data-test="lab-look"
                @click="look"
            >
                <Spinner v-if="busy" />
                <ScanSearch v-else />
                {{ second ? 'Compare them' : 'Look at it' }}
            </Button>
            <p v-if="problem" class="text-destructive text-sm">{{ problem }}</p>
        </div>

        <template v-if="result">
            <div
                v-if="result.alike !== null"
                class="bg-muted/50 rounded-xl border p-4"
                data-test="lab-alike"
            >
                <p class="text-lg font-semibold">{{ result.says }}</p>
                <p class="text-muted-foreground text-sm">
                    {{ result.alike.toFixed(2) }} alike, from 1 (the same
                    picture) down. Two photos of cats come to about 0.55, a cat
                    and a dog under 0.2.
                </p>
            </div>

            <div class="grid gap-4 sm:grid-cols-2">
                <figure
                    v-for="(picture, at) in result.pictures"
                    :key="at"
                    class="min-w-0"
                >
                    <img
                        :src="mapOnly ? picture.map : picture.over"
                        :alt="`Where it looks in ${picture.name}`"
                        class="w-full rounded-xl border"
                        data-test="lab-attention"
                    />
                    <figcaption
                        class="text-muted-foreground mt-1 truncate text-xs"
                    >
                        {{ picture.name }}
                    </figcaption>
                </figure>
            </div>

            <div
                class="text-muted-foreground flex flex-wrap items-center gap-x-4 gap-y-1 text-xs"
            >
                <span
                    >Brighter is where it looks most. A few bright patches on
                    plain background are where DINOv2 parks spare attention, a
                    known trait of it.</span
                >
                <button
                    type="button"
                    class="hover:text-foreground underline underline-offset-2"
                    @click="mapOnly = !mapOnly"
                >
                    {{
                        mapOnly
                            ? 'Show it over the picture'
                            : 'Show the map alone'
                    }}
                </button>
                <span
                    >Took {{ (result.ms / 1000).toFixed(1) }} s on
                    {{ where }}.</span
                >
            </div>
        </template>
    </div>
</template>
