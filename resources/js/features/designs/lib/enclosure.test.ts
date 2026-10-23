import { describe, expect, it } from 'vitest';
import { buildDesign } from '../engine/build';
import { evaluateDesign } from '../lang/evaluate';
import { parseDesign } from '../lang/parse';
import { BOARDS, enclosureSource } from './enclosure';

const made = async (key: string, ports?: string[], vents = true) => {
    const board = BOARDS.find((one) => one.key === key)!;
    const source = enclosureSource({
        board,
        ports: ports ?? board.ports.map((port) => port.name),
        wall: 2,
        clearance: 0.5,
        headroom: 5,
        vents,
    });
    const worked = evaluateDesign(parseDesign(source));

    return { source, worked, built: await buildDesign(worked.parts) };
};

describe('the enclosure maker', () => {
    it.each(BOARDS.map((board) => [board.name, board.key]))(
        'makes a case for %s that builds with nothing wrong',
        async (_, key) => {
            const { worked, built } = await made(key);

            expect(worked.problems).toEqual([]);
            expect(built.problems).toEqual([]);
            expect(built.volume).toBeGreaterThan(1000);
        },
    );

    it('fits the board with room to spare, the lid beside it', async () => {
        const { built } = await made('arduino-uno');
        const outerW = 68.6 + 2 * 0.5 + 2 * 2;

        // The case and, 10 mm to its right, the lid
        expect(built.box!.min[0]).toBeCloseTo(-outerW / 2, 1);
        expect(built.box!.max[0]).toBeCloseTo(outerW / 2 + 10 + outerW, 1);
        expect(built.box!.max[1] - built.box!.min[1]).toBeCloseTo(
            53.3 + 1 + 4,
            1,
        );
    });

    it('a post under each screw hole, ledges where there are none', async () => {
        const uno = await made('arduino-uno');
        const devkit = await made('esp32-devkit');

        expect(
            uno.worked.parts.filter((part) => part.name.startsWith('post')),
        ).toHaveLength(4);
        expect(devkit.source).toContain('ledge: box board_w - 4, 2, standoff');
    });

    it('a port chosen is cut through the wall; one not chosen is left whole', async () => {
        const open = await made('pi-4');
        const closed = await made('pi-4', []);

        expect(open.built.volume).toBeLessThan(closed.built.volume - 500);
    });
});
