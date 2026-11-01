<script setup lang="ts">
import { ref } from 'vue';
import InputError from '@/components/common/InputError.vue';
import { Button } from '@/components/ui/button';
import { REASONS, statusOf } from '@/features/tickets/tickets';
import type { Ticket, TicketStatus } from '@/features/tickets/tickets';

// What a ticket on hold waits on, or why it won't be done: asked in place
// while it is being put so, and said under its facts once it is. A new
// question each time one is asked (the parent keys it).

const props = defineProps<{
    ticket: Ticket;
    asking: TicketStatus | null;
    canChange: boolean;
    saving: boolean;
    error?: string;
}>();

const emit = defineEmits<{
    keep: [why: string];
    cancel: [];
    change: [];
}>();

// Asked again for the status it has: what it said before
const reason = ref(
    props.asking === props.ticket.status ? (props.ticket.reason ?? '') : '',
);
const reasonMissing = ref('');

const keepReason = () => {
    const why = reason.value.trim();

    if (!why) {
        reasonMissing.value =
            props.asking === 'on_hold'
                ? 'Say what it is waiting on.'
                : 'Say why it will not be done.';

        return;
    }

    emit('keep', why);
};
</script>

<template>
    <div
        v-if="asking"
        class="bg-muted/50 mt-3 grid gap-2 rounded-lg border p-3"
        data-test="ticket-reason-ask"
    >
        <label class="text-sm font-medium" for="ticket-reason">{{
            REASONS[asking]?.asks
        }}</label>
        <input
            id="ticket-reason"
            v-model="reason"
            maxlength="500"
            class="border-input bg-background h-9 rounded-md border px-3 text-sm"
            :placeholder="REASONS[asking]?.hint"
            data-test="ticket-reason"
            @input="reasonMissing = ''"
            @keydown.enter.prevent="keepReason"
            @keydown.esc.stop.prevent="emit('cancel')"
        />
        <InputError :message="reasonMissing || error" />
        <div class="flex justify-end gap-2">
            <Button variant="ghost" size="sm" @click="emit('cancel')"
                >Cancel</Button
            >
            <Button
                size="sm"
                :disabled="saving"
                data-test="ticket-reason-save"
                @click="keepReason"
            >
                Put {{ statusOf(asking).label.toLowerCase() }}
            </Button>
        </div>
    </div>
    <p
        v-else-if="ticket.reason"
        class="text-muted-foreground mt-2 pl-7.5 text-sm"
        data-test="ticket-reason-line"
    >
        {{ ticket.status === 'on_hold' ? 'Waiting on:' : 'Why not:' }}
        <span class="text-foreground">{{ ticket.reason }}</span>
        <button
            v-if="canChange"
            type="button"
            class="text-primary ml-1.5 text-xs hover:underline"
            @click="emit('change')"
        >
            Change
        </button>
    </p>
</template>
