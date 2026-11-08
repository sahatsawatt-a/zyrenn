import { describe, expect, it } from 'vitest';
import { buildDesign } from '../engine/build';
import { evaluateDesign } from '../lang/evaluate';
import { parseDesign } from '../lang/parse';
import { extentOf, layFlat, standingFace, turnDown } from './flat';

const solidOf = async (source: string) =>
    (await buildDesign(evaluateDesign(parseDesign(source)).parts)).solid!;

describe('laid flat to print', () => {
    it('turns any way to straight down', () => {
        for (const from of [
            [1, 0, 0],
            [0, 1, 0],
            [0, 0, 1],
            [0, 0, -1],
            [0.6, 0, 0.8],
        ]) {
            const turn = turnDown(from as [number, number, number]);
            const down = turn.map((row) =>
                row.reduce((sum, value, k) => sum + value * from[k], 0),
            );

            expect(down[0]).toBeCloseTo(0);
            expect(down[1]).toBeCloseTo(0);
            expect(down[2]).toBeCloseTo(-1);
        }
    });

    it('stands a plate on its side down on its broad face', async () => {
        const flat = layFlat(
            await solidOf('link: box 4, 60, 20 turn 0, 0, 30'),
        );
        const [x, y, z] = extentOf(flat);

        expect(z).toBeCloseTo(4, 3);
        expect(Math.max(x, y)).toBeGreaterThan(55);
        expect(
            Math.min(...flat.positions.filter((_, i) => i % 3 === 2)),
        ).toBeCloseTo(0, 5);
    });

    it('stands a box with a hollow on its outside floor, not inside the hollow', async () => {
        const mesh = await solidOf(
            'cup: box 40, 40, 30\ninside: hole box 36, 36, 30 at 0, 0, 2',
        );
        const face = standingFace(mesh)!;

        // Its floor, outside: 40 × 40, facing down; not the hollow's floor, facing up
        expect(face.normal[2]).toBeCloseTo(-1);
        expect(face.area).toBeCloseTo(1600, 0);
    });
});
