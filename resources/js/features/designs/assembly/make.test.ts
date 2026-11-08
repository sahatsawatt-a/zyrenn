import { describe, expect, it } from 'vitest';
import { SAMPLES } from '@/features/robots/samples';
import { evaluateDesign } from '../lang/evaluate';
import { parseDesign } from '../lang/parse';
import { drawingOf, layOut } from './laser';
import { isMade, madeName, partsToMake } from './make';

const worked = (source: string) => evaluateDesign(parseDesign(source)).parts;

describe('parts to make', () => {
    it('leaves out what is bought, ghosts and holes', () => {
        const parts = worked(
            'plate: box 60, 40, 3\ncut: hole cylinder 3, 3\nscrew: component system:socket_screw with d = 3, length = 8\nboard: box 30, 20, 2 ghost\nmine: component abcdefghij',
        );

        expect(parts.filter(isMade).map((p) => p.name)).toEqual([
            'plate',
            'mine',
        ]);
    });

    it('gives the SCARA arm’s links, each once, laid flat', async () => {
        const arm = SAMPLES.find((each) => each.key === 'real_arm')!.source;
        const made = await partsToMake(worked(arm));
        const byName = Object.fromEntries(made.map((m) => [m.name, m]));

        expect(made.map((m) => m.name)).toEqual([
            'plate',
            'link1',
            'link2',
            'pen',
            'pen_tip',
        ]);
        // link1: 114 × 26 × 4, flat on its broad face
        expect(byName.link1.size[2]).toBeCloseTo(4, 2);
        expect(Math.max(...byName.link1.size)).toBeCloseTo(114, 1);
        // The pen, a long cylinder, lies on... its end: a round has no long flat face
        expect(byName.pen.size[2]).toBeCloseTo(37, 1);
        // Thin and the same through: plates to cut, rounded corners and all
        expect(byName.link1.plate?.thickness).toBe(4);
        expect(byName.plate.plate?.thickness).toBe(5);
        expect(byName.pen.plate).toBeNull();
        expect(byName.pen_tip.plate).toBeNull();
    }, 30000);

    it('counts copies once, and cuts the holes the design cuts', async () => {
        const made = await partsToMake(
            worked(
                [
                    'deck: box 120, 80, 3 round 4',
                    'mounts: hole cylinder 3.2, 5 at 50, 30, -1 mirror x, y',
                    'slot: hole box 30, 6, 5 at 0, 0, -1',
                    'foot: cylinder 10, 8 at 30, 0, -8 repeat 3 every 20 along y',
                ].join('\n'),
            ),
        );

        expect(made.map((m) => madeName(m))).toEqual(['deck', 'foot × 3']);
        const [deck, foot] = made;
        expect(deck.plate?.thickness).toBe(3);
        // Its outline and five holes: four mounts and the slot
        expect(deck.plate?.outline).toHaveLength(6);
        expect(foot.plate).toBeNull();
    }, 30000);

    it('makes overlapping lines of one colour one part', async () => {
        const made = await partsToMake(
            worked(
                'body: box 40, 20, 10\nboss: cylinder 8, 6 at 0, 0, 8\nlid: box 40, 20, 2 at 0, 0, 40 color #ff0000',
            ),
        );

        expect(made.map((m) => m.name)).toEqual(['body + boss', 'lid']);
    }, 30000);

    it('lays plates out on a sheet as cut lines, holes and all', async () => {
        const made = await partsToMake(
            worked(
                'deck: box 170, 96, 3 round 6\nholes: hole cylinder 3, 5 at 60, 30, -1 mirror x, y',
            ),
        );
        const plates = made.map((m) => ({
            name: m.name,
            count: 2,
            outline: m.plate!.outline,
        }));
        const sheet = layOut(plates);

        expect(sheet.laid).toHaveLength(2);
        expect(sheet.width).toBeGreaterThanOrEqual(170 + 16);
        // Laid on the sheet, inside its edges
        for (const part of sheet.laid) {
            for (const [x, y] of part.outline.flat()) {
                expect(x).toBeGreaterThan(0);
                expect(x).toBeLessThan(sheet.width);
                expect(y).toBeGreaterThan(0);
                expect(y).toBeLessThan(sheet.height);
            }
        }

        const drawing = drawingOf('Car, plates', plates, 3, 'acrylic');
        expect(drawing.items).toHaveLength(2);
        expect(drawing.items[0]).toMatchObject({
            kind: 'path',
            stroke: '#ff0000',
        });
        // The outline and its four holes, each closed
        expect(drawing.items[0].d.match(/Z/g)).toHaveLength(5);
        expect(drawing).toMatchObject({ thickness: 3, material: 'acrylic' });
    }, 30000);
});
