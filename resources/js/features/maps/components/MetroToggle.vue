<script setup lang="ts">
import { LoaderCircle, TramFront } from '@lucide/vue';
import { computed } from 'vue';
import Tip from '@/components/common/Tip.vue';

// The metro switched on or off, beside the background maps: busy while the
// server gets a city's network, and saying why when there is none.

const shown = defineModel<boolean>({ required: true });
const props = defineProps<{
    state: 'idle' | 'fetching' | 'ready' | 'none' | 'failed';
    message: string;
}>();

const tip = computed(() => {
    if (!shown.value) {
        return 'Show the metro: lines, stations and exits';
    }

    if (props.state === 'fetching') {
        return 'Getting this city’s metro from OpenStreetMap…';
    }

    if (props.state === 'none' || props.state === 'failed') {
        return props.message || 'No metro here';
    }

    return 'Hide the metro';
});
</script>

<template>
    <Tip :text="tip">
        <button
            type="button"
            class="flex items-center gap-1 rounded-md px-2.5 py-1 transition-colors"
            :class="
                shown ? 'bg-primary text-primary-foreground' : 'hover:bg-accent'
            "
            :aria-pressed="shown"
            data-test="metro-toggle"
            :data-state="state"
            @click="shown = !shown"
        >
            <LoaderCircle
                v-if="shown && state === 'fetching'"
                class="size-3.5 animate-spin"
            />
            <TramFront v-else class="size-3.5" />
            Metro
        </button>
    </Tip>
</template>
