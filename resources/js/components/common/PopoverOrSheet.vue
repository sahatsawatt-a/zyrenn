<script setup lang="ts">
import { Dialog, DialogTrigger } from '@/components/ui/dialog';
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from '@/components/ui/popover';
import BottomSheet from './BottomSheet.vue';

// A small form opened by a button: beside it, or on a phone (`sheet`) up from
// the bottom. The button is the slot, the form is #content.

defineProps<{
    sheet?: boolean;
    title: string;
    align?: 'start' | 'center' | 'end';
}>();
const open = defineModel<boolean>('open', { required: true });
</script>

<template>
    <Dialog v-if="sheet" v-model:open="open">
        <DialogTrigger as-child><slot /></DialogTrigger>
        <BottomSheet :title="title"><slot name="content" /></BottomSheet>
    </Dialog>
    <Popover v-else v-model:open="open">
        <PopoverTrigger as-child><slot /></PopoverTrigger>
        <PopoverContent :align="align ?? 'start'" class="w-72">
            <slot name="content" />
        </PopoverContent>
    </Popover>
</template>
