import { describe, expect, it } from 'vitest';
import { pinsOf } from '@/features/boards/circuit/symbols';
import { isConnector } from '@/features/boards/model/items';
import type { Item } from '@/features/boards/model/items';
import { textOnBreadboard } from './fromDiagram';
import { distanceToPath, litNet, netAt } from './netHover';

const built = textOnBreadboard(`U1: arduino uno
R1: 220
D1: led red
U1.D13 -- R1 -- D1 -- gnd
U1.GND -- gnd`);

if (built.error !== undefined) {
    throw new Error(built.error);
}

const items = built.items;
const byId = new Map(items.map((item) => [item.id, item]));

/** Where a pin is, on the board. */
const pinAt = (end: Item['from']) =>
    pinsOf(byId.get(end!.item!)!).find((pin) => pin.name === end!.pin)!;

// A wire drawn straight from end to end: enough to be over it
const pathOf = (item: Item) => {
    const [a, b] = [pinAt(item.from), pinAt(item.to)];

    return [a.x, a.y, b.x, b.y];
};

describe('the net under the pointer on a breadboard', () => {
    it('is the net of the wire it is over, with each hole and leg on it', () => {
        const toD13 = items.find(
            (item) =>
                isConnector(item) &&
                [item.from?.pin, item.to?.pin].includes('D13'),
        )!;
        const [x1, y1, x2, y2] = pathOf(toD13);
        const net = netAt(
            items,
            { x: (x1 + x2) / 2, y: (y1 + y2) / 2 },
            pathOf,
            2,
        );

        expect(net).not.toBeNull();

        const lit = litNet(items, net!);
        expect(lit.wires.has(toD13.id)).toBe(true);
        // The Uno's D13, the hole the wire goes into, the rest of its strip
        // and the resistor's leg in it
        expect(lit.pins.length).toBeGreaterThanOrEqual(5);
        expect(lit.pins).toContainEqual(
            expect.objectContaining({ x: pinAt(toD13.from).x }),
        );
    });

    it("is a hole's net over a hole, and none over nothing", () => {
        const board = byId.get('bb')!;
        const hole = pinsOf(board).find((pin) => pin.name === 'a30')!;

        // An empty column: its five holes, and no wire
        const lit = litNet(items, netAt(items, hole, pathOf, 2)!);
        expect(lit.pins).toHaveLength(5);
        expect(lit.wires.size).toBe(0);

        expect(netAt(items, { x: -5000, y: -5000 }, pathOf, 2)).toBeNull();
    });

    it('measures how far a point is from a path', () => {
        expect(distanceToPath([0, 0, 100, 0, 100, 100], { x: 50, y: 4 })).toBe(
            4,
        );
        expect(
            distanceToPath([0, 0, 100, 0, 100, 100], { x: 103, y: 50 }),
        ).toBe(3);
    });
});
