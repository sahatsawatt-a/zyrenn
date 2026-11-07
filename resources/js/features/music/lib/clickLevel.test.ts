import { describe, expect, it } from 'vitest';
import { CLICK_BASE_DB, CLICK_LEVELS, clickDb } from './clickLevel';

describe('click level', () => {
    it('steps 6 dB apart round how it always sounded', () => {
        expect(CLICK_LEVELS.map((level) => level.db)).toEqual([-12, -6, 0, 6]);
        expect(CLICK_BASE_DB).toBe(-14);
    });

    it('reads a kept value as one of the steps, or Normal', () => {
        expect(clickDb(-6)).toBe(-6);
        expect(clickDb('6')).toBe(6);
        expect(clickDb(3)).toBe(0);
        expect(clickDb('loud')).toBe(0);
        expect(clickDb(null)).toBe(0);
        expect(clickDb(undefined)).toBe(0);
    });
});
