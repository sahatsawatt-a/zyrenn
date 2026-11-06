// Lining things up: a selection's edges or middles brought to one line, or its
// things spaced evenly between the two at the ends. A group moves as one, what
// is locked stays out of it, and a connector follows what it is pinned to, so
// neither takes part. Answers how far each moves; only what moves is in it.
import { boundsOf, boundsOfAll } from './geometry';
import { isConnector } from './items';
import type { Item } from './items';

export type Alignment =
    | 'left'
    | 'middle-across'
    | 'right'
    | 'top'
    | 'middle-down'
    | 'bottom';

export type Spacing = 'across' | 'down';

export type Moves = Map<string, { dx: number; dy: number }>;

type Unit = {
    items: Item[];
    box: { x: number; y: number; width: number; height: number };
};

/** What moves together: a group as one, anything else on its own. */
export const unitsOf = (items: Item[]): Unit[] => {
    const units = new Map<string, Item[]>();

    for (const item of items) {
        if (isConnector(item) || item.locked) {
            continue;
        }

        const key = item.group ?? item.id;
        units.set(key, [...(units.get(key) ?? []), item]);
    }

    return [...units.values()].map((members) => ({
        items: members,
        box: boundsOfAll(members) ?? boundsOf(members[0]),
    }));
};

const movesOf = (shifts: [Unit, number, number][]): Moves => {
    const moves: Moves = new Map();

    for (const [unit, dx, dy] of shifts) {
        if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) {
            continue;
        }

        unit.items.forEach((item) => moves.set(item.id, { dx, dy }));
    }

    return moves;
};

export const aligned = (items: Item[], how: Alignment): Moves => {
    const units = unitsOf(items);

    if (units.length < 2) {
        return new Map();
    }

    const all = boundsOfAll(units.flatMap((unit) => unit.items))!;

    return movesOf(
        units.map((unit): [Unit, number, number] => {
            const { x, y, width, height } = unit.box;

            switch (how) {
                case 'left':
                    return [unit, all.x - x, 0];
                case 'middle-across':
                    return [unit, all.x + all.width / 2 - (x + width / 2), 0];
                case 'right':
                    return [unit, all.x + all.width - (x + width), 0];
                case 'top':
                    return [unit, 0, all.y - y];
                case 'middle-down':
                    return [unit, 0, all.y + all.height / 2 - (y + height / 2)];
                case 'bottom':
                    return [unit, 0, all.y + all.height - (y + height)];
            }
        }),
    );
};

/** The same gap between each, the two at the ends staying where they are. */
export const spaced = (items: Item[], how: Spacing): Moves => {
    const units = unitsOf(items);

    if (units.length < 3) {
        return new Map();
    }

    const across = how === 'across';
    const start = (unit: Unit) => (across ? unit.box.x : unit.box.y);
    const size = (unit: Unit) => (across ? unit.box.width : unit.box.height);
    const inOrder = [...units].sort((a, b) => start(a) - start(b));
    const first = inOrder[0];
    const last = inOrder[inOrder.length - 1];
    const room = start(last) + size(last) - start(first);
    const taken = inOrder.reduce((sum, unit) => sum + size(unit), 0);
    const gap = (room - taken) / (inOrder.length - 1);

    let at = start(first);

    return movesOf(
        inOrder.map((unit): [Unit, number, number] => {
            const shift = at - start(unit);

            at += size(unit) + gap;

            return across ? [unit, shift, 0] : [unit, 0, shift];
        }),
    );
};
