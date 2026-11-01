// Where each part of a circuit laid out from text goes (layout.ts): the
// source stood on the left, parts in series running to the right along a
// line, anything that goes to ground hanging down from it. A board goes
// first, the parts on its pins along its rows, other boards down a column
// beside it.
import { makeItem } from '@/features/boards/model/items';
import type { Item, Side } from '@/features/boards/model/items';
import type { Circuit, Net, Part } from './parse';
import {
    GRID,
    facing,
    labelBounds,
    pinsOf,
    symbolBox,
    symbolLabels,
    withWords,
} from './symbols';
import type { Pin, PinDef } from './symbols';

/** The wire between a part and whatever it is joined to. */
export const LEAD = GRID * 2;
/** How far apart parts drawn one above another are. */
const ROW = GRID * 4;
/**
 * The room kept beside a module's pins, for the names, rails and grounds
 * written against them: what hangs off one of its pins starts beyond it.
 */
const BESIDE = GRID * 6;
// The room a ground or a rail drawn in line with a pin takes, with its name
const CAP = GRID * 4;

export const OPPOSITE: Record<Side, Side> = {
    top: 'bottom',
    bottom: 'top',
    left: 'right',
    right: 'left',
};

type Box = { x: number; y: number; width: number; height: number };

/** One pin of something already on the drawing. */
export type Hold = { item: Item; pin: Pin };

/**
 * A net's line across the drawing: parts hang off it and stand on it, one
 * after another to the right, and the part that carries on from it starts
 * where they end.
 */
type Track = {
    y: number;
    left: number;
    right: number;
    // Which way it grows: away from the pin it starts at
    dir: 1 | -1;
    // How far from its end the first part along it starts
    lead: number;
    // Where the next part to hang off it is tried first
    next: number;
    // How many parts carry on along it, and where the first one starts
    along: number;
    alongAt: number;
    // One of a module's rows of pins, or a line carried on from one: the
    // rows are 20 apart, so everything on it is kept in line
    row: boolean;
};

/** How a part sits against the net it is reached by. */
type Stance = 'below' | 'above' | 'block' | 'along' | 'back' | 'end';

const ORDER: Stance[] = ['below', 'above', 'block', 'along', 'back', 'end'];

const overlap = (a: Box, b: Box) =>
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y;

const key = (part: string, pin: string) => `${part}.${pin}`;

/** What the parts' places give the wiring. */
export type Placed = {
    // Each part, by its name, and the item it was put down as
    placed: Map<string, { part: Part; item: Item }>;
    // The line each net was laid out along
    tracks: Map<Net, Track>;
    // Parts on a module's row of pins, whose rails and grounds go in line
    inRow: Set<string>;
    // The way back to the source, when it is drawn along the bottom
    rail: Net | null;
};

/** Every part of the circuit put down where it belongs, not yet wired. */
export const placeParts = (
    circuit: Circuit,
    // What will be written under each part besides its own words, by the
    // part's name: room is left for it
    notes: Map<string, string>,
): Placed => {
    const netAt = new Map<string, Net>();

    for (const net of circuit.nets) {
        for (const pin of net.pins) {
            netAt.set(key(pin.part, pin.pin), net);
        }
    }

    const netOf = (part: Part, pin: PinDef) =>
        netAt.get(key(part.name, pin.name));

    // The way back to the source runs along the bottom: the ground, or in
    // a circuit drawn without one, whatever the source's negative end is on
    const source = circuit.parts.find((part) => part.symbol.source);
    const back =
        circuit.nets.find((net) => net.kind === 'ground') ??
        (source ? netOf(source, source.symbol.pins[0]) : undefined);
    const rail = back && back.pins.length >= 2 ? back : null;

    /** A net parts are laid out along, rather than one drawn as a rail. */
    const tracked = (net: Net | undefined): net is Net =>
        !!net && net.kind === 'wire' && net !== rail;

    const placed = new Map<string, { part: Part; item: Item }>();
    const taken: Box[] = [];
    const tracks = new Map<Net, Track>();
    const queue: Net[] = [];
    // Modules met while following a net: put down afterwards, in a column
    const later: Part[] = [];
    // Parts on a module's row of pins, whose rails and grounds go in line
    const inRow = new Set<string>();

    const drafted = (
        part: Part,
        pin: PinDef,
        side: Side,
        at: { x: number; y: number },
    ): Item => ({
        ...makeItem('symbol', 0, 0, { symbol: part.symbol.id }),
        ...facing(part.symbol, pin.name, side, at),
        text: part.symbol.prefix ? withWords(part.name, part.value) : part.name,
    });

    const noteOn = (item: Item) => {
        const note = notes.get(item.text.split('\n')[0]);

        return note ? [note] : [];
    };

    /**
     * The room a ground or a rail takes straight out from a pin, for a part
     * on a module's row of pins: there it is drawn in line (inLine), where
     * the part on the next row would otherwise be.
     */
    const caps = (part: Part, item: Item): Box[] =>
        pinsOf(item).flatMap((pin) => {
            const net = netAt.get(key(part.name, pin.name));

            if (
                !net ||
                tracked(net) ||
                (pin.side !== 'left' && pin.side !== 'right')
            ) {
                return [];
            }

            return [
                {
                    x: pin.side === 'left' ? pin.x - CAP : pin.x,
                    y: pin.y - GRID,
                    width: CAP,
                    height: GRID * 2,
                },
            ];
        });

    /** What a part covers: itself, with a little air, and its words. */
    const footprint = (item: Item, part?: Part, row = false): Box[] => {
        const box = symbolBox(item);

        return [
            {
                x: box.x - GRID / 2,
                y: box.y,
                width: box.width + GRID,
                height: box.height,
            },
            ...symbolLabels(item, noteOn(item)).map(labelBounds),
            ...(part && row && !part.symbol.module ? caps(part, item) : []),
        ];
    };

    const clear = (item: Item, part: Part, row: boolean) =>
        footprint(item, part, row).every((box) =>
            taken.every((other) => !overlap(box, other)),
        );

    const trackFrom = (pin: Pin, module: boolean, row: boolean): Track => {
        const y =
            pin.side === 'top'
                ? pin.y - LEAD
                : pin.side === 'bottom'
                  ? pin.y + LEAD
                  : pin.y;
        const dir = pin.side === 'left' ? -1 : 1;
        const lead = module ? BESIDE : LEAD;

        return {
            y,
            left: pin.x,
            right: pin.x,
            dir,
            lead,
            // A pin on the line itself leaves no room at its own tip
            next: y === pin.y ? pin.x + dir * lead : pin.x,
            along: 0,
            alongAt: pin.x,
            row,
        };
    };

    const put = (part: Part, item: Item, row = false) => {
        const module = !!part.symbol.module;

        placed.set(part.name, { part, item });
        taken.push(...footprint(item, part, row));

        if (module || row) {
            inRow.add(item.id);
        }

        // Beside a module's pins is kept for what is written against them
        if (module) {
            const box = symbolBox(item);
            const sides = new Set(pinsOf(item).map((pin) => pin.side));

            for (const side of ['left', 'right'] as const) {
                if (sides.has(side)) {
                    taken.push({
                        x:
                            side === 'left'
                                ? box.x - BESIDE + GRID
                                : box.x + box.width,
                        y: box.y,
                        width: BESIDE - GRID,
                        height: box.height,
                    });
                }
            }
        }

        // Every net it reaches for the first time starts from that pin
        for (const pin of pinsOf(item)) {
            const net = netAt.get(key(part.name, pin.name));

            if (tracked(net) && !tracks.has(net)) {
                tracks.set(net, trackFrom(pin, module, module || row));
                queue.push(net);
            }
        }
    };

    /**
     * Puts a part down with one pin at a point, facing a way -- or as near
     * as there is room, a grid step at a time in the direction given.
     */
    const settle = (
        part: Part,
        pin: PinDef,
        side: Side,
        at: { x: number; y: number },
        step: { x: number; y: number },
        row = false,
    ): Item => {
        let item = drafted(part, pin, side, at);

        for (let tries = 0; tries < 400 && !clear(item, part, row); tries++) {
            at = { x: at.x + step.x, y: at.y + step.y };
            item = drafted(part, pin, side, at);
        }

        put(part, item, row);

        return item;
    };

    const stanceOf = (part: Part, pin: PinDef): Stance => {
        const pins = part.symbol.pins;

        if (pins.length === 1) {
            return 'end';
        }

        if (pins.length !== 2 || !pin.side) {
            return 'block';
        }

        if (part.turn) {
            // The way it runs is the way its second pin faces
            const mine = pin === pins[1] ? part.turn : OPPOSITE[part.turn];

            return mine === 'top'
                ? 'below'
                : mine === 'bottom'
                  ? 'above'
                  : mine === 'left'
                    ? 'along'
                    : 'back';
        }

        // A source stands with its positive end up
        if (part.symbol.source) {
            return pin === pins[1] ? 'below' : 'above';
        }

        const far = netOf(part, pin === pins[0] ? pins[1] : pins[0]);

        if (far && (far === rail || far.kind === 'ground')) {
            return 'below';
        }

        return far?.kind === 'power' ? 'above' : 'along';
    };

    /** A part hung under a net's line, or stood on it. */
    const tap = (track: Track, part: Part, pin: PinDef, side: Side) => {
        const item = settle(
            part,
            pin,
            side,
            { x: track.next, y: track.y + (side === 'top' ? LEAD : -LEAD) },
            { x: track.dir * GRID, y: 0 },
        );
        const at = pinsOf(item).find((each) => each.name === pin.name)!;

        track.next = at.x + track.dir * LEAD;
        track.lead = LEAD;
        track.left = Math.min(track.left, at.x);
        track.right = Math.max(track.right, at.x);
    };

    /**
     * A part carrying on along the line, the way the line grows -- or, for
     * one that has to face the other way, back from where the line began. A
     * second one going the same way is drawn above the first.
     */
    const along = (track: Track, part: Part, pin: PinDef, back = false) => {
        const dir = back ? -track.dir : track.dir;
        // The pin it is reached by looks back at the line
        const side = dir === 1 ? 'left' : 'right';
        const end = dir === 1 ? track.right : track.left;

        // A part with several pins on the side it is reached by -- a gate's
        // inputs -- is stood off a step for each, so the wires to them
        // can come up one beside another
        const crowd = part.symbol.module
            ? 0
            : part.symbol.pins.filter((each) => each.side === pin.side).length -
              1;

        if (back || track.along++ === 0) {
            const item = settle(
                part,
                pin,
                side,
                {
                    x: end + dir * ((back ? LEAD : track.lead) + crowd * GRID),
                    y: track.y,
                },
                { x: dir * GRID, y: 0 },
                track.row,
            );
            const at = pinsOf(item).find((each) => each.name === pin.name)!;

            if (back) {
                track.left = Math.min(track.left, at.x);
                track.right = Math.max(track.right, at.x);
            } else {
                track.alongAt = at.x;
            }

            return;
        }

        settle(
            part,
            pin,
            side,
            { x: track.alongAt, y: track.y - ROW * (track.along - 1) },
            { x: 0, y: -ROW },
            track.row,
        );
    };

    const follow = (net: Net) => {
        const track = tracks.get(net)!;

        const waiting = circuit.parts
            .filter((part) => !placed.has(part.name))
            .flatMap((part) => {
                const pin = part.symbol.pins.find(
                    (each) => netOf(part, each) === net,
                );

                return pin ? [{ part, pin, stance: stanceOf(part, pin) }] : [];
            })
            .sort((a, b) => ORDER.indexOf(a.stance) - ORDER.indexOf(b.stance));

        for (const { part, pin, stance } of waiting) {
            // A part with a pin on two of these nets is put down by the first
            if (placed.has(part.name)) {
                continue;
            }

            // Another board or sensor is not squeezed in here: it gets a
            // place of its own once this one's parts are down
            if (part.symbol.module) {
                if (!later.includes(part)) {
                    later.push(part);
                }

                continue;
            }

            // A transistor, an op-amp: drawn as it is, by the pin reached
            let side: Stance =
                stance !== 'block'
                    ? stance
                    : pin.side === 'top'
                      ? 'below'
                      : pin.side === 'bottom'
                        ? 'above'
                        : (pin.side === 'right') === (track.dir === 1)
                          ? 'back'
                          : 'along';

            // On a module's row there is no room above or below: a part
            // that would hang from the line lies along it instead
            if (track.row && (side === 'below' || side === 'above')) {
                side = 'along';
            }

            switch (side) {
                case 'below':
                    tap(track, part, pin, 'top');
                    break;
                case 'above':
                    tap(track, part, pin, 'bottom');
                    break;
                case 'back':
                    along(track, part, pin, true);
                    break;
                case 'end':
                    // A terminal ends the line, unless the line carries on
                    if (track.along && !track.row) {
                        tap(track, part, pin, 'bottom');
                    } else {
                        along(track, part, pin);
                    }

                    break;
                default:
                    along(track, part, pin);
            }
        }
    };

    /** The first part of a drawing, or of a piece of one joined to nothing yet. */
    const begin = (part: Part, at: { x: number; y: number }) => {
        const pins = part.symbol.pins;
        const step = { x: GRID, y: 0 };
        const down = { x: at.x, y: at.y + LEAD };

        if (pins.length === 1) {
            return settle(part, pins[0], 'right', at, step);
        }

        if (pins.length !== 2 || !pins[0].side) {
            return settle(part, pins[0], pins[0].side ?? 'left', at, step);
        }

        if (part.turn) {
            return settle(part, pins[1], part.turn, at, step);
        }

        if (part.symbol.source) {
            return settle(part, pins[1], 'top', down, step);
        }

        // Between a net and the ground, it stands on end with the net on top
        const [first, second] = pins.map((pin) => netOf(part, pin));
        const low = (net: Net | undefined) =>
            !!net && (net === rail || net.kind === 'ground');

        if (low(second) || first?.kind === 'power') {
            return settle(part, pins[0], 'top', down, step);
        }

        if (low(first) || second?.kind === 'power') {
            return settle(part, pins[1], 'top', down, step);
        }

        return settle(part, pins[0], 'left', at, step);
    };

    const drain = () => {
        while (queue.length) {
            follow(queue.shift()!);
        }
    };

    const edge = () =>
        Math.ceil(Math.max(...taken.map((box) => box.x + box.width)) / GRID) *
        GRID;

    let origin = { x: 0, y: 0 };

    for (;;) {
        // A board first, the one with the most pins: everything else hangs
        // off its rows. Failing one, a source: a drawing reads from where
        // the power comes in
        const waiting = circuit.parts.filter((part) => !placed.has(part.name));
        const next =
            waiting
                .filter((part) => part.symbol.module)
                .sort(
                    (a, b) => b.symbol.pins.length - a.symbol.pins.length,
                )[0] ??
            waiting.find((part) => part.symbol.source) ??
            waiting[0];

        if (!next) {
            break;
        }

        begin(next, origin);
        drain();

        // The other boards and sensors it is joined to, down a column to
        // its right with room beside their pins, each with its own parts
        let column: { x: number; y: number } | null = null;

        while (later.length) {
            const part = later.shift()!;

            if (placed.has(part.name)) {
                continue;
            }

            column ??= {
                x: edge() + BESIDE + LEAD,
                y:
                    Math.ceil(Math.min(...taken.map((box) => box.y)) / GRID) *
                        GRID +
                    LEAD,
            };

            const item = settle(
                part,
                part.symbol.pins[0],
                part.symbol.pins[0].side ?? 'left',
                {
                    x: column.x,
                    y: column.y + part.symbol.pins[0].y,
                },
                { x: 0, y: GRID },
            );
            const box = symbolBox(item);

            // Room under it for the next one's name and value
            column = { x: column.x, y: box.y + box.height + LEAD * 2 };
            drain();
        }

        // Whatever is joined to none of that starts again, further along
        origin = { x: edge() + BESIDE + LEAD * 2, y: 0 };
    }

    return { placed, tracks, inRow, rail };
};
