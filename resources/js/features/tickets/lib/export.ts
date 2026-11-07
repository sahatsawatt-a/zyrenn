import { csvOf } from '@/lib/csv';
import { PRIORITIES, STATUSES, TYPES } from '@/features/tickets/tickets';
import type { Ticket } from '@/features/tickets/tickets';

/** What each column of a tickets file holds, in order. */
export const TICKET_COLUMNS = [
    'Number',
    'Title',
    'Kind',
    'Status',
    'Priority',
    'Part',
    'Has it',
    'Filed by',
    'Reason',
    'Opened',
    'Changed',
    'Closed',
    'Link',
];

const labelOf = <T extends string>(
    list: { value: T; label: string }[],
    value: T,
) => list.find((one) => one.value === value)?.label ?? value;

/** A moment as a spreadsheet reads it: YYYY-MM-DD HH:MM, in this browser's zone. */
const when = (at: string | null): string => {
    if (!at) {
        return '';
    }

    const date = new Date(at);

    if (Number.isNaN(date.getTime())) {
        return '';
    }

    const two = (n: number) => String(n).padStart(2, '0');

    return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}:${two(date.getMinutes())}`;
};

/**
 * The tickets shown, in the order shown, as CSV: one row each, with its
 * words as labels a person reads and a link straight back to it.
 */
export const ticketsCsv = (
    tickets: Ticket[],
    linkOf: (ticket: Ticket) => string,
): string =>
    csvOf(
        TICKET_COLUMNS,
        tickets.map((ticket) => [
            ticket.number,
            ticket.title,
            TYPES[ticket.type]?.label ?? ticket.type,
            labelOf(STATUSES, ticket.status),
            labelOf(PRIORITIES, ticket.priority),
            ticket.unit,
            ticket.assigned_to?.name ?? '',
            ticket.created_by?.name ?? '',
            ticket.reason ?? '',
            when(ticket.created_at),
            when(ticket.updated_at),
            when(ticket.closed_at),
            linkOf(ticket),
        ]),
    );
