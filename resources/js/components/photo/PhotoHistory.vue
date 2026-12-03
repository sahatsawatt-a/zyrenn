<script setup lang="ts">
// What has been done to the photo since it was opened, oldest first: click
// a step to go back to it, or on again. What comes after the step it is at
// is faint, and goes once something else is done.

defineProps<{ steps: string[]; at: number }>();
const emit = defineEmits<{ go: [step: number] }>();
</script>

<template>
    <ol class="flex flex-col gap-0.5" data-test="photo-history">
        <li v-for="(step, n) in steps" :key="n">
            <button
                type="button"
                class="w-full truncate rounded-md px-2 py-1.5 text-left text-xs"
                :class="
                    n === at
                        ? 'bg-primary/15 text-foreground font-medium'
                        : n > at
                          ? 'text-muted-foreground/60 hover:bg-accent'
                          : 'text-muted-foreground hover:bg-accent hover:text-foreground'
                "
                :aria-current="n === at ? 'step' : undefined"
                @click="emit('go', n)"
            >
                {{ step }}
            </button>
        </li>
    </ol>
</template>
