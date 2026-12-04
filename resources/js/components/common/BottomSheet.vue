<script setup lang="ts">
import {
    DialogContent,
    DialogDescription,
    DialogTitle,
} from '@/components/ui/dialog';

// What a Dialog holds on a phone: up from the bottom, as wide as the page,
// where a thumb is. Opened, nothing in it takes the keyboard.

defineProps<{ title: string; description?: string }>();
</script>

<template>
    <DialogContent
        class="top-auto bottom-0 left-0 max-h-[88svh] max-w-none translate-x-0 translate-y-0 gap-3 overflow-y-auto rounded-t-2xl rounded-b-none border-x-0 border-b-0 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:max-w-none"
        @open-auto-focus.prevent
    >
        <DialogTitle class="text-muted-foreground pr-8 text-xs font-medium">{{
            title
        }}</DialogTitle>
        <DialogDescription class="sr-only">{{
            description ?? title
        }}</DialogDescription>
        <slot />
    </DialogContent>
</template>
