import { describe, expect, it } from 'vitest';
import fixtures from '../../../../../tests/fixtures/openscad.json';
import { evaluateDesign } from '../lang/evaluate';
import { parseDesign } from '../lang/parse';
import { buildDesign } from './build';

// OpenSCAD read into a design (App\Support\Design\OpenScad) is built here as
// a design is, and must come out where OpenSCAD puts it: the same box, the
// same volume (round parts are drawn with many sides, so within a percent).
describe('OpenSCAD read into a design', () => {
    it.each(fixtures.cases)('$name', async ({ design, box, volume }) => {
        const evaluated = evaluateDesign(parseDesign(design));
        const built = await buildDesign(evaluated.parts);

        expect(evaluated.problems).toEqual([]);
        expect(built.problems).toEqual([]);
        expect(built.volume).toBeGreaterThan(volume * 0.99);
        expect(built.volume).toBeLessThan(volume * 1.01);

        for (let i = 0; i < 3; i++) {
            expect(built.box?.min[i]).toBeCloseTo(box[0][i], 1);
            expect(built.box?.max[i]).toBeCloseTo(box[1][i], 1);
        }
    });
});
