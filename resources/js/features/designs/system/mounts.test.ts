import { describe, expect, it } from 'vitest';
import { buildDesign } from '../engine/build';
import { evaluateDesign } from '../lang/evaluate';
import { parseDesign } from '../lang/parse';
import type { Mount } from './mounts';
import { fastenAt, metricFor, mountsOf, placedMounts, snapTo } from './mounts';

const parts = (source: string) => evaluateDesign(parseDesign(source)).parts;

// A part of the system's kind, with a marker where its mount is: a 1 mm cube
// centred on (5, 0, 0.5)
const MARKED = {
    abcdefghij: {
        title: 'Marked',
        source: 'marker: box 1, 1, 1 at 5, 0, 0',
        revision: 1,
    },
};
const HOLE: Mount = {
    name: 'hole',
    at: [5, 0, 0.5],
    facing: [0, 0, 1],
    d: 3.2,
    kind: 'hole',
};

describe('mounting points', () => {
    it('are where the build puts the part, turned about x, then y, then z', async () => {
        const [part] = parts(
            'c: component abcdefghij at 10, 20, 3 turn 30, 45, 60',
        );
        const built = await buildDesign([part], 1, MARKED);
        const box = built.box!;
        const middle = box.min.map((n, i) => (n + box.max[i]) / 2);
        const [mount] = placedMounts(part, [HOLE]);

        mount.world.forEach((n, i) => expect(n).toBeCloseTo(middle[i], 2));
    });

    it('follow repeats and mirrors, a mount for every copy', () => {
        const [part] = parts(
            'c: component abcdefghij repeat 2 every 10 along y mirror x',
        );
        const worlds = placedMounts(part, [HOLE]).map((each) => each.world);

        expect(worlds).toEqual([
            [5, -5, 0.5],
            [5, 5, 0.5],
            [-5, -5, 0.5],
            [-5, 5, 0.5],
        ]);
    });

    it('a hole takes the metric size that clears it; a thread its own', () => {
        expect(metricFor({ ...HOLE, d: 3.2 })).toBe(3);
        expect(metricFor({ ...HOLE, d: 2.7 })).toBe(2.5);
        expect(metricFor({ ...HOLE, d: 3, kind: 'thread' })).toBe(3);
    });

    it('fastens standoffs under a board, their tops against its holes, sized to them', () => {
        const board = 'board: component abcdefghij at 0, 0, 20';
        const [part] = parts(board);
        const under: Mount = {
            name: 'hole',
            at: [5, 0, 0],
            facing: [0, 0, -1],
            d: 3.2,
            kind: 'hole',
        };
        const { source, names } = fastenAt(
            board,
            placedMounts(part, [under]),
            'standoffs',
            10,
        );

        expect(names).toEqual(['standoff']);
        expect(source).toContain(
            'standoff: component system:standoff with d = 3, length = 10 at 5, 0, 10\n',
        );
        expect(parseDesign(source).problems).toEqual([]);
    });

    it('puts screws into holes facing any way, turned to them', () => {
        const [part] = parts('c: component abcdefghij');
        const side: Mount = { ...HOLE, facing: [1, 0, 0] };
        const { source } = fastenAt(
            'c: component abcdefghij',
            placedMounts(part, [side]),
            'through',
            12,
            4,
        );

        expect(source).toMatch(
            /^screw: component system:socket_screw with d = 3, length = 12 at 5, 0, 0.5 turn 0, 90, 0$/m,
        );
        expect(source).toMatch(
            /^nut: component system:hex_nut with d = 3 at 1, 0, 0.5 turn 0, -90, 0$/m,
        );
    });

    it('snaps a part so its mount meets another part’s', () => {
        const source =
            'base: component abcdefghij\nbracket: component abcdefghij at 40, 7, 2';
        const [base, bracket] = parts(source);
        const [target] = placedMounts(base, [HOLE]);
        const [mine] = placedMounts(bracket, [{ ...HOLE, at: [0, 0, 0] }]);

        expect(snapTo(source, bracket, mine, target)).toContain(
            'bracket: component abcdefghij at 5, 0, 0.5',
        );
    });

    it('a sized part’s mounts follow its sizes: a standoff’s top at its length', () => {
        const [top] = mountsOf('system:standoff', { d: 3, length: 15 });

        expect(top).toMatchObject({ name: 'top', kind: 'thread', d: 3 });
        expect(top.at[2]).toBeCloseTo(15);
    });

    it('stands an Uno on four standoffs in one go, at its own holes', () => {
        const board = 'uno: component system:arduino_uno at 0, 0, 20';
        const [uno] = parts(board);
        const under = placedMounts(uno).filter((m) => m.way[2] < -0.9);
        const { source, names } = fastenAt(board, under, 'standoffs', 10);

        expect(names).toHaveLength(4);
        expect(source).toContain(
            'component system:standoff with d = 3, length = 10 at -20.32, -24.13, 10\n',
        );
        expect(parseDesign(source).problems).toEqual([]);
    });

    it('snaps an MG996R into its bracket: its tabs on the bracket’s flange', () => {
        const source =
            'bracket: component system:servo_bracket\nservo: component system:mg996r at 100, 0, 0';
        const [bracket, servo] = parts(source);
        const tab = placedMounts(servo).find((m) => m.name === 'tab_1')!;
        const flange = placedMounts(bracket).find(
            (m) => m.name === 'flange_1',
        )!;
        const moved = parts(snapTo(source, servo, tab, flange))[1];
        const after = placedMounts(moved).find((m) => m.name === 'tab_1')!;

        after.world.forEach((n, i) =>
            expect(n).toBeCloseTo(flange.world[i], 3),
        );
    });
});
