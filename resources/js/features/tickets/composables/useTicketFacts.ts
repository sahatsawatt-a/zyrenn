import { computed, ref, watch } from 'vue';
import { PRIORITIES, REASONS, statusOf } from '@/features/tickets/tickets';
import type {
    Ticket,
    TicketDraft,
    TicketPerson,
    TicketStatus,
} from '@/features/tickets/tickets';
import type { SaveTicket } from './useTicketSave';

// The facts of a ticket that change in one click and keep themselves: its
// status (on hold or won't do is asked why), priority, who has it and the
// part it is about.

export type TicketFact = 'status' | 'priority' | 'owner' | 'part';

export const NOBODY = 'nobody';

export function useTicketFacts(
    props: { ticket: Ticket; people: TicketPerson[] },
    save: SaveTicket,
) {
    // The status a reason is asked for, and how many times one has been:
    // each ask starts its question afresh
    const asking = ref<TicketStatus | null>(null);
    const asks = ref(0);

    const setStatus = (value: TicketStatus) => {
        // Back to the status it has: nothing to keep, and no question left open
        if (value === props.ticket.status && !REASONS[value]) {
            asking.value = null;

            return;
        }

        if (REASONS[value]) {
            asking.value = value;
            asks.value++;

            return;
        }

        asking.value = null;
        save({ status: value }, `Now ${statusOf(value).label.toLowerCase()}`);
    };

    const keepReason = (why: string) => {
        const to = asking.value;

        if (to) {
            save(
                { status: to, reason: why },
                `Now ${statusOf(to).label.toLowerCase()}`,
                () => (asking.value = null),
            );
        }
    };

    const assignees = computed(() => [
        { value: NOBODY, label: 'Nobody yet' },
        ...props.people.map((person) => ({
            value: String(person.id),
            label: person.name,
        })),
    ]);

    const setPriority = (value: string) =>
        value !== props.ticket.priority &&
        save(
            { priority: value as TicketDraft['priority'] },
            `Priority: ${PRIORITIES.find((one) => one.value === value)?.label}`,
        );

    const setAssignee = (value: string) => {
        const to = value === NOBODY ? null : Number(value);

        if (to !== (props.ticket.assigned_to?.id ?? null)) {
            save(
                { assigned_to: to },
                to === null
                    ? 'Given to nobody'
                    : `Given to ${props.people.find((one) => one.id === to)?.name}`,
            );
        }
    };

    const setPart = (value: string) =>
        value.trim() !== props.ticket.unit &&
        save(
            { unit: value.trim() },
            value.trim() ? `Part: ${value.trim()}` : 'No part',
        );

    const set = (fact: TicketFact, value: string) => {
        if (fact === 'status') {
            setStatus(value as TicketStatus);
        } else if (fact === 'priority') {
            setPriority(value);
        } else if (fact === 'owner') {
            setAssignee(value);
        } else if (fact === 'part') {
            setPart(value);
        }
    };

    // Another ticket asks nothing yet
    watch(
        () => props.ticket.ref_id,
        () => (asking.value = null),
    );

    return { asking, asks, assignees, set, setStatus, keepReason };
}
