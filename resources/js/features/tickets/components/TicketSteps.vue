<script setup lang="ts">
import { Pencil } from '@lucide/vue';
import { computed, ref, watch } from 'vue';
import { Button } from '@/components/ui/button';
import type { SaveTicket } from '@/features/tickets/composables/useTicketSave';
import { draftOf, saysRepro } from '@/features/tickets/tickets';
import type {
    Ticket,
    TicketDraft,
    TicketSuite,
} from '@/features/tickets/tickets';
import TicketRepro from './TicketRepro.vue';

// How to make a bug happen again: its steps in order, what should happen
// and what happens instead, and the browser check that does it -- changed
// in place.

const props = defineProps<{
    ticket: Ticket;
    suites: TicketSuite[];
    canChange: boolean;
    saving: boolean;
    errors: Record<string, string>;
}>();

const emit = defineEmits<{ save: Parameters<SaveTicket> }>();

const editingRepro = ref(false);
const reproDraft = ref<TicketDraft['repro']>({
    steps: [],
    expected: '',
    happens: '',
});
const checkDraft = ref<TicketDraft['check']>(null);

const editRepro = () => {
    const draft = draftOf(props.ticket);
    reproDraft.value = draft.repro;
    checkDraft.value = draft.check;
    editingRepro.value = true;
};

const keepRepro = () =>
    emit(
        'save',
        { repro: reproDraft.value, check: checkDraft.value },
        'Saved',
        () => (editingRepro.value = false),
    );

const steps = computed(() =>
    (props.ticket.repro?.steps ?? []).filter((step) => step.trim()),
);

// A fresh page each time it opens on another ticket
watch(
    () => props.ticket.ref_id,
    () => (editingRepro.value = false),
);
</script>

<template>
    <section data-test="ticket-steps">
        <h3 class="ticket-h">
            How to make it happen again
            <button
                v-if="canChange && !editingRepro"
                type="button"
                class="ticket-act"
                data-test="ticket-repro-edit"
                @click="editRepro"
            >
                <Pencil class="size-3" /> Edit
            </button>
        </h3>
        <div v-if="editingRepro" class="grid gap-3">
            <TicketRepro
                v-model:repro="reproDraft"
                v-model:check="checkDraft"
                :ticket="ticket"
                :suites="suites"
                :can-change="canChange"
                :errors="errors"
                inline
            />
            <div class="flex justify-end gap-2">
                <Button variant="ghost" size="sm" @click="editingRepro = false"
                    >Cancel</Button
                >
                <Button
                    size="sm"
                    :disabled="saving"
                    data-test="ticket-repro-done"
                    @click="keepRepro"
                    >Done</Button
                >
            </div>
        </div>
        <template v-else-if="saysRepro(ticket.repro)">
            <ol
                v-if="steps.length"
                class="ticket-steps"
                data-test="ticket-step-list"
            >
                <li v-for="(step, at) in steps" :key="at">
                    {{ step }}
                </li>
            </ol>
            <div
                v-if="ticket.repro?.expected || ticket.repro?.happens"
                class="mt-3 grid gap-2 sm:grid-cols-2"
            >
                <div class="ticket-outcome is-want">
                    <small>Should happen</small>
                    {{ ticket.repro?.expected || '—' }}
                </div>
                <div class="ticket-outcome is-got">
                    <small>Happens instead</small>
                    {{ ticket.repro?.happens || '—' }}
                </div>
            </div>
        </template>
        <p v-else class="text-muted-foreground text-sm">Not said yet.</p>
    </section>
</template>

<style scoped>
.ticket-steps {
    display: grid;
    gap: 0.5rem;
    counter-reset: step;
}

.ticket-steps li {
    display: flex;
    gap: 0.625rem;
    font-size: 0.875rem;
    counter-increment: step;
}

.ticket-steps li::before {
    display: grid;
    width: 1.375rem;
    height: 1.375rem;
    flex-shrink: 0;
    place-items: center;
    border-radius: 999px;
    background: var(--muted);
    color: var(--muted-foreground);
    content: counter(step);
    font-size: 0.6875rem;
    font-weight: 600;
}

.ticket-outcome {
    padding: 0.625rem 0.75rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    font-size: 0.875rem;
}

.ticket-outcome small {
    display: block;
    margin-bottom: 0.125rem;
    font-size: 0.6875rem;
    font-weight: 600;
    letter-spacing: 0.03em;
    text-transform: uppercase;
}

.ticket-outcome.is-want small {
    color: rgb(5 150 105);
}

.ticket-outcome.is-got small {
    color: rgb(225 29 72);
}
</style>
