import { describe, expect, it } from 'vitest';
import { dxfOpOf, readDxf } from './dxfIn';
import { toDxf } from './export';
import type { Job } from './export';
import { signedArea } from './outline';

const SHEET = {
    width: 300,
    height: 200,
    thickness: 3,
    material: 'plywood',
    kerf: 0,
};

const dxf = (entities: string[], units = 4) =>
    [
        '0',
        'SECTION',
        '2',
        'HEADER',
        '9',
        '$INSUNITS',
        '70',
        String(units),
        '0',
        'ENDSEC',
        '0',
        'SECTION',
        '2',
        'ENTITIES',
        ...entities,
        '0',
        'ENDSEC',
        '0',
        'EOF',
    ].join('\n');

const rounded = (contour: [number, number][]) =>
    contour.map(([x, y]) => [
        Math.round(x * 100) / 100,
        Math.round(y * 100) / 100,
    ]);

describe('a DXF brought in for the laser', () => {
    it('brings back a file this drawing sent out, where it was', () => {
        const job = {
            cut: {
                closed: [
                    [
                        [10, 10],
                        [40, 10],
                        [40, 30],
                        [10, 30],
                    ],
                ],
                open: [],
            },
            score: {
                closed: [],
                open: [
                    [
                        [10, 60],
                        [60, 60],
                    ],
                ],
            },
            engrave: { closed: [], open: [] },
        } as unknown as Job;
        const read = Object.fromEntries(
            readDxf(toDxf(job, SHEET), SHEET.height).map((one) => [
                one.op,
                one.outlines,
            ]),
        );

        expect(rounded(read.cut.closed[0])).toEqual([
            [10, 10],
            [40, 10],
            [40, 30],
            [10, 30],
        ]);
        expect(rounded(read.score.open[0])).toEqual([
            [10, 60],
            [60, 60],
        ]);
    });

    it('reads circles, arcs and curved polylines, in the file’s units', () => {
        const read = readDxf(
            dxf([
                '0',
                'CIRCLE',
                '8',
                '0',
                '62',
                '1',
                '10',
                '50',
                '20',
                '50',
                '40',
                '10',
                '0',
                'ARC',
                '8',
                'FOLDS',
                '10',
                '0',
                '20',
                '0',
                '40',
                '1',
                '50',
                '0',
                '51',
                '90',
                // A 2 × 1 inch slot: straight sides, its ends half circles (bulge 1)
                '0',
                'LWPOLYLINE',
                '8',
                'cuts',
                '90',
                '4',
                '70',
                '1',
                '10',
                '0.5',
                '20',
                '0',
                '10',
                '1.5',
                '20',
                '0',
                '42',
                '1',
                '10',
                '1.5',
                '20',
                '1',
                '10',
                '0.5',
                '20',
                '1',
                '42',
                '1',
            ]),
            200,
        );
        const by = Object.fromEntries(
            read.map((one) => [one.op, one.outlines]),
        );

        // A circle of 10 mm: area within a percent (signedArea is twice it)
        expect(Math.abs(signedArea(by.cut.closed[0])) / 2).toBeCloseTo(
            Math.PI * 100,
            -1,
        );
        // The arc scored: a quarter turn, from (1,0) to (0,1) in mm, turned over
        expect(rounded(by.score.open[0]).at(0)).toEqual([1, 200]);
        expect(rounded(by.score.open[0]).at(-1)).toEqual([0, 199]);

        // The slot in inches: 1 × 1 in straight plus two half circles of ½ in
        const inches = readDxf(
            dxf(
                [
                    '0',
                    'LWPOLYLINE',
                    '8',
                    'CUT',
                    '90',
                    '4',
                    '70',
                    '1',
                    '10',
                    '0.5',
                    '20',
                    '0',
                    '10',
                    '1.5',
                    '20',
                    '0',
                    '42',
                    '1',
                    '10',
                    '1.5',
                    '20',
                    '1',
                    '10',
                    '0.5',
                    '20',
                    '1',
                    '42',
                    '1',
                ],
                1,
            ),
            200,
        )[0];
        const area = Math.abs(signedArea(inches.outlines.closed[0])) / 2;
        expect(area / 25.4 ** 2).toBeCloseTo(1 + Math.PI * 0.25, 1);
    });

    it('takes what each is for from its layer, else its colour, and refuses what isn’t a DXF', () => {
        expect(dxfOpOf('CUT')).toBe('cut');
        expect(dxfOpOf('Score lines')).toBe('score');
        expect(dxfOpOf('ENGRAVE')).toBe('engrave');
        expect(dxfOpOf('0', 5)).toBe('score');
        expect(dxfOpOf('0', 3)).toBe('cut');
        expect(() => readDxf('<svg/>', 200)).toThrow('That isn’t a DXF file.');
    });
});
