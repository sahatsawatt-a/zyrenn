<script setup lang="ts">
import { useMediaQuery } from '@vueuse/core';
import { computed } from 'vue';
import {
    DropdownMenuCheckboxItem,
    DropdownMenuItem,
    DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import type { Across } from '../model/slides';
import { ACROSS_CHOICES } from '../model/slides';

// The ways a board's slides can be laid out, inside a menu -- a frame's
// right-click menu, or the one over the layers: in the order presented, as
// one row or so many to a row (one column, on a phone), and whether they are
// kept that way. Only where they are changes (model/slides, arranged).
const props = defineProps<{
    // How they are kept laid out; null when they are not
    kept: Across | null;
}>();
const emit = defineEmits<{
    arrange: [across: Across];
    keep: [across: Across | null];
}>();

const phone = useMediaQuery('(max-width: 640px)');

// On a phone, a column first, and rows of no more than two
const choices = computed(() =>
    phone.value
        ? ACROSS_CHOICES.filter(
              (choice) => choice.value === 1 || choice.value === 2,
          ).reverse()
        : ACROSS_CHOICES,
);

// Kept the way it was last laid out, or as the first choice
const keepAs = (): Across => props.kept ?? choices.value[0].value;
</script>

<template>
    <DropdownMenuItem
        v-for="choice in choices"
        :key="String(choice.value)"
        :data-test="`arrange-${choice.value}`"
        @select="
            emit('arrange', choice.value);
            kept !== null && emit('keep', choice.value);
        "
    >
        {{ choice.label }}
    </DropdownMenuItem>
    <DropdownMenuSeparator />
    <DropdownMenuCheckboxItem
        :model-value="kept !== null"
        data-test="arrange-keep"
        @update:model-value="emit('keep', $event ? keepAs() : null)"
        @select.prevent
    >
        Keep arranged
    </DropdownMenuCheckboxItem>
</template>
