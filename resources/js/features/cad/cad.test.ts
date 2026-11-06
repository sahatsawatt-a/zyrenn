import { describe, expect, it } from 'vitest';
import { makeItem } from '@/features/boards/model/items';
import type { Item } from '@/features/boards/model/items';
import { buildDesign } from '@/features/designs/engine/build';
import { evaluateDesign } from '@/features/designs/lang/evaluate';
import { parseDesign } from '@/features/designs/lang/parse';
import { BOARDS } from '@/features/designs/lib/enclosure';
import { assembled, boxPanels, boxRound, laidOut, piecesOf } from './box';
import { materialOf } from './materials';
import { stitches } from './stitch';
import { asPath, combine } from './combine';
import { laserOf } from './context';
import {
    insideFirst,
    jobMeasures,
    jobOf,
    lineNotes,
    toDxf,
    toSvg,
} from './export';
import { outlinesOf, signedArea } from './outline';
import { designOf } from './to3d';

const COLOURS = { fill: 'transparent', stroke: '#ff0000' };
const SHEET = {
    width: 300,
    height: 200,
    thickness: 3,
    material: 'plywood',
    kerf: 0,
};

/** An item in mm on a board drawn at 10 units to the mm. */
const shape = (
    kind: string,
    x: number,
    y: number,
    w: number,
    h: number,
    also: Partial<Item> = {},
) =>
    Object.assign(makeItem(kind as Item['kind'], x * 10, y * 10, COLOURS), {
        width: w * 10,
        height: h * 10,
        ...also,
    });

const sheet = () =>
    Object.assign(makeItem('frame', 0, 0, COLOURS), {
        width: 3000,
        height: 2000,
        locked: true,
    });

const area = (contours: [number, number][][]) =>
    Math.abs(contours.reduce((sum, contour) => sum + signedArea(contour), 0)) /
    2;

describe('outlines', () => {
    it('a box is its four corners, turned about its top left', () => {
        const [square] = outlinesOf(
            shape('rect', 10, 10, 20, 10, { rotation: 90 }),
        ).closed;

        expect(square.map(([x, y]) => [Math.round(x), Math.round(y)])).toEqual([
            [100, 100],
            [100, 300],
            [0, 300],
            [0, 100],
        ]);
    });

    it('a circle is round enough, a pen line stays open', () => {
        const circle = outlinesOf(shape('ellipse', 0, 0, 20, 20)).closed[0];
        const pen = outlinesOf(
            Object.assign(makeItem('path', 0, 0, COLOURS), {
                d: 'M0 0 L10 0 L10 10',
                width: 10,
                height: 10,
            }),
        );

        expect(area([circle])).toBeCloseTo(Math.PI * 100 * 100, -3);
        expect(pen.closed).toEqual([]);
        expect(pen.open[0]).toHaveLength(3);
    });
});

describe('joining and cutting', () => {
    it('cut makes a plate with a hole in it, as one path', async () => {
        const plate = shape('rect', 0, 0, 40, 30);
        const hole = shape('ellipse', 15, 10, 10, 10);
        const cut = await combine([plate, hole], 'cut');
        const path = asPath(cut);

        expect(cut).toHaveLength(2);
        expect(area(cut)).toBeCloseTo(400 * 300 - Math.PI * 50 * 50, -3);
        expect(path).toMatchObject({ x: 0, y: 0, width: 400, height: 300 });
        expect(path.d.startsWith('M')).toBe(true);
    });

    it('join and overlap', async () => {
        const a = shape('rect', 0, 0, 20, 20);
        const b = shape('rect', 10, 0, 20, 20);

        expect(area(await combine([a, b], 'join'))).toBeCloseTo(300 * 200);
        expect(area(await combine([a, b], 'overlap'))).toBeCloseTo(100 * 200);
    });
});

describe('out to the laser', () => {
    describe('the order a laser follows', () => {
        const square = (x: number, size: number): [number, number][] => [
            [x, x],
            [x + size, x],
            [x + size, x + size],
            [x, x + size],
        ];

        it('cuts from the inside out, however deep they nest', () => {
            const plate = square(0, 100);
            const hole = square(10, 50);
            const island = square(20, 10);
            const apart = square(200, 20);

            expect(insideFirst([plate, apart, hole, island])).toEqual([
                island,
                hole,
                plate,
                apart,
            ]);
        });

        it('keeps the order drawn among those at one depth', () => {
            const one = square(0, 10);
            const two = square(50, 10);

            expect(insideFirst([one, two])).toEqual([one, two]);
            expect(insideFirst([two, one])).toEqual([two, one]);
        });

        it('writes the file so: marks first, then holes, then outlines', async () => {
            const job = await jobOf(
                [
                    sheet(),
                    shape('rect', 10, 10, 100, 100),
                    shape('rect', 40, 40, 20, 20),
                    shape('rect', 150, 10, 20, 10, {
                        fill: '#000000',
                        stroke: 'transparent',
                    }),
                    shape('ellipse', 200, 10, 10, 10, { stroke: '#0000ff' }),
                ],
                SHEET,
            );
            const svg = toSvg(job, SHEET, 'Plate');

            expect(svg.indexOf('id="engrave"')).toBeLessThan(
                svg.indexOf('id="score"'),
            );
            expect(svg.indexOf('id="score"')).toBeLessThan(
                svg.indexOf('id="cut"'),
            );

            const dxf = toDxf(job, SHEET);
            // Layer names are written in capitals, one per shape, in file order
            const entities = dxf.slice(dxf.indexOf('ENTITIES'));
            const layers = [...entities.matchAll(/\n8\n(\w+)/g)].map((found) =>
                found[1].toLowerCase(),
            );

            expect(layers).toContain('engrave');
            expect(layers).toContain('cut');
            expect(layers.lastIndexOf('engrave')).toBeLessThan(
                layers.indexOf('cut'),
            );

            // The hole, around 40 to 60, comes before the plate around it
            const cut = job.cut.closed.map((one) =>
                Math.min(...one.map(([x]) => x)),
            );

            expect(cut[0]).toBeCloseTo(40, 0);
            expect(cut[1]).toBeCloseTo(10, 0);
        });
    });

    it('says how far the laser goes and how long that takes', () => {
        const job = {
            cut: {
                closed: [
                    [
                        [0, 0],
                        [10, 0],
                        [10, 10],
                        [0, 10],
                    ],
                ],
                open: [],
            },
            score: {
                closed: [],
                open: [
                    [
                        [0, 0],
                        [3, 4],
                    ],
                ],
            },
            engrave: { closed: [], open: [] },
        } as Parameters<typeof jobMeasures>[0];

        expect(jobMeasures(job, { speed: 9, passes: 2 })).toEqual({
            cut: 40,
            score: 5,
            engrave: 0,
            seconds: 10,
        });
        expect(jobMeasures(job, { speed: 0, passes: 1 }).seconds).toBe(0);

        // Scoring at its own speed and passes; cutting as the job says
        expect(
            jobMeasures(job, {
                speed: 9,
                passes: 2,
                lines: { score: { speed: 50, passes: 1 } },
            }).seconds,
        ).toBeCloseTo((40 * 2) / 9 + 5 / 50, 6);
    });

    it('notes each kind of line’s own settings in the files, and nothing when none', async () => {
        const job = await jobOf([], SHEET);
        const lines = {
            cut: { speed: 8, passes: 2, power: 90 },
            score: { power: 15 },
        };

        expect(lineNotes(lines)).toEqual([
            'Cut: 8 mm/s, 2 passes, 90% power',
            'Score: 15% power',
        ]);
        expect(toSvg(job, SHEET, 'Plate', lines)).toContain(
            'Cut: 8 mm/s, 2 passes, 90% power. Score: 15% power.</desc>',
        );
        const dxf = toDxf(job, SHEET, lines).split('\n');
        expect(dxf.slice(0, 4)).toEqual([
            '999',
            'Cut: 8 mm/s, 2 passes, 90% power',
            '999',
            'Score: 15% power',
        ]);
        expect(toDxf(job, SHEET).startsWith('0\nSECTION')).toBe(true);
    });

    it('measures from the sheet, in mm, each line as what the laser does', async () => {
        const items = [
            sheet(),
            shape('rect', 10, 10, 40, 30),
            shape('ellipse', 60, 10, 10, 10, { stroke: '#0000ff' }),
            shape('rect', 80, 10, 20, 10, {
                fill: '#000000',
                stroke: 'transparent',
            }),
        ];
        const job = await jobOf(items, SHEET);

        expect(items.slice(1).map(laserOf)).toEqual([
            'cut',
            'score',
            'engrave',
        ]);
        expect(
            job.cut.closed[0].map(([x]) => x).sort((a, b) => a - b)[0],
        ).toBeCloseTo(10);
        expect(job.score.closed).toHaveLength(1);

        const svg = toSvg(job, SHEET, 'Plate');
        expect(svg).toContain(
            'width="300mm" height="200mm" viewBox="0 0 300 200"',
        );
        expect(svg).toContain('stroke="#ff0000" stroke-width="0.01"');
        expect(svg).toContain('fill="#000000"');

        const dxf = toDxf(job, SHEET);
        expect(dxf).toContain('\nCUT\n');
        expect(dxf.trim().endsWith('EOF')).toBe(true);
    });

    it('grows cuts by half the kerf: a plate bigger, its hole smaller', async () => {
        const items = [
            sheet(),
            shape('rect', 10, 10, 40, 30),
            shape('ellipse', 25, 20, 10, 10),
        ];
        const exact = await jobOf(items, SHEET);
        const kerfed = await jobOf(items, { ...SHEET, kerf: 0.2 });
        const width = (contours: [number, number][][]) =>
            Math.max(...contours.flat().map(([x]) => x)) -
            Math.min(...contours.flat().map(([x]) => x));

        expect(width(kerfed.cut.closed)).toBeCloseTo(
            width(exact.cut.closed) + 0.2,
            3,
        );
        // Read even-odd, the circle is a hole in the plate: the plate grows
        // by 0.1 all round and the hole shrinks by as much
        const plate = 40 * 30 - Math.PI * 5 * 5;
        expect(area(kerfed.cut.closed)).toBeCloseTo(
            plate + 0.1 * (2 * 40 + 2 * 30) + 0.1 * 2 * Math.PI * 5,
            0,
        );
    });
});

describe('the box maker', () => {
    it('shares an edge out into an odd number of fingers', () => {
        expect(piecesOf(100, 9)).toBe(11);
        expect(piecesOf(100, 10)).toBe(11);
        expect(piecesOf(10, 10)).toBe(3);
    });

    it('makes six panels a sheet thick at their joins, laid out on the sheet', async () => {
        const choice = {
            width: 100,
            depth: 60,
            height: 40,
            thickness: 3,
            finger: 10,
            open: false,
        };
        const panels = await boxPanels(choice);
        const laid = laidOut(panels, 300);

        expect(panels.map((one) => one.name)).toEqual([
            'bottom',
            'front',
            'back',
            'left',
            'right',
            'lid',
        ]);
        // Every panel loses notches a sheet deep at its joins
        for (const one of panels) {
            const notched = one.width * one.height - area(one.contours);

            expect(notched, one.name).toBeGreaterThan(0);
            expect(notched, one.name).toBeLessThan(
                2 * (one.width + one.height) * 3,
            );
        }

        // Front and side meet along the height in the same number of pieces
        expect(piecesOf(40, 10)).toBe(5);
        expect(
            Math.max(
                ...laid.flatMap((one) => one.contours.flat().map(([x]) => x)),
            ),
        ).toBeLessThanOrEqual(300);
        expect(
            (await boxPanels({ ...choice, open: true })).map((one) => one.name),
        ).not.toContain('lid');
    });
});

describe('made 3D', () => {
    it('a plate with a hole becomes a prism with a hole cut through, as thick as the sheet', async () => {
        const cut = await combine(
            [shape('rect', 0, 0, 40, 30), shape('rect', 15, 10, 10, 10)],
            'cut',
        );
        const source = designOf(cut, 3, 'Plate');
        const read = parseDesign(source);
        const built = await buildDesign(evaluateDesign(read).parts);

        expect(read.problems).toEqual([]);
        expect(read.parts.map((part) => [part.name, part.hole])).toEqual([
            ['outline1', false],
            ['hole1', true],
        ]);
        expect(built.volume).toBeCloseTo((40 * 30 - 10 * 10) * 3, 0);
        expect(built.box?.min[0]).toBeCloseTo(-20);
    });
});

describe('a box round a board, built in 3D', () => {
    const uno = BOARDS.find((board) => board.key === 'arduino-uno')!;

    it('is sized round the board, its screw and port holes in the panels they go through', async () => {
        const choice = boxRound(uno, 3, 10);
        const panels = await boxPanels(choice);
        const holesIn = (name: string) =>
            panels.find((one) => one.name === name)!.contours.length - 1;

        expect(choice.width).toBeCloseTo(68.6 + 2 + 6);
        expect(holesIn('bottom')).toBe(4);
        // The Uno's USB and power jack are on its left edge
        expect(holesIn('left')).toBe(2);
        expect(holesIn('front')).toBe(0);
    });

    it('built, its panels fit together without overlapping, the board inside', async () => {
        const choice = boxRound(uno, 3, 10);
        const panels = await boxPanels(choice);
        const source = assembled(choice, panels, materialOf('acrylic'), uno);
        const read = parseDesign(source);
        const built = await buildDesign(evaluateDesign(read).parts);
        const panelVolume = panels.reduce(
            (sum, one) => sum + area(one.contours) * 3,
            0,
        );
        const boardParts = read.parts.filter(
            (part) => !panels.some((one) => part.name.startsWith(one.name)),
        );

        expect(read.problems).toEqual([]);
        expect(built.problems).toEqual([]);
        expect(built.box?.max[0]).toBeCloseTo(choice.width / 2, 1);
        // Its lid lifted 20 mm off, to see in
        expect(built.box?.max[2]).toBeCloseTo(choice.height + 20, 1);
        const closed = await buildDesign(
            evaluateDesign(read, { lift: 0 }).parts,
        );
        expect(closed.box?.max[2]).toBeCloseTo(choice.height, 1);
        expect(boardParts.map((part) => part.name)).toContain('pcb');
        // The panels' own volume, the board's on top: nothing counted twice
        expect(built.volume).toBeGreaterThan(panelVolume);
        expect(built.pieces.map((piece) => piece.color)).toEqual(
            expect.arrayContaining([null, '#1f7a3a']),
        );
    });

    it('a port on the board meets its hole in the wall', async () => {
        const choice = boxRound(uno, 3, 10);
        const panels = await boxPanels(choice);
        const read = parseDesign(
            assembled(choice, panels, materialOf('plywood'), uno),
        );
        const parts = evaluateDesign(read).parts;
        const usb = parts.find((part) => part.name === 'usb_port')!;
        const walls = await buildDesign(
            parts.filter((part) => /^(left|left_hole\d)$/.test(part.name)),
        );
        const port = await buildDesign([
            { ...usb, at: [-(choice.width / 2) + 1.5, usb.at[1], usb.at[2]] },
        ]);

        // Pushed out to the wall, the port's body passes through it: nothing of
        // the wall is where the port is
        const both = await buildDesign([
            ...parts.filter((part) => /^(left|left_hole\d)$/.test(part.name)),
            {
                ...usb,
                hole: true,
                at: [-(choice.width / 2) + 1.5, usb.at[1], usb.at[2]],
            },
        ]);
        expect(port.volume).toBeGreaterThan(0);
        expect(both.volume).toBeCloseTo(walls.volume, 0);
    });
});

describe('materials', () => {
    it('leather is stitched, wood and acrylic jointed; an unknown one is plywood', () => {
        expect(materialOf('Leather').joints).toBe(false);
        expect(materialOf('acrylic').joints).toBe(true);
        expect(materialOf('bamboo').key).toBe('plywood');
    });
});

describe('stitch holes', () => {
    it('a ring of holes 3 mm in from the edge, about 4 mm apart', async () => {
        const square = outlinesOf(shape('rect', 0, 0, 40, 40)).closed;
        const holes = await stitches(square, {
            inset: 30,
            spacing: 40,
            hole: 12,
        });
        const middles = holes.map((ring) => [
            ring.reduce((sum, [x]) => sum + x, 0) / ring.length,
            ring.reduce((sum, [, y]) => sum + y, 0) / ring.length,
        ]);

        // The inset square is 34 mm round each side: 136 mm, about 34 holes
        expect(holes.length).toBe(34);
        expect(
            middles.every(([x, y]) => Math.min(x, y, 400 - x, 400 - y) >= 29.9),
        ).toBe(true);
    });
});
