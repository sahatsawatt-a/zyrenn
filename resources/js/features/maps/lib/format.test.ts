import { describe, expect, it } from 'vitest';
import { formatDistance } from './format';

describe('formatDistance', () => {
    it('says metres and kilometres', () => {
        expect(formatDistance(0.25, 'km')).toBe('250 m');
        expect(formatDistance(5, 'km')).toBe('5.0 km');
        expect(formatDistance(42, 'km')).toBe('42 km');
    });

    it('says feet and miles', () => {
        expect(formatDistance(0.1, 'mi')).toBe('330 ft');
        expect(formatDistance(1.609344, 'mi')).toBe('1.0 mi');
        expect(formatDistance(100, 'mi')).toBe('62 mi');
    });

    it('goes from feet to miles at a tenth of a mile', () => {
        expect(formatDistance(0.15, 'mi')).toBe('490 ft');
        expect(formatDistance(0.17, 'mi')).toBe('0.1 mi');
    });
});
