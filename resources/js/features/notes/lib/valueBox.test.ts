import { describe, expect, it } from 'vitest';
import {
    fromTable,
    fromTrip,
    noteChips,
    noteSlips,
    suggestNote,
} from './valueBox';
import type { ValueNames } from './valueBox';

const names: ValueNames = {
    tables: [
        {
            title: 'Budget',
            columns: [
                { name: 'thb', label: 'THB', type: 'numeric' },
                { name: 'item', label: 'Item', type: 'varchar' },
            ],
        },
        { title: 'Books', columns: [] },
    ],
    trips: [{ title: 'Shanghai', days: 5 }],
    functions: { sum: 'sum(values…)' },
};

describe('a note’s value, as it is typed', () => {
    it('offers titles inside table("…") and trip("…")', () => {
        const typed = 'sum(table("B';
        const { from, items } = suggestNote(typed, typed.length, names)!;

        expect(from).toBe(11);
        expect(items.map((one) => one.insert)).toEqual(['Budget")', 'Books")']);
        expect(suggestNote('trip("', 6, names)!.items[0].insert).toBe(
            'Shanghai")',
        );
    });

    it('offers a table’s columns, and a trip’s parts, after them', () => {
        const typed = 'sum(table("Budget").t';

        expect(
            suggestNote(typed, typed.length, names)!.items.map(
                (one) => one.insert,
            ),
        ).toEqual(['thb', 'item']);
        const trip = 'trip("Shanghai").to';
        expect(suggestNote(trip, trip.length, names)!.items[0].insert).toBe(
            'total_cost',
        );
        expect(suggestNote('1 + 2', 5, names)).toBeNull();
    });

    it('catches a title, a column or a part that isn’t there, with what was meant', () => {
        const slips = noteSlips(
            'sum(table("Budgte").thb) + sum(table("Budget").thbb) + trip("Shanghai").totl_cost + trip("Nowhere").days',
            names,
        );

        expect(slips.map((one) => [one.word, one.insert])).toEqual([
            ['Budgte', 'Budget'],
            ['thbb', 'thb'],
            ['totl_cost', 'total_cost'],
            ['Nowhere', null],
        ]);
        expect(slips[0].from).toBe(11);
        expect(
            noteSlips(
                'sum(table("Budget").THB) + trip("Shanghai").day(2).cost',
                names,
            ),
        ).toEqual([]);
    });

    it('builds a value a step at a time', () => {
        expect(fromTable('Budget', 'thb', 'sum')).toBe(
            'sum(table("Budget").thb)',
        );
        expect(fromTable('Say "hi"', 'n', 'count')).toBe(
            `count(table("Say 'hi'").n)`,
        );
        expect(fromTrip('Shanghai', 'total_cost')).toBe(
            'trip("Shanghai").total_cost',
        );
        expect(fromTrip('Shanghai', 'day.cost', 2)).toBe(
            'trip("Shanghai").day(2).cost',
        );
        expect(noteChips(names).map((one) => one.label)).toEqual([
            'Budget',
            'Books',
            'Shanghai',
        ]);
    });
});
