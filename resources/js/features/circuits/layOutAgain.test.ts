import { describe, expect, it } from 'vitest';
import { makeItem } from '@/features/boards/model/items';
import { isConnector } from '@/features/boards/model/items';
import { textOnBreadboard } from './fromDiagram';
import { laidOutAgain } from './layOutAgain';

const BLINK = `U1: arduino uno
R1: 220
D1: led red
U1.D13 -- R1 -- D1 -- gnd
U1.GND -- gnd`;

/** A circuit as it was built, moved on the board, with a sketch and a note beside it. */
const builtBefore = () => {
    const built = textOnBreadboard(BLINK);

    if (built.error !== undefined) {
        throw new Error(built.error);
    }

    const moved = built.items.map((item) =>
        isConnector(item)
            ? item
            : { ...item, x: item.x + 500, y: item.y + 300 },
    );
    const uno = moved.find((item) => item.symbol === 'bb_uno')!;
    uno.notes = 'void setup() {}\nvoid loop() {}';

    return [
        ...moved,
        { ...makeItem('sticky', 0, 0), id: 'note', text: 'Mine' },
    ];
};

describe('a circuit laid out again from its diagram', () => {
    it('swaps its bench, parts and jumpers for new ones where the bench was', () => {
        const before = builtBefore();
        const again = laidOutAgain(before);

        expect('error' in again).toBe(false);

        if ('error' in again) {
            return;
        }

        // All of the circuit goes, and nothing else does
        expect(new Set(again.remove)).toEqual(
            new Set(
                before
                    .filter((item) => item.id !== 'note')
                    .map((item) => item.id),
            ),
        );

        const bench = (items: typeof before) =>
            items.find((item) => item.id === 'bench')!;
        expect([bench(again.placed).x, bench(again.placed).y]).toEqual([
            bench(before).x,
            bench(before).y,
        ]);
    });

    it('keeps the sketch on its Uno and the diagram on its bench', () => {
        const again = laidOutAgain(builtBefore());

        if ('error' in again) {
            throw new Error(again.error);
        }

        expect(
            again.placed.find((item) => item.symbol === 'bb_uno')?.notes,
        ).toContain('void loop()');
        expect(again.placed.find((item) => item.id === 'bench')?.notes).toBe(
            BLINK,
        );
    });

    it('says so when there is no diagram to lay it out from', () => {
        expect(laidOutAgain([makeItem('sticky', 0, 0)])).toEqual({
            error: 'It has no diagram kept to lay it out from.',
        });
    });
});
