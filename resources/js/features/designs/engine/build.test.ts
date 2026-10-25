import { describe, expect, it } from 'vitest';
import { evaluateDesign } from '../lang/evaluate';
import { parseDesign } from '../lang/parse';
import { buildDesign } from './build';
import type { Components } from './build';

const build = (source: string) =>
    buildDesign(evaluateDesign(parseDesign(source)).parts);

describe('buildDesign', () => {
    it('a box sits on the floor, centred', async () => {
        const built = await build('a: box 40, 30, 20');

        expect(built.box).toEqual({ min: [-20, -15, 0], max: [20, 15, 20] });
        expect(built.volume).toBeCloseTo(24000, 3);
        expect(built.problems).toEqual([]);
    });

    it('a hole cuts what is above it, and only that', async () => {
        const built = await build(
            'case: box 40, 30, 20\ninside: hole box 36, 26, 20 at 0, 0, 2\npost: cylinder 4, 6 at 0, 0, 2',
        );

        expect(built.volume).toBeCloseTo(
            24000 - 36 * 26 * 18 + Math.PI * 4 * 6,
            -1,
        );
        expect(built.holes).toEqual(['inside']);
        expect(Object.keys(built.parts)).toEqual(['case', 'inside', 'post']);
    });

    it('copies are centred on where the part is, and mirrored across the middle', async () => {
        const repeated = await build(
            'p: box 2, 2, 2 repeat 3 every 10 along x',
        );
        const mirrored = await build('p: box 2, 2, 2 at 10, 0, 0 mirror x');

        expect(repeated.box?.min[0]).toBeCloseTo(-11);
        expect(repeated.box?.max[0]).toBeCloseTo(11);
        expect(repeated.volume).toBeCloseTo(24);
        expect(mirrored.box?.min[0]).toBeCloseTo(-11);
        expect(mirrored.volume).toBeCloseTo(16);
    });

    it('a rounded box loses its corners, a bored post its middle', async () => {
        const rounded = await build('a: box 20, 20, 10 round 5');
        const post = await build('p: cylinder 10, 10 hole 4');

        expect(rounded.volume).toBeLessThan(4000);
        expect(rounded.volume).toBeGreaterThan(3700);
        expect(post.volume).toBeCloseTo(Math.PI * (25 - 4) * 10, -1);
    });

    it('a hole with nothing above it is said, not drawn', async () => {
        const built = await build('a: hole box 1, 1, 1');

        expect(built.solid).toBeNull();
        expect(built.problems[0].message).toContain('there are none');
    });

    it('wraps a flat mark round the middle line, onto a cylinder of its distance', async () => {
        // A plate 6 wide and 0.2 thick, standing 10 to 10.2 in front of the middle
        const radii = async (source: string) => {
            const { positions } = (await build(source)).parts.mark;
            const out: number[] = [];

            for (let i = 0; i < positions.length; i += 3) {
                out.push(Math.hypot(positions[i], positions[i + 1]));
            }

            return { least: Math.min(...out), most: Math.max(...out) };
        };
        const flat = await radii('mark: box 6, 0.2, 1 at 0, -10.1, 0');
        const wrapped = await radii('mark: box 6, 0.2, 1 at 0, -10.1, 0 wrap');

        // Flat, its corners stand off the round; wrapped, every point lies on it
        expect(flat.most).toBeGreaterThan(10.6);
        expect(wrapped.least).toBeCloseTo(10, 2);
        expect(wrapped.most).toBeCloseTo(10.2, 2);
    });

    it('gives triangles to draw', async () => {
        const built = await build('a: box 1, 1, 1');

        expect(built.solid?.index.length).toBe(36);
        expect(built.triangles).toBe(12);
    });

    it('the same parts again are not built again', async () => {
        const first = await build('a: box 3, 3, 3');

        expect(await build('a: box 3, 3, 3')).toBe(first);
        expect(await build('a: box 3, 3, 4')).not.toBe(first);
    });
});

describe('export', () => {
    it('an STL reads back as the same box', async () => {
        const { STLLoader } =
            await import('three/examples/jsm/loaders/STLLoader.js');
        const { toStl } = await import('./export');
        const built = await build('a: box 40, 30, 20');
        const stl = toStl(built.solid!, 'case');
        const geometry = new STLLoader().parse(await stl.arrayBuffer());
        geometry.computeBoundingBox();

        expect(stl.size).toBe(84 + 12 * 50);
        expect(geometry.boundingBox?.min.toArray()).toEqual([-20, -15, 0]);
        expect(geometry.boundingBox?.max.toArray()).toEqual([20, 15, 20]);
    });

    it('a 3MF is a zip with its model in millimetres', async () => {
        const { to3mf } = await import('./export');
        const built = await build('a: box 4, 3, 2');
        const bytes = new Uint8Array(
            await (await to3mf(built.solid!, 'a < b')).arrayBuffer(),
        );
        const text = new TextDecoder().decode(bytes);

        expect(text.startsWith('PK')).toBe(true);
        expect(text).toContain('3D/3dmodel.model');
        expect(text).toContain('unit="millimeter"');
        expect(text).toContain('<metadata name="Title">a &lt; b</metadata>');
    });
});

describe('units', () => {
    it('a house in metres builds as smoothly as a part in millimetres', async () => {
        const read = parseDesign('units: m\ncolumn: cylinder 0.3, 3');
        const metres = await buildDesign(evaluateDesign(read).parts, 1000);
        const millimetres = await build('column: cylinder 300, 3000');

        expect(read.settings.units).toBe('m');
        expect(metres.triangles).toBe(millimetres.triangles);
        expect(metres.volume).toBeCloseTo(Math.PI * 0.15 ** 2 * 3, 2);
    });

    it('goes out in millimetres whatever it was made in', async () => {
        const { exportDesign } = await import('./export');
        const { STLLoader } =
            await import('three/examples/jsm/loaders/STLLoader.js');
        const built = await buildDesign(
            evaluateDesign(parseDesign('units: cm\na: box 4, 3, 2')).parts,
            10,
        );
        const file = await exportDesign(built.solid!, 'a', 'stl', 10);
        const geometry = new STLLoader().parse(await file.arrayBuffer());
        geometry.computeBoundingBox();

        expect(geometry.boundingBox?.max.toArray()).toEqual([20, 15, 20]);
    });
});

describe('components', () => {
    const board = {
        title: 'Board',
        source: 'color: #038683\npcb: box 20, 10, 2\nchip: box 4, 4, 1 at 0, 0, 2 color #111111',
        revision: 3,
    };
    const using = (source: string, components: Components) =>
        buildDesign(evaluateDesign(parseDesign(source)).parts, 1, components);

    it('another design goes in whole, placed and turned, its colours kept', async () => {
        const built = await using(
            'base: box 40, 40, 2\nb: component aaaaaaaaaa at 0, 0, 2 turn 0, 0, 90 color #ff0000',
            { aaaaaaaaaa: board },
        );

        expect(built.problems).toEqual([]);
        expect(built.volume).toBeCloseTo(3200 + 400 + 16, 3);
        // Turned: the board's 20 runs along y now
        expect(built.parts.b).toBeDefined();
        expect(built.box?.max[2]).toBeCloseTo(5);
        // Its own colours, not the one it is given: its design's for the board
        expect(new Set(built.pieces.map((p) => p.color))).toEqual(
            new Set([null, '#038683', '#111111']),
        );
    });

    it('is built once for each time it is saved, then reused', async () => {
        const source =
            'a: component bbbbbbbbbb\nb: component bbbbbbbbbb at 30, 0, 0';
        const first = await using(source, { bbbbbbbbbb: board });
        const again = await using(source, { bbbbbbbbbb: board });
        const changed = await using(source, {
            bbbbbbbbbb: {
                ...board,
                source: 'pcb: box 10, 10, 2',
                revision: 4,
            },
        });

        expect(first.volume).toBeCloseTo(2 * 416, 3);
        expect(again).toBe(first);
        expect(changed.volume).toBeCloseTo(2 * 200, 3);
    });

    it('a component made in other units comes in at its real size', async () => {
        const built = await using('a: component cccccccccc', {
            cccccccccc: {
                title: 'In cm',
                source: 'units: cm\na: box 2, 1, 1',
                revision: 1,
            },
        });

        expect(built.box?.max[0]).toBeCloseTo(10);
        expect(built.volume).toBeCloseTo(2000, 2);
    });

    it('a see-through part is drawn apart, so what it holds shows, and is in the solid', async () => {
        const built = await build(
            'lead: box 2, 2, 8 color #c0c4c8\nepoxy: cylinder 10, 10 color #ef444480',
        );

        // The lead inside is not swallowed: it is a piece of its own
        expect(built.pieces.map((piece) => piece.color)).toEqual(['#c0c4c8']);
        expect(built.clears.map((clear) => clear.name)).toEqual(['epoxy']);
        expect(built.clears[0].pieces[0].color).toBe('#ef444480');
        // Both make up the solid: the cylinder holds the lead
        expect(built.box?.max[2]).toBeCloseTo(10);
        expect(built.volume).toBeCloseTo(Math.PI * 25 * 10, -1);
    });

    it('a hole cuts a see-through part too', async () => {
        const built = await build(
            'epoxy: box 10, 10, 10 color #ffffff80\ncut: hole box 10, 10, 5 at 0, 0, 5',
        );

        expect(built.box?.max[2]).toBeCloseTo(5);
        expect(built.volume).toBeCloseTo(500, 0);
    });

    it('a ghost is drawn but is no part of the solid', async () => {
        const built = await using(
            'case: box 30, 30, 10\nb: component aaaaaaaaaa at 0, 0, 10 ghost',
            { aaaaaaaaaa: board },
        );

        expect(built.volume).toBeCloseTo(9000, 3);
        expect(built.box?.max[2]).toBeCloseTo(10);
        expect(built.ghosts.map((g) => g.name)).toEqual(['b']);
        expect(built.ghosts[0].pieces.length).toBeGreaterThan(0);
    });

    it('one missing, or inside itself, is said on its line', async () => {
        const built = await using(
            'a: box 1, 1, 1\nb: component zzzzzzzzzz\nc: component dddddddddd at 5, 0, 0',
            {
                dddddddddd: {
                    title: 'Loop',
                    source: 'x: box 1, 1, 1\ny: component eeeeeeeeee',
                    revision: 1,
                },
                eeeeeeeeee: {
                    title: 'Back',
                    source: 'z: component dddddddddd',
                    revision: 1,
                },
            },
        );

        expect(built.problems.map((p) => p.line)).toEqual([2, 3]);
        expect(built.problems[0].message).toContain('no design zzzzzzzzzz');
        // The loop is cut where it comes round: Back can't hold Loop again,
        // and Loop is built without it, saying so
        expect(built.problems[1].message).toContain('"Loop" line 2');
        expect(built.volume).toBeCloseTo(2, 3);
    });
});
