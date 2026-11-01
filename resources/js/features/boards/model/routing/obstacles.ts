// What a board's lines go round: its items, and the breadboard holes already
// in use, filed by the cells of a coarse grid so a route asks only for those
// near it.
import { pinsOf, symbolOf } from '../../circuit/symbols';
import type { Item } from '../items';
import { isConnector } from '../items';
import { shapeOf } from '../shapes';
import type { Box, Point } from './boxes';
import { boxOf, grown, holds, meet } from './boxes';

/** How far a route keeps from an item it goes round. */
export const MARGIN = 14;

/**
 * What a line goes round: anything with a body -- shapes, notes, pictures,
 * words -- but not frames (a line runs inside them), other lines, ink, or
 * the lifelines a sequence's messages cross by design.
 */
const isObstacle = (item: Item) =>
    !item.hidden &&
    !isConnector(item) &&
    item.kind !== 'frame' &&
    item.kind !== 'draw' &&
    item.kind !== 'path' &&
    !shapeOf(item.kind)?.slide &&
    item.width > 0 &&
    item.height > 0;

/**
 * The items a board's lines go round, filed by the cells of a coarse grid so
 * a route only looks at those near it -- a big board has hundreds.
 */
const CELL = 256;

// An item, or a breadboard hole something is already in -- which a route
// keeps less room from, so it can pass between two holes a pitch apart
export type Obstacle = { id: string; box: Box; margin: number };

/**
 * How far round a used hole's middle a jumper keeps off it: half a pitch, so
 * it passes midway between two rows and clear of the plug in the hole.
 */
const HOLE = 10;

/**
 * The breadboard holes in use: where a part's leg is pushed in, and where a
 * jumper is plugged -- the jumpers between the other holes go round them
 * rather than over, so no wire looks as if it went into the wrong hole.
 */
const usedHoles = (items: Item[]): Obstacle[] => {
    const boards = items.filter(
        (item) => !item.hidden && symbolOf(item.symbol)?.role === 'breadboard',
    );

    if (!boards.length) {
        return [];
    }

    const byId = new Map(items.map((item) => [item.id, item]));
    const spots: Point[] = [];

    for (const item of items) {
        if (item.hidden) {
            continue;
        }

        const symbol = symbolOf(item.symbol);

        if (symbol?.real && symbol.role !== 'breadboard') {
            spots.push(...pinsOf(item));
        }

        if (!isConnector(item)) {
            continue;
        }

        for (const end of [item.from, item.to]) {
            const host = end?.item ? byId.get(end.item) : undefined;
            const pin =
                host && end?.pin
                    ? pinsOf(host).find((each) => each.name === end.pin)
                    : undefined;

            if (pin && symbolOf(host!.symbol)?.role === 'breadboard') {
                spots.push(pin);
            }
        }
    }

    const seen = new Set<string>();

    return spots.flatMap((spot) => {
        const key = `${Math.round(spot.x)},${Math.round(spot.y)}`;

        if (
            seen.has(key) ||
            !boards.some((board) => holds(boxOf(board), spot))
        ) {
            return [];
        }

        seen.add(key);

        return [
            {
                id: `hole:${key}`,
                box: grown(
                    {
                        left: spot.x,
                        top: spot.y,
                        right: spot.x,
                        bottom: spot.y,
                    },
                    HOLE,
                ),
                margin: 0,
            },
        ];
    });
};

/**
 * How far a jumper keeps off a part pushed into a breadboard: less than the
 * half pitch to the next row, so it can still pass between the part's legs
 * and the holes beside them -- but never over the part.
 */
const ON_BOARD = 4;

export const obstaclesOf = (items: Item[]) => {
    const cells = new Map<string, Obstacle[]>();
    const all: Obstacle[] = [];
    const boards = items
        .filter(
            (item) =>
                !item.hidden && symbolOf(item.symbol)?.role === 'breadboard',
        )
        .map(boxOf);
    const margin = (item: Item, box: Box) =>
        symbolOf(item.symbol)?.real && boards.some((board) => meet(board, box))
            ? ON_BOARD
            : MARGIN;

    for (const obstacle of [
        ...items.filter(isObstacle).map((item) => {
            const box = boxOf(item);

            return { id: item.id, box, margin: margin(item, box) };
        }),
        ...usedHoles(items),
    ]) {
        all.push(obstacle);

        for (
            let cx = Math.floor(obstacle.box.left / CELL);
            cx <= Math.floor(obstacle.box.right / CELL);
            cx++
        ) {
            for (
                let cy = Math.floor(obstacle.box.top / CELL);
                cy <= Math.floor(obstacle.box.bottom / CELL);
                cy++
            ) {
                const key = `${cx},${cy}`;

                cells.set(key, [...(cells.get(key) ?? []), obstacle]);
            }
        }
    }

    /** The obstacles meeting a box, each once. */
    const near = (box: Box): Obstacle[] => {
        // A box wider than the board is all of it
        if (
            (box.right - box.left) * (box.bottom - box.top) >
            CELL * CELL * 400
        ) {
            return all.filter((obstacle) => meet(obstacle.box, box));
        }

        const found = new Set<Obstacle>();

        for (
            let cx = Math.floor(box.left / CELL);
            cx <= Math.floor(box.right / CELL);
            cx++
        ) {
            for (
                let cy = Math.floor(box.top / CELL);
                cy <= Math.floor(box.bottom / CELL);
                cy++
            ) {
                for (const obstacle of cells.get(`${cx},${cy}`) ?? []) {
                    if (meet(obstacle.box, box)) {
                        found.add(obstacle);
                    }
                }
            }
        }

        return [...found];
    };

    return near;
};
