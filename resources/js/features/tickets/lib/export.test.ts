import { describe, expect, it } from 'vitest';
import type { Ticket } from '@/features/tickets/tickets';
import { TICKET_COLUMNS, ticketsCsv } from './export';

const ticket = (over: Partial<Ticket>): Ticket =>
    ({
        ref_id: 'abc',
        number: 1,
        type: 'bug',
        status: 'open',
        reason: null,
        priority: 'normal',
        title: 'A title',
        unit: 'Notes',
        body: '',
        repro: null,
        check: null,
        pictures: [],
        created_by: { id: 1, name: 'Ada' },
        assigned_to: null,
        chat: null,
        created_at: '2026-11-07T08:05:00',
        updated_at: '2026-11-07T09:30:00',
        closed_at: null,
        ...over,
    }) as Ticket;

const link = (one: Ticket) =>
    `https://zyrenn.test/p/x/tickets?ticket=${one.number}`;

describe('tickets as CSV', () => {
    it('gives a header and a row each, in the order given, with labels a person reads', () => {
        const lines = ticketsCsv(
            [
                ticket({
                    number: 7,
                    priority: 'high',
                    assigned_to: { id: 2, name: 'Bo' },
                }),
                ticket({
                    number: 3,
                    type: 'feature',
                    status: 'on_hold',
                    reason: 'Waiting on the API, then the design',
                    closed_at: null,
                }),
            ],
            link,
        ).split('\r\n');

        expect(lines[0]).toBe(TICKET_COLUMNS.join(','));
        expect(lines).toHaveLength(3);
        expect(lines[1]).toBe(
            '7,A title,Bug,Open,High,Notes,Bo,Ada,,2026-11-07 08:05,2026-11-07 09:30,,https://zyrenn.test/p/x/tickets?ticket=7',
        );
        expect(lines[2]).toContain(
            ',Feature,On hold,Normal,Notes,,Ada,"Waiting on the API, then the design",',
        );
    });

    it('keeps a title that would open as a formula as words', () => {
        const [, row] = ticketsCsv(
            [ticket({ title: '=HYPERLINK("http://x","go")' })],
            link,
        ).split('\r\n');

        expect(
            row.startsWith('1,"\'=HYPERLINK(""http://x"",""go"")",Bug'),
        ).toBe(true);
    });

    it('gives only the header when nothing is shown', () => {
        expect(ticketsCsv([], link)).toBe(TICKET_COLUMNS.join(','));
    });
});
