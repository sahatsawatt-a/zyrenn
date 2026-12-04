import { describe, expect, it } from 'vitest';
import { restAfter, restsAt } from './sheet';

const heights = { peek: 120, half: 400, full: 700 };

describe('restsAt', () => {
    it('comes to rest at the nearest height', () => {
        expect(restsAt(130, 0, heights)).toBe('peek');
        expect(restsAt(300, 0.1, heights)).toBe('half');
        expect(restsAt(690, -0.1, heights)).toBe('full');
    });

    it('goes on the way it was thrown', () => {
        expect(restsAt(150, 1, heights)).toBe('half');
        expect(restsAt(410, 1, heights)).toBe('full');
        expect(restsAt(690, -1, heights)).toBe('half');
        expect(restsAt(390, -1, heights)).toBe('peek');
        // Past the ends, it stays there
        expect(restsAt(710, 1, heights)).toBe('full');
        expect(restsAt(110, -1, heights)).toBe('peek');
    });
});

it('goes round them when pressed', () => {
    expect((['peek', 'half', 'full'] as const).map(restAfter)).toEqual([
        'half',
        'full',
        'peek',
    ]);
});
