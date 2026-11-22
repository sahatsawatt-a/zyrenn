import { describe, expect, it } from 'vitest';
import type { Storey } from './model';
import { withHeight } from './model';

const storeys: Storey[] = [
    { id: 'mezz', name: 'Mezzanine', elevation: 400, height: 400 },
    { id: 'ground', name: 'Ground floor', elevation: 0, height: 400 },
    { id: 'roof', name: 'Roof deck', elevation: 800, height: 250 },
];

describe('withHeight', () => {
    it('carries the storeys above with a storey made lower', () => {
        expect(withHeight(storeys, 'ground', 300)).toEqual([
            { id: 'mezz', name: 'Mezzanine', elevation: 300, height: 400 },
            { id: 'ground', name: 'Ground floor', elevation: 0, height: 300 },
            { id: 'roof', name: 'Roof deck', elevation: 700, height: 250 },
        ]);
    });

    it('leaves the storeys below where they are', () => {
        const taller = withHeight(storeys, 'mezz', 500);
        expect(
            taller.map((one) => [one.id, one.elevation, one.height]),
        ).toEqual([
            ['mezz', 400, 500],
            ['ground', 0, 400],
            ['roof', 900, 250],
        ]);
    });

    it('changes nothing for a storey it does not know', () => {
        expect(withHeight(storeys, 'attic', 300)).toBe(storeys);
    });
});
