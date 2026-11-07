import { describe, expect, it } from 'vitest';
import { closestName, distance, startingWith } from './suggest';

describe('suggesting names', () => {
    it('counts the edits between two words, any case', () => {
        expect(distance('cost', 'cots')).toBe(2);
        expect(distance('Price', 'price')).toBe(0);
        expect(distance('', 'abc')).toBe(3);
    });

    it('finds the name a slip was meant to be, or none', () => {
        const names = ['cost', 'count', 'people', 'Price'];

        expect(closestName('cots', names)).toBe('cost');
        expect(closestName('peple', names)).toBe('people');
        expect(closestName('pri', names)).toBe('Price');
        expect(closestName('banana', names)).toBeNull();
    });

    it('offers the names going on from what is typed, starting ones first', () => {
        const names = ['Price', 'Unit price', 'People', 'Paid', 'pr'];

        expect(startingWith(names, 'pr')).toEqual(['Price', 'Unit price']);
        expect(startingWith(names, 'P', 2)).toEqual(['Price', 'People']);
        expect(startingWith(names, '')).toEqual([]);
    });
});
