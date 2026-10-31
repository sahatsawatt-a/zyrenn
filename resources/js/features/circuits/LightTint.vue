<script setup lang="ts">
import Tip from '@/components/common/Tip.vue';
import { Button } from '@/components/ui/button';
import type { Tint } from './motion';

// A bulb's light seen warm, as a filament shines, or white, as a daylight
// bulb does (PartModel's `tint`): a dot of the colour it is now
const tint = defineModel<Tint>({ required: true });
</script>

<template>
    <Tip :text="tint === 'warm' ? 'Warm light' : 'White light'">
        <Button
            variant="secondary"
            size="icon-sm"
            class="opacity-80 hover:opacity-100"
            :aria-label="
                tint === 'warm'
                    ? 'Warm light, make it white'
                    : 'White light, make it warm'
            "
            data-test="part-model-tint"
            :data-tint="tint"
            @click="tint = tint === 'warm' ? 'white' : 'warm'"
        >
            <span
                class="size-3.5 rounded-full border border-black/20"
                :class="tint === 'warm' ? 'bg-amber-300' : 'bg-sky-50'"
            />
        </Button>
    </Tip>
</template>
