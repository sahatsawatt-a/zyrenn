import { describe, expect, it } from 'vitest';
import { SAMPLES } from '@/features/robots/samples';
import { buildDesign } from '../engine/build';
import { evaluateDesign } from '../lang/evaluate';
import { parseDesign } from '../lang/parse';
import { billOf, billRows } from './bill';

const worked = (source: string) => evaluateDesign(parseDesign(source)).parts;

describe('a bill of materials', () => {
    it('lists what the real-parts car is built from: bought by size, counted through repeats and mirrors', () => {
        const car = SAMPLES.find((each) => each.key === 'real_car')!.source;
        const bill = billOf(worked(car));
        const bought = Object.fromEntries(
            bill.buy.map((each) => [
                `${each.title}${each.size ? `, ${each.size}` : ''}`,
                each.count,
            ]),
        );

        expect(bought).toMatchObject({
            'Hex standoff, M3 × 10': 4,
            'Female hex standoff, d 3, length 22.75': 2,
            'AA cell': 4,
        });
        expect(
            Object.entries(bought).find(([name]) =>
                /TT gear motor/i.test(name),
            )?.[1],
        ).toBe(2);
        expect(
            Object.entries(bought).find(([name]) => /wheel/i.test(name))?.[1],
        ).toBe(2);
        expect(
            Object.entries(bought).find(([name]) => /Uno/i.test(name))?.[1],
        ).toBe(1);
        expect(bill.make.map((each) => [each.name, each.count])).toEqual([
            ['chassis', 1],
            ['ir_posts', 2],
            ['ir_boards', 2],
        ]);
    });

    it('opens a design used whole, as many times as it is placed, and measures what is made', async () => {
        const components = {
            abcdefghij: {
                title: 'Leg',
                source: 'shin: box 10, 10, 50\nscrew: component system:socket_screw with d = 3, length = 10 repeat 2 every 20 along z',
                revision: 1,
            },
        };
        const parts = worked(
            'plate: box 40, 20, 4\nlegs: component abcdefghij repeat 2 every 30 along x mirror y',
        );
        const built = await buildDesign(parts, 1, components);
        const bill = billOf(parts, components, built);

        expect(bill.buy).toEqual([
            expect.objectContaining({
                ref: 'system:socket_screw',
                size: 'M3 × 10',
                count: 8,
            }),
        ]);
        expect(bill.make).toEqual([
            {
                name: 'plate',
                count: 1,
                size: [40, 20, 4],
                cm3: expect.closeTo(3.2, 3),
            },
            expect.objectContaining({ name: 'shin (in Leg)', count: 4 }),
        ]);
        expect(billRows(bill)[0]).toEqual({
            part: expect.stringMatching(/socket/i),
            size: 'M3 × 10',
            kind: 'Buy',
            count: 8,
        });
    });
});
