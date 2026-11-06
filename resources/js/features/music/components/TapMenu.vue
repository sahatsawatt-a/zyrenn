<script setup lang="ts">
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { TAP_CHANGES } from '../lib/tap';
import type { TapDoes } from '../lib/tap';

// What a tap on a note or a step does.
const model = defineModel<TapDoes>({ required: true });
</script>

<template>
    <Select v-model="model">
        <SelectTrigger class="h-8 w-48" data-test="music-tap-does">
            <SelectValue />
        </SelectTrigger>
        <SelectContent>
            <SelectItem
                v-for="one in TAP_CHANGES"
                :key="one.value"
                :value="one.value"
            >
                {{ one.label }}
            </SelectItem>
        </SelectContent>
    </Select>
</template>
