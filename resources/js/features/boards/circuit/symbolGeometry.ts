// Where a symbol is on the board: the box it covers, its pins as it is
// turned, and how it is turned or stood so a pin lands where it is wanted.
import type { Item, Side } from '@/features/boards/model/items';
import { GRID, pinNamed, symbolOf } from './symbolLibrary';
import type { SymbolDef } from './symbolLibrary';

const SIDES: Side[] = ['top', 'right', 'bottom', 'left'];

/** How many quarter turns clockwise a rotation comes to. */
export const quarters = (rotation: number) =>
    (((Math.round(rotation / 90) % 4) + 4) % 4) as 0 | 1 | 2 | 3;

/** The side a side has become once its symbol is turned. */
export const turnSide = (side: Side, rotation: number): Side =>
    SIDES[(SIDES.indexOf(side) + quarters(rotation)) % 4];

// A turn by 90 degrees should land on whole numbers, not on 1e-15
const tidy = (value: number) => Math.round(value * 1000) / 1000;

type Box = Pick<Item, 'x' | 'y' | 'width' | 'height' | 'rotation'>;

/**
 * A point of the item's own box, on the board. An item is turned about the
 * corner it is drawn from, as Konva turns it.
 */
export const onBoard = (item: Box, x: number, y: number) => {
    const angle = (item.rotation * Math.PI) / 180;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);

    return {
        x: tidy(item.x + x * cos - y * sin),
        y: tidy(item.y + x * sin + y * cos),
    };
};

/** A board point in the item's own box: the other way round. */
export const inItem = (item: Box, point: { x: number; y: number }) => {
    const angle = (-item.rotation * Math.PI) / 180;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const dx = point.x - item.x;
    const dy = point.y - item.y;

    return { x: tidy(dx * cos - dy * sin), y: tidy(dx * sin + dy * cos) };
};

/** The box a symbol covers on the board, turned as it is. */
export const symbolBox = (item: Box) => {
    const corners = [
        onBoard(item, 0, 0),
        onBoard(item, item.width, 0),
        onBoard(item, item.width, item.height),
        onBoard(item, 0, item.height),
    ];
    const xs = corners.map((corner) => corner.x);
    const ys = corners.map((corner) => corner.y);

    return {
        x: Math.min(...xs),
        y: Math.min(...ys),
        width: Math.max(...xs) - Math.min(...xs),
        height: Math.max(...ys) - Math.min(...ys),
    };
};

export type Pin = { name: string; x: number; y: number; side: Side | null };

type Drawn = Box & Pick<Item, 'symbol'>;

/** A symbol's pins where they are on the board, and the way each faces. */
export const pinsOf = (item: Drawn): Pin[] => {
    const symbol = symbolOf(item.symbol);

    if (!symbol) {
        return [];
    }

    const across = item.width / symbol.width;
    const down = item.height / symbol.height;

    return symbol.pins.map((pin) => ({
        name: pin.name,
        ...onBoard(item, pin.x * across, pin.y * down),
        side: pin.side ? turnSide(pin.side, item.rotation) : null,
    }));
};

export const pinOf = (item: Drawn, name: string): Pin | undefined => {
    const symbol = symbolOf(item.symbol);
    const pin = symbol ? pinNamed(symbol, name) : undefined;

    return pin
        ? pinsOf(item).find((placed) => placed.name === pin.name)
        : undefined;
};

/** The pin of a symbol closest to a point: where a loose end goes. */
export const nearestPin = (
    item: Drawn,
    point: { x: number; y: number },
): Pin | undefined => {
    let best: Pin | undefined;
    let shortest = Infinity;

    for (const pin of pinsOf(item)) {
        const away = (pin.x - point.x) ** 2 + (pin.y - point.y) ** 2;

        if (away < shortest) {
            shortest = away;
            best = pin;
        }
    }

    return best;
};

/**
 * Where to put a symbol so its pins land on the grid. Parts then line up
 * with one another, and the wires between them run straight.
 */
export const snapped = (
    item: Drawn,
    at: { x: number; y: number } = { x: item.x, y: item.y },
) => {
    const [pin] = pinsOf({ ...item, ...at });

    if (!pin) {
        return at;
    }

    return {
        x: tidy(at.x + Math.round(pin.x / GRID) * GRID - pin.x),
        y: tidy(at.y + Math.round(pin.y / GRID) * GRID - pin.y),
    };
};

/**
 * A symbol turned about its middle, which is how a part is turned on a
 * drawing: the corner it is drawn from moves so the middle does not.
 */
export const turned = (item: Box, by = 90) => {
    const centre = onBoard(item, item.width / 2, item.height / 2);
    const rotation = (((item.rotation + by) % 360) + 360) % 360;
    const corner = onBoard(
        { ...item, x: 0, y: 0, rotation },
        item.width / 2,
        item.height / 2,
    );

    return {
        x: tidy(centre.x - corner.x),
        y: tidy(centre.y - corner.y),
        rotation,
    };
};

/**
 * The turn that leaves one of a symbol's pins facing a given way, and puts
 * that pin at a given point: how a part is stood on a drawing laid out from
 * text.
 */
export const facing = (
    symbol: SymbolDef,
    pinName: string,
    side: Side,
    at: { x: number; y: number },
) => {
    const pin = pinNamed(symbol, pinName) ?? symbol.pins[0];
    const turns = pin.side
        ? (SIDES.indexOf(side) - SIDES.indexOf(pin.side) + 4) % 4
        : 0;
    const box = {
        x: 0,
        y: 0,
        width: symbol.width,
        height: symbol.height,
        rotation: turns * 90,
    };
    const offset = onBoard(box, pin.x, pin.y);

    return { ...box, x: tidy(at.x - offset.x), y: tidy(at.y - offset.y) };
};
