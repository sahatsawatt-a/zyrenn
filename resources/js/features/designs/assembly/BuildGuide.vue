<script setup lang="ts">
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import type { DesignPlan } from '../composables/useDesign';
import GuidePanel from './GuidePanel.vue';

// The build guide (#156), opened from the design's Export menu: the whole
// screen on a phone, a large window elsewhere. What is in it is made each
// time it opens, from the design as it is then.
defineProps<{ plan: DesignPlan }>();
const open = defineModel<boolean>('open', { default: false });
</script>

<template>
    <Dialog v-model:open="open">
        <DialogContent
            class="flex h-[100dvh] max-h-[100dvh] w-full max-w-full flex-col gap-3 rounded-none p-3 sm:h-[90vh] sm:max-w-5xl sm:rounded-lg sm:p-5"
        >
            <DialogHeader class="pr-8">
                <DialogTitle>Build guide</DialogTitle>
                <DialogDescription class="hidden sm:block">
                    Pull it apart with the slider, or play the build a step at a
                    time.
                </DialogDescription>
            </DialogHeader>
            <GuidePanel v-if="open" :plan="plan" />
        </DialogContent>
    </Dialog>
</template>
