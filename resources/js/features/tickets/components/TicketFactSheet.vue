<script setup lang="ts">
import { computed } from 'vue';
import {
    Sheet,
    SheetContent,
    SheetDescription,
    SheetHeader,
    SheetTitle,
} from '@/components/ui/sheet';
import { NOBODY } from '@/features/tickets/composables/useTicketFacts';
import type { TicketFact } from '@/features/tickets/composables/useTicketFacts';
import { PRIORITIES, STATUSES } from '@/features/tickets/tickets';
import type { Ticket } from '@/features/tickets/tickets';

// A phone's facts: the choices of the one tapped, from the foot of the
// screen, the one it has ticked.

const sheet = defineModel<TicketFact | null>('fact', { required: true });

const props = defineProps<{
    ticket: Ticket;
    units: string[];
    assignees: { value: string; label: string }[];
}>();

const emit = defineEmits<{ set: [fact: TicketFact, value: string] }>();

const SHEET_TITLES = {
    status: 'Status',
    priority: 'Priority',
    owner: 'Given to',
    part: 'Part',
} as const;

const choose = (value: string) => {
    const which = sheet.value;
    sheet.value = null;

    if (which) {
        emit('set', which, value);
    }
};

const sheetOptions = computed(() => {
    switch (sheet.value) {
        case 'status':
            return STATUSES.map((one) => ({
                value: one.value,
                label: one.label,
                on: one.value === props.ticket.status,
            }));
        case 'priority':
            return PRIORITIES.map((one) => ({
                value: one.value,
                label: one.label,
                on: one.value === props.ticket.priority,
            }));
        case 'owner':
            return props.assignees.map((one) => ({
                ...one,
                on:
                    one.value ===
                    String(props.ticket.assigned_to?.id ?? NOBODY),
            }));
        case 'part':
            return [
                { value: '', label: 'No part', on: !props.ticket.unit },
                ...props.units.map((one) => ({
                    value: one,
                    label: one,
                    on: one === props.ticket.unit,
                })),
            ];
        default:
            return [];
    }
});
</script>

<template>
    <Sheet :open="sheet !== null" @update:open="$event || (sheet = null)">
        <SheetContent
            side="bottom"
            class="rounded-t-2xl pb-6"
            data-test="ticket-sheet"
        >
            <SheetHeader class="pb-1">
                <SheetTitle>{{ sheet ? SHEET_TITLES[sheet] : '' }}</SheetTitle>
                <SheetDescription class="sr-only">Choose one</SheetDescription>
            </SheetHeader>
            <div class="grid gap-1 px-4">
                <button
                    v-for="one in sheetOptions"
                    :key="one.value"
                    type="button"
                    class="hover:bg-muted flex h-11 items-center justify-between rounded-md px-3 text-left text-sm"
                    :class="{ 'bg-muted font-medium': one.on }"
                    :data-pick="one.value"
                    @click="choose(one.value)"
                >
                    {{ one.label }}
                    <span v-if="one.on" class="text-primary">✓</span>
                </button>
            </div>
        </SheetContent>
    </Sheet>
</template>
