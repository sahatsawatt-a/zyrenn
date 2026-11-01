// What the circuit tests build their benches from: a part, a wire between
// two parts' pins, a bench standing still, and the board with fixes made.
import { makeItem } from '@/features/boards/model/items';
import type { Item } from '@/features/boards/model/items';
import type { Change } from './fixes';
import type { BenchState, PinDrive } from './simulate';

export const part = (symbol: string, x = 0, y = 0, text = ''): Item => ({
    ...makeItem('symbol', x, y, { symbol }),
    text,
});

export const wire = (
    from: Item,
    fromPin: string,
    to: Item,
    toPin: string,
): Item => ({
    ...makeItem('arrow', 0, 0),
    from: { item: from.id, pin: fromPin, side: null, x: 0, y: 0 },
    to: { item: to.id, pin: toPin, side: null, x: 0, y: 0 },
});

/** Pins driven as these say, these buttons held, every knob at its middle. */
export const still = (
    pins: [string, PinDrive][] = [],
    pressed: string[] = [],
): BenchState => ({
    pins: new Map(pins),
    pressed: new Set(pressed),
    knobs: new Map<string, number>(),
});

/** The board with fixes' changes made, one after another, as "Fix it" makes them. */
export const fixed = (items: Item[], changes: (Change | undefined)[]): Item[] =>
    changes.reduce<Item[]>(
        (now, change) =>
            now.map((item) => {
                const edit = change?.edits.find(
                    (each) => each.item === item.id,
                );

                return edit ? { ...item, ...edit.patch } : item;
            }),
        items,
    );
