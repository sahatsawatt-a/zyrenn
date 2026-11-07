import type { Ticket } from '@/features/tickets/tickets';

/**
 * Who has the tickets shown: anyone, the person looking, nobody yet, or one
 * person by id -- and the order they come in within each status.
 */
export type Who = 'anyone' | 'me' | 'nobody' | `person:${number}`;

export type TicketOrder = 'newest' | 'oldest' | 'priority' | 'changed';

export const ORDERS: { value: TicketOrder; label: string }[] = [
    { value: 'newest', label: 'Newest first' },
    { value: 'oldest', label: 'Oldest first' },
    { value: 'priority', label: 'Highest priority first' },
    { value: 'changed', label: 'Changed most recently' },
];

const RANK = { high: 0, normal: 1, low: 2 } as const;

/** Whether a ticket is had by whoever `who` names, `me` being the person looking. */
export function hasIt(ticket: Ticket, who: Who, me: number | null): boolean {
    const id = ticket.assigned_to?.id ?? null;

    switch (who) {
        case 'anyone':
            return true;
        case 'me':
            return me !== null && id === me;
        case 'nobody':
            return id === null;
        default:
            return id === Number(who.slice('person:'.length));
    }
}

/** The tickets in that order; ties go newest first, as the list always was. */
export function inOrder(tickets: Ticket[], order: TicketOrder): Ticket[] {
    const newest = (a: Ticket, b: Ticket) => b.number - a.number;
    const by: Record<TicketOrder, (a: Ticket, b: Ticket) => number> = {
        newest,
        oldest: (a, b) => a.number - b.number,
        priority: (a, b) =>
            (RANK[a.priority] ?? 1) - (RANK[b.priority] ?? 1) || newest(a, b),
        changed: (a, b) =>
            b.updated_at.localeCompare(a.updated_at) || newest(a, b),
    };

    return [...tickets].sort(by[order] ?? newest);
}
