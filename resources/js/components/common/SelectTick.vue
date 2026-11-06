<script setup lang="ts">
import { Check } from '@lucide/vue';

// The tick on a card that chooses it, among several. Shown when the card is
// pointed at, always on a touch screen, and always while anything is chosen;
// the click it gets (with Shift or not) goes to whoever keeps the choice.
defineProps<{
    chosen: boolean;
    // Something is chosen already, so every tick shows
    choosing: boolean;
    // What it chooses, e.g. "Choose “cat.png”"
    label: string;
}>();

defineEmits<{ pick: [event: MouseEvent] }>();
</script>

<template>
    <button
        type="button"
        role="checkbox"
        :aria-checked="chosen"
        :aria-label="label"
        data-test="select-tick"
        class="focus-visible:ring-ring/50 flex size-6 items-center justify-center rounded-md border shadow-sm transition-opacity outline-none focus-visible:opacity-100 focus-visible:ring-[3px] pointer-coarse:opacity-100"
        :class="[
            chosen
                ? 'bg-primary border-primary text-primary-foreground opacity-100'
                : 'bg-background border-muted-foreground/40 hover:text-muted-foreground text-transparent',
            chosen || choosing
                ? 'opacity-100'
                : 'opacity-0 group-hover:opacity-100',
        ]"
        @click.stop.prevent="$emit('pick', $event)"
    >
        <Check class="size-4" :stroke-width="3" />
    </button>
</template>
