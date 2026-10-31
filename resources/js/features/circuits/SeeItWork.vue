<script setup lang="ts">
import { Pause, Play } from '@lucide/vue';
import Tip from '@/components/common/Tip.vue';
import { Button } from '@/components/ui/button';

// A part's 3D shown working, on a loop, or still: its knob turned, its bulb
// lit, its button pressed (PartModel's `playing`)
const playing = defineModel<boolean>({ required: true });
</script>

<template>
    <Tip :text="playing ? 'Stop' : 'See it work'">
        <Button
            variant="secondary"
            size="icon-sm"
            class="opacity-80 hover:opacity-100"
            :aria-label="playing ? 'Stop' : 'See it work'"
            :aria-pressed="playing"
            data-test="part-model-play"
            @click="playing = !playing"
        >
            <Pause v-if="playing" />
            <Play v-else />
        </Button>
    </Tip>
</template>
