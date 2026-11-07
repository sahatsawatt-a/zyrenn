import { describe, expect, it } from 'vitest';
import type { Ticket } from '@/features/tickets/tickets';
import { hasIt, inOrder } from './listing';

const ticket = (number: number, more: Partial<Ticket> = {}): Ticket =>
    ({
        number,
        priority: 'normal',
        assigned_to: null,
        updated_at: `2026-11-0${number}T10:00:00Z`,
        ...more,
    }) as Ticket;

describe('who has a ticket', () => {
    const mine = ticket(1, { assigned_to: { id: 7, name: 'Ada' } });
    const theirs = ticket(2, { assigned_to: { id: 9, name: 'Grace' } });
    const nobodys = ticket(3);

    it('picks out the looker’s, nobody’s, or one person’s', () => {
        const all = [mine, theirs, nobodys];
        const numbers = (who: Parameters<typeof hasIt>[1], me: number | null) =>
            all.filter((one) => hasIt(one, who, me)).map((one) => one.number);

        expect(numbers('anyone', 7)).toEqual([1, 2, 3]);
        expect(numbers('me', 7)).toEqual([1]);
        expect(numbers('me', null)).toEqual([]);
        expect(numbers('nobody', 7)).toEqual([3]);
        expect(numbers('person:9', 7)).toEqual([2]);
    });
});

describe('the order tickets come in', () => {
    const tickets = [
        ticket(1, { priority: 'low', updated_at: '2026-11-07T09:00:00Z' }),
        ticket(2, { priority: 'high', updated_at: '2026-11-01T09:00:00Z' }),
        ticket(3, { priority: 'normal', updated_at: '2026-11-03T09:00:00Z' }),
        ticket(4, { priority: 'high', updated_at: '2026-11-02T09:00:00Z' }),
    ];
    const order = (by: Parameters<typeof inOrder>[1]) =>
        inOrder(tickets, by).map((one) => one.number);

    it('is newest, oldest, by priority (newest first among equals), or last changed', () => {
        expect(order('newest')).toEqual([4, 3, 2, 1]);
        expect(order('oldest')).toEqual([1, 2, 3, 4]);
        expect(order('priority')).toEqual([4, 2, 3, 1]);
        expect(order('changed')).toEqual([1, 3, 4, 2]);
    });

    it('leaves the list it was given as it was', () => {
        inOrder(tickets, 'oldest');
        expect(tickets.map((one) => one.number)).toEqual([1, 2, 3, 4]);
    });
});
