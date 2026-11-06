<script setup lang="ts">
import { X } from '@lucide/vue';
import Tip from '@/components/common/Tip.vue';
import { Button } from '@/components/ui/button';

// The bar that holds what can be done to everything chosen at once, at the
// foot of the page while anything is: how many, the actions (a page's own,
// in the slot), and a cross that lets go of them all. On a narrow screen the
// actions show as their icons.
defineProps<{ count: number }>();

defineEmits<{ clear: [] }>();
</script>

<template>
    <Transition
        enter-from-class="translate-y-2 opacity-0"
        leave-to-class="translate-y-2 opacity-0"
        enter-active-class="transition duration-150"
        leave-active-class="transition duration-100"
    >
        <div
            v-if="count"
            class="pointer-events-none sticky bottom-4 z-30 flex justify-center"
        >
            <div
                class="bg-popover text-popover-foreground pointer-events-auto flex max-w-full items-center gap-0.5 rounded-full border py-1 pr-1 pl-4 text-sm shadow-lg"
                role="toolbar"
                aria-label="What is chosen"
                data-test="selection-bar"
            >
                <span
                    class="mr-1 font-medium whitespace-nowrap tabular-nums sm:mr-2"
                    data-test="selection-count"
                    aria-live="polite"
                    >{{ count }} selected</span
                >
                <slot />
                <Tip text="Clear the selection (Esc)">
                    <Button
                        variant="ghost"
                        size="icon-sm"
                        class="rounded-full"
                        aria-label="Clear the selection"
                        data-test="selection-clear"
                        @click="$emit('clear')"
                    >
                        <X />
                    </Button>
                </Tip>
            </div>
        </div>
    </Transition>
</template>
