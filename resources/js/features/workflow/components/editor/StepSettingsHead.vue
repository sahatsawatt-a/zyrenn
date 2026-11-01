<script setup lang="ts">
import { Braces, X } from '@lucide/vue';
import { ref } from 'vue';
import Tip from '@/components/common/Tip.vue';
import { Button } from '@/components/ui/button';
import { iconOf, toneOf } from '@/features/workflow/steps';
import type { NodeType, StepNode } from '@/features/workflow/types';

// The top of a step's settings: what kind of step it is and what that kind
// does, the test data to set it up from, and closing it.

defineProps<{
    step: StepNode;
    type?: NodeType;
    dataShown: boolean;
    compact?: boolean;
}>();

const emit = defineEmits<{ showData: []; close: [] }>();

// What its kind does can run to a paragraph
const wholeDescription = ref(false);
</script>

<template>
    <div class="flex items-start gap-3 border-b p-4">
        <span
            class="flex size-9 shrink-0 items-center justify-center rounded-lg"
            :class="toneOf(type).tile"
        >
            <component :is="iconOf(type)" class="size-4.5" />
        </span>
        <div class="min-w-0 flex-1">
            <p class="text-sm font-medium">
                {{ type?.label ?? step.type }}
            </p>
            <!-- In two lines; all of it when asked -->
            <p
                class="text-muted-foreground cursor-pointer text-xs leading-relaxed"
                :class="{ 'line-clamp-2': !wholeDescription }"
                :title="wholeDescription ? undefined : type?.description"
                data-step-description
                @click="wholeDescription = !wholeDescription"
            >
                {{ type?.description }}
            </p>
        </div>
        <Tip
            v-if="!dataShown"
            text="Test data: what a run gave, to set this up from"
        >
            <Button
                size="icon-sm"
                variant="ghost"
                aria-label="Show the test data"
                data-show-test-data
                @click="emit('showData')"
            >
                <Braces />
            </Button>
        </Tip>
        <!-- Over the canvas, its tabs close it -->
        <Tip v-if="!compact" text="Close">
            <Button
                size="icon-sm"
                variant="ghost"
                aria-label="Close"
                @click="emit('close')"
            >
                <X />
            </Button>
        </Tip>
    </div>
</template>
