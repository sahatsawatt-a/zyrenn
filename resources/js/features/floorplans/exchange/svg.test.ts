import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SAMPLE_ITEMS, SAMPLE_SETTINGS, SAMPLE_TITLE } from './fixtures';
import { planSheet } from './svg';

const sheet = (options: Partial<Parameters<typeof planSheet>[3]> = {}) =>
    planSheet(SAMPLE_ITEMS, SAMPLE_SETTINGS, 'ground', {
        title: SAMPLE_TITLE,
        date: '2026-11-14',
        ...options,
    });

describe('a plan sheet to print', () => {
    it('is the paper’s size in millimetres, at the largest standard scale that fits', async () => {
        const svg = await sheet();

        // Where a sheet can be looked at by eye: SVG_OUT=/path/plan.svg
        if (process.env.SVG_OUT) {
            writeFileSync(process.env.SVG_OUT, svg);
        }

        expect(svg).toContain(
            'width="297mm" height="210mm" viewBox="0 0 297 210"',
        );
        // An 8 × 6 m house on A4 goes at 1:50
        expect(svg).toContain('>1:50<');
        expect(svg).toContain(
            'For planning only — not checked for structure, regulations or cost.',
        );
        expect(svg).toContain('>Living room<');
        expect(svg).toContain('>2026-11-14<');
        // The front door's swing, the stair's way up, the north arrow turned with the house
        expect(svg).toMatch(/<g id="A-DOOR"[^>]*>.*<path d="M[^"]* A/);
        expect(svg).toContain('>UP<');
        expect(svg).toContain('rotate(15)');
        // The overall width outside the house: 8.2 m of wall faces, in millimetres
        expect(svg).toContain('>8200<');
    });

    it('is drawn at the scale asked, on the paper asked', async () => {
        const svg = await sheet({
            paper: 'A3',
            orientation: 'portrait',
            scale: 100,
        });

        expect(svg).toContain('width="297mm" height="420mm"');
        expect(svg).toContain('>1:100<');
    });

    it('draws a storey at true size: a metre on the board is 20 mm at 1:50', async () => {
        const svg = await sheet({ scale: 50 });
        // The walls' fill runs from the outer face at -10 cm to 810 cm: 164 mm
        const d = /<g id="A-WALL"[^>]*><path d="([^"]+)"/.exec(svg)![1];
        const xs = [...d.matchAll(/(-?[\d.]+),(-?[\d.]+)/g)].map((m) =>
            Number(m[1]),
        );

        expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(164, 1);
    });
});
