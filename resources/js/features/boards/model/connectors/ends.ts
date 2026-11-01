// Where a connector's ends meet their shapes and which way they leave them:
// the faces chosen, ends sharing a side spread along it, and an end held on a
// pin, a table's row or a lifeline.
import { isSymbol, nearestPin, pinOf } from '@/features/boards/circuit/symbols';
import {
    anchorAt,
    boundsOf,
    isFlatSide,
    nearestSide,
    sideTowards,
} from '../geometry';
import type { Endpoint, Item, Side } from '../items';
import { isConnector } from '../items';
import { hasRows, rowAnchor, rowNamed } from '../rows';
import { shapeOf } from '../shapes';
import { ahead, elbowPath, STUB } from './elbow';

type Point = { x: number; y: number };
type Box = { x: number; y: number; width: number; height: number };

const centreOfBox = (box: Box): Point => ({
    x: box.x + box.width / 2,
    y: box.y + box.height / 2,
});

const hostOf = (end: Endpoint | null, byId: Map<string, Item>) =>
    end?.item ? (byId.get(end.item) ?? null) : null;

/** What an end is on, as a box: its shape's, or a point where it floats. */
const boxOfEnd = (end: Endpoint, host: Item | null): Box =>
    host ? boundsOf(host) : { x: end.x, y: end.y, width: 0, height: 0 };

/**
 * The faces of one box that look towards another: those the other's middle
 * lies beyond. None when the two lie over each other.
 */
const facesTowards = (box: Box, other: Box): Side[] => {
    const { x, y } = centreOfBox(other);

    return [
        x > box.x + box.width ? ('right' as const) : null,
        x < box.x ? ('left' as const) : null,
        y > box.y + box.height ? ('bottom' as const) : null,
        y < box.y ? ('top' as const) : null,
    ].filter((side) => side !== null);
};

/**
 * Whether an end just hangs off its shape's face, rather than holding a pin
 * of a symbol, a row of a table or a place along a lifeline -- which say for
 * themselves where it is and which way it leaves.
 */
const onFace = (end: Endpoint, host: Item | null): host is Item =>
    !!host &&
    !isSymbol(host) &&
    !(end.pin && hasRows(host) && rowNamed(host, end.pin)) &&
    !(typeof end.along === 'number' && shapeOf(host.kind)?.slide);

/**
 * A turn costs a line this much, in board units of length, when its faces
 * are chosen: enough that one corner beats the two of a Z about as long.
 */
const BEND = 60;

/** How long a path is, with each of its turns counted as BEND more. */
const costOf = (path: Point[]) =>
    path
        .slice(1)
        .reduce(
            (sum, point, index) =>
                sum +
                Math.abs(point.x - path[index].x) +
                Math.abs(point.y - path[index].y),
            0,
        ) +
    BEND * Math.max(0, path.length - 2);

/**
 * The faces a connector's ends leave by, where they hang off a face (an end
 * on a pin, a row or a lifeline is placed by that, and is null here, as is
 * an end that floats). A stored side is one somebody chose, so it is kept.
 * Without one an end turns to face the other: of the faces of each shape
 * that look towards the other, the pair an elbow joins by the shortest
 * line with the fewest turns -- straight over a gap, round a corner by one
 * bend -- or, for a curve or a straight line, the nearest pair.
 * Shapes lying over each other face nothing, and an end then takes the face
 * nearest the middle of the other.
 */
export const sidesOf = (
    item: Item,
    byId: Map<string, Item>,
): { from: Side | null; to: Side | null } => {
    if (!item.from || !item.to) {
        return { from: null, to: null };
    }

    const fromHost = hostOf(item.from, byId);
    const toHost = hostOf(item.to, byId);
    const fromBox = boxOfEnd(item.from, fromHost);
    const toBox = boxOfEnd(item.to, toHost);

    const choices = (end: Endpoint, host: Item | null, box: Box, other: Box) =>
        !onFace(end, host)
            ? [null]
            : end.side
              ? [end.side]
              : (() => {
                    const faces = facesTowards(box, other);

                    return faces.length
                        ? faces
                        : [nearestSide(host, centreOfBox(other))];
                })();

    const froms = choices(item.from, fromHost, fromBox, toBox);
    const tos = choices(item.to, toHost, toBox, fromBox);

    if (froms.length === 1 && tos.length === 1) {
        return { from: froms[0], to: tos[0] };
    }

    let best = { from: froms[0], to: tos[0], cost: Infinity };

    for (const from of froms) {
        for (const to of tos) {
            const start =
                from && fromHost
                    ? anchorAt(fromHost, from)
                    : centreOfBox(fromBox);
            const end =
                to && toHost ? anchorAt(toHost, to) : centreOfBox(toBox);
            // A curve or a straight line just takes the nearest faces
            const cost =
                item.routing === 'elbow'
                    ? costOf(elbowPath(start, from, end, to, STUB))
                    : Math.hypot(end.x - start.x, end.y - start.y);

            if (cost < best.cost) {
                best = { from, to, cost };
            }
        }
    }

    return { from: best.from, to: best.to };
};

/** Each connector's faces (sidesOf), by its id, worked out once for a board. */
export type SidesById = Map<string, { from: Side | null; to: Side | null }>;

export const sidesById = (items: Item[], byId: Map<string, Item>): SidesById =>
    new Map(
        items.filter(isConnector).map((item) => [item.id, sidesOf(item, byId)]),
    );

/** The connectors with an end on each item, by the item's id. */
export const attachmentsOf = (items: Item[]): Map<string, Item[]> => {
    const attached = new Map<string, Item[]>();

    for (const item of items) {
        if (!isConnector(item)) {
            continue;
        }

        for (const host of new Set([item.from?.item, item.to?.item])) {
            if (host) {
                attached.set(host, [...(attached.get(host) ?? []), item]);
            }
        }
    }

    return attached;
};

const centreOf = (host: Item) => {
    const box = boundsOf(host);

    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

/** Where the far end of a connector is, seen from `end`. */
const otherEndOf = (
    item: Item,
    end: 'from' | 'to',
    byId: Map<string, Item>,
): { x: number; y: number } => {
    const other = end === 'from' ? item.to : item.from;
    const host = other?.item ? byId.get(other.item) : undefined;

    return host ? centreOf(host) : { x: other?.x ?? 0, y: other?.y ?? 0 };
};

const OPPOSITE: Record<Side, Side> = {
    left: 'right',
    right: 'left',
    top: 'bottom',
    bottom: 'top',
};

/** How far in from a side's corners an end may be put. */
const CORNER = 8;

/**
 * Where along its side an end alone there goes so its line runs straight
 * across a gap: level with the far end, when that is on the face opposite
 * and within reach of this one. Both alone on their faces, they meet in the
 * middle of the stretch the two faces share; the far end spread among
 * others, this one lines up with where it was put. Nothing when the faces
 * do not look at each other, or share no stretch.
 */
const levelWith = (
    item: Item,
    end: 'from' | 'to',
    host: Item,
    side: Side,
    byId: Map<string, Item>,
    attached: Map<string, Item[]>,
    sides?: SidesById,
): Point | null => {
    const far = end === 'from' ? 'to' : 'from';
    const farEnd = item[far];
    const farHost = hostOf(farEnd, byId);
    const farSide = (sides?.get(item.id) ?? sidesOf(item, byId))[far];

    if (
        !farEnd ||
        !farHost ||
        farHost.id === host.id ||
        farSide !== OPPOSITE[side] ||
        !isFlatSide(farHost, farSide)
    ) {
        return null;
    }

    const across = side === 'top' || side === 'bottom' ? 'x' : 'y';
    const reach = (box: Box) =>
        across === 'x'
            ? { low: box.x + CORNER, high: box.x + box.width - CORNER }
            : { low: box.y + CORNER, high: box.y + box.height - CORNER };
    const box = boundsOf(host);
    const mine = reach(box);
    const theirs = reach(boundsOf(farHost));

    // The far face has to lie ahead of this one, a gap between them
    const here = anchorAt(host, side);
    const there = anchorAt(farHost, farSide);

    if (!ahead(here, side, there)) {
        return null;
    }

    const farAlone =
        (attached.get(farHost.id) ?? []).flatMap((other) =>
            (['from', 'to'] as const).filter(
                (which) =>
                    other[which]?.item === farHost.id &&
                    (sides?.get(other.id) ?? sidesOf(other, byId))[which] ===
                        farSide,
            ),
        ).length < 2;

    const at: number = farAlone
        ? (Math.max(mine.low, theirs.low) + Math.min(mine.high, theirs.high)) /
          2
        : anchorFor(item, far, farHost, farSide, byId, attached, sides)[across];

    if (
        at < mine.low ||
        at > mine.high ||
        (farAlone &&
            Math.max(mine.low, theirs.low) > Math.min(mine.high, theirs.high))
    ) {
        return null;
    }

    const length = across === 'x' ? box.width : box.height;
    const start = across === 'x' ? box.x : box.y;

    return anchorAt(host, side, (at - start) / length);
};

/**
 * Where an end meets its shape. Alone on a side, the middle of it; sharing a
 * flat side with other connectors, they are spread evenly along it, in the
 * order their far ends lie, so their lines do not cross and their heads do
 * not land on one another.
 */
const anchorFor = (
    item: Item,
    end: 'from' | 'to',
    host: Item,
    side: Side,
    byId: Map<string, Item>,
    attached?: Map<string, Item[]>,
    sides?: SidesById,
): Point => {
    if (!attached || !isFlatSide(host, side)) {
        return anchorAt(host, side);
    }

    const across = side === 'top' || side === 'bottom' ? 'x' : 'y';
    const sharing = (attached.get(host.id) ?? []).flatMap((other) =>
        (['from', 'to'] as const)
            .filter((which) => other[which]?.item === host.id)
            .filter(
                (which) =>
                    (sides?.get(other.id) ?? sidesOf(other, byId))[which] ===
                    side,
            )
            .map((which) => ({
                key: `${other.id}:${which}`,
                at: otherEndOf(other, which, byId)[across],
            })),
    );

    if (sharing.length < 2) {
        return (
            levelWith(item, end, host, side, byId, attached, sides) ??
            anchorAt(host, side)
        );
    }

    sharing.sort((a, b) => a.at - b.at || a.key.localeCompare(b.key));

    const place = sharing.findIndex(
        (other) => other.key === `${item.id}:${end}`,
    );

    return anchorAt(host, side, (place + 1) / (sharing.length + 1));
};

/**
 * The pin an end is on, when what it hangs off is a symbol: the one it
 * names, or failing that the one nearest the far end of the line.
 */
export const pinFor = (
    end: Endpoint | null,
    host: Item | null,
    facing: { x: number; y: number },
) =>
    host && isSymbol(host)
        ? ((end?.pin ? pinOf(host, end.pin) : undefined) ??
          nearestPin(host, facing))
        : undefined;

/** The edge of a shape an end leaves by when it may only be left or right. */
const edgeFacing = (
    end: Endpoint,
    host: Item,
    facing: { x: number; y: number },
): 'left' | 'right' =>
    end.side === 'left' || end.side === 'right'
        ? end.side
        : facing.x >= host.x + host.width / 2
          ? 'right'
          : 'left';

/**
 * Where an end is held on a shape with a structure of its own: on the row
 * of a table or a class it names, at that row's height, or as far along a
 * lifeline as it was dropped. Either way it leaves by whichever edge faces
 * the far end, unless it was given one.
 */
export const heldFor = (
    end: Endpoint | null,
    host: Item | null,
    facing: { x: number; y: number },
) => {
    if (!end || !host) {
        return undefined;
    }

    if (end.pin && hasRows(host)) {
        const row = rowNamed(host, end.pin);

        if (row) {
            const at = rowAnchor(host, row, edgeFacing(end, host, facing));

            return { name: row.id, x: at.x, y: at.y, side: at.side };
        }
    }

    if (typeof end.along === 'number' && shapeOf(host.kind)?.slide) {
        const side = edgeFacing(end, host, facing);

        return {
            name: '',
            side: side as Side,
            ...anchorAt(host, side, Math.min(1, Math.max(0, end.along))),
        };
    }

    return undefined;
};

/** Where a connector's ends are, which faces they leave by, and what by. */
export type Ends = {
    start: Point;
    end: Point;
    fromSide: Side | null;
    toSide: Side | null;
    fromHost: Item | null;
    toHost: Item | null;
    // An end on a pin: the line is a wire, on the pins' grid
    wire: boolean;
    // An end along a lifeline: a message, drawn straight across
    along: boolean;
};

/**
 * Where a connector's ends meet their shapes and which way they leave them.
 * Nothing for a connector missing an end.
 */
export const endsOf = (
    item: Item,
    byId: Map<string, Item>,
    // Every connector's shapes (attachmentsOf), so ends sharing a side can be
    // spread along it; without it each end takes its side's middle
    attached?: Map<string, Item[]>,
    // Every connector's faces (sidesById), worked out once for a whole board
    sides?: SidesById,
): Ends | null => {
    if (!item.from || !item.to) {
        return null;
    }

    const fromHost = hostOf(item.from, byId);
    const toHost = hostOf(item.to, byId);

    const fromFacing = toHost
        ? centreOf(toHost)
        : { x: item.to.x, y: item.to.y };
    const toFacing = fromHost
        ? centreOf(fromHost)
        : { x: item.from.x, y: item.from.y };

    // An end on a symbol is on one of its pins, and leaves the way the pin
    // points; a junction's pin points nowhere, and is left towards the far end
    // ...and one on a table's row or along a lifeline is held there the same way
    const fromHeld = heldFor(item.from, fromHost, fromFacing);
    const toHeld = heldFor(item.to, toHost, toFacing);
    const fromPin = pinFor(item.from, fromHost, fromFacing) ?? fromHeld;
    const toPin = pinFor(item.to, toHost, toFacing) ?? toHeld;

    // An end with no side of its own turns to face wherever the other end is
    // now, rather than where it was when the line was drawn: drag a shape to
    // the far side and the line comes out of its other face, as it does in
    // every diagram tool. An end somebody put on a particular face stays on it.
    // (An end held on a row or along a lifeline leaves by the edge it is on.)
    const faces = sides?.get(item.id) ?? sidesOf(item, byId);
    const fromSide = fromHeld
        ? fromHeld.side
        : fromPin
          ? (item.from.side ??
            fromPin.side ??
            sideTowards(fromPin, toPin ?? fromFacing))
          : faces.from;
    const toSide = toHeld
        ? toHeld.side
        : toPin
          ? (item.to.side ??
            toPin.side ??
            sideTowards(toPin, fromPin ?? toFacing))
          : faces.to;

    // The point and the side have to come from the same answer, or the line
    // leaves one face while turning as though it left another
    const start = fromPin
        ? { x: fromPin.x, y: fromPin.y }
        : fromHost && fromSide
          ? anchorFor(item, 'from', fromHost, fromSide, byId, attached, sides)
          : { x: item.from.x, y: item.from.y };
    const end = toPin
        ? { x: toPin.x, y: toPin.y }
        : toHost && toSide
          ? anchorFor(item, 'to', toHost, toSide, byId, attached, sides)
          : { x: item.to.x, y: item.to.y };

    return {
        start,
        end,
        fromSide,
        toSide,
        fromHost,
        toHost,
        wire: (!!fromPin && !fromHeld) || (!!toPin && !toHeld),
        along:
            typeof item.from.along === 'number' ||
            typeof item.to.along === 'number',
    };
};
