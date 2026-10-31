<script setup lang="ts">
import { Moon, Sun } from '@lucide/vue';
import Tip from '@/components/common/Tip.vue';
import { Button } from '@/components/ui/button';

// The 3D's room lights put out, to see a bulb or an LED shine as it would in
// the dark (PartModel's `lightsOut`)
const out = defineModel<boolean>({ required: true });
</script>

<template>
    <Tip :text="out ? 'Lights on' : 'Lights off'">
        <Button
            variant="secondary"
            size="icon-sm"
            class="opacity-80 hover:opacity-100"
            :aria-label="out ? 'Lights on' : 'Lights off'"
            :aria-pressed="out"
            data-test="part-model-lights"
            @click="out = !out"
        >
            <Sun v-if="out" />
            <Moon v-else />
        </Button>
    </Tip>
</template>
