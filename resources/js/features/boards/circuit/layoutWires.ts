// Wiring a circuit whose parts are down (layoutParts.ts): pins joined along
// level lines with a dot wherever three wires meet, grounds and rails of
// their own for a pin, and pins too far apart joined by name instead.
import {
    attachmentsOf,
    connectorPoints,
} from '@/features/boards/model/connectors';
import { makeItem } from '@/features/boards/model/items';
import type { Endpoint, Item, Side } from '@/features/boards/model/items';
import { LEAD, OPPOSITE } from './layoutParts';
import type { Hold, Placed } from './layoutParts';
import type { Circuit, Net } from './parse';
import { GRID, facing, pinsOf, symbolBox, symbolOf } from './symbols';
import type { SymbolDef } from './symbols';

/** The wires between the parts, and the dots, grounds and rails they need. */
export const wireParts = (
    circuit: Circuit,
    { placed, tracks, inRow, rail }: Placed,
): { wires: Item[]; extras: Item[] } => {
    const extras: Item[] = [];
    const wires: Item[] = [];

    const endOf = (hold: Hold, side: Side | null = null): Endpoint => ({
        item: hold.item.id,
        pin: hold.pin.name,
        side,
        x: hold.pin.x,
        y: hold.pin.y,
    });

    // The name the next wire is to carry: a wire's label names its net
    let naming = '';

    const wire = (from: Endpoint, to: Endpoint) => {
        wires.push({
            ...makeItem('arrow', 0, 0),
            x: 0,
            y: 0,
            from,
            to,
            text: naming,
            startHead: 'none',
            endHead: 'none',
        });
        naming = '';
    };

    /** A symbol that is part of the wiring: a dot, a ground, a rail. */
    const extra = (
        symbol: SymbolDef,
        side: Side,
        at: { x: number; y: number },
        text = '',
    ): Hold => {
        const item: Item = {
            ...makeItem('symbol', 0, 0, { symbol: symbol.id }),
            ...facing(symbol, symbol.pins[0].name, side, at),
            text,
        };

        extras.push(item);

        return { item, pin: pinsOf(item)[0] };
    };

    const dot = symbolOf('junction')!;
    const earth = symbolOf('ground')!;
    const supply = symbolOf('power')!;
    const tag = symbolOf('label')!;

    const AWAY: Record<Side, { x: number; y: number }> = {
        top: { x: 0, y: -1 },
        bottom: { x: 0, y: 1 },
        left: { x: -1, y: 0 },
        right: { x: 1, y: 0 },
    };

    /** A symbol straight out from a pin, a grid step away, facing it. */
    const inLine = (hold: Hold, symbol: SymbolDef, name = '') => {
        const side = hold.pin.side ?? 'right';

        wire(
            endOf(hold),
            endOf(
                extra(
                    symbol,
                    OPPOSITE[side],
                    {
                        x: hold.pin.x + AWAY[side].x * GRID,
                        y: hold.pin.y + AWAY[side].y * GRID,
                    },
                    name,
                ),
            ),
        );
    };

    /** A ground or a rail of its own for one pin, a short wire away. */
    const capped = (hold: Hold, symbol: SymbolDef, name = '') => {
        const { pin } = hold;

        // Among a module's rows of pins there is only room straight out
        if (
            inRow.has(hold.item.id) &&
            pin.side !== 'top' &&
            pin.side !== 'bottom'
        ) {
            inLine(hold, symbol, name);

            return;
        }

        const up = symbol === supply;
        const away = up ? -GRID : GRID;
        const straight = pin.side === (up ? 'top' : 'bottom');
        const x =
            pin.side === 'left'
                ? pin.x - LEAD
                : straight
                  ? pin.x
                  : pin.x + LEAD;

        wire(
            endOf(hold),
            endOf(
                extra(
                    symbol,
                    up ? 'bottom' : 'top',
                    { x, y: pin.y + away },
                    name,
                ),
            ),
        );
    };

    // The names nets are given where they are joined by name, not by wire:
    // none may be one a net in the text already goes by
    const tags = new Map<string, Net>(
        circuit.nets
            .filter((net) => net.named)
            .map((net) => [net.name.toLowerCase(), net]),
    );

    const tagFor = (net: Net, first: Hold): string => {
        // A board's pin is known by its own name; anything else by its part's
        const wanted = net.named
            ? net.name
            : symbolOf(first.item.symbol)?.module
              ? first.pin.name
              : first.item.text.split('\n')[0] || first.pin.name;
        let name = wanted;

        for (
            let count = 2;
            tags.has(name.toLowerCase()) &&
            tags.get(name.toLowerCase()) !== net;
            count++
        ) {
            name = `${wanted}_${count}`;
        }

        tags.set(name.toLowerCase(), net);

        return name;
    };

    /**
     * Joins pins along a level line: each comes to the line by the shortest
     * way, a dot goes wherever three wires meet, and where only two do they
     * are simply one wire turning a corner.
     */
    // The upright runs wires have taken, so that two nets are never drawn
    // one on top of the other and read as joined
    const lanes: { x: number; top: number; bottom: number; net: Net | null }[] =
        [];
    let routing: Net | null = null;

    /** The nearest x from `x`, stepping `step`, no other net runs up at. */
    const lane = (x: number, step: number, from: number, to: number) => {
        const top = Math.min(from, to);
        const bottom = Math.max(from, to);
        const busy = (at: number) =>
            lanes.some(
                (each) =>
                    each.x === at &&
                    each.net !== routing &&
                    each.top <= bottom &&
                    each.bottom >= top,
            );

        for (let tries = 0; step && tries < 8 && busy(x); tries++) {
            x += step;
        }

        lanes.push({ x, top, bottom, net: routing });

        return x;
    };

    const trunk = (holds: Hold[], y: number, earthed = false) => {
        type Node = {
            x: number;
            on: Hold | null;
            drops: Hold[];
            earth: boolean;
        };

        const nodes = new Map<number, Node>();
        const nodeAt = (x: number) => {
            if (!nodes.has(x)) {
                nodes.set(x, { x, on: null, drops: [], earth: false });
            }

            return nodes.get(x)!;
        };

        for (const hold of holds) {
            const { pin } = hold;
            const level = pin.side !== 'top' && pin.side !== 'bottom';

            if (level && pin.y === y && !nodes.get(pin.x)?.on) {
                nodeAt(pin.x).on = hold;
            } else {
                // Out from the pin a step, then up or down to the line
                const step =
                    pin.side === 'left'
                        ? -GRID
                        : pin.side === 'right'
                          ? GRID
                          : 0;

                nodeAt(lane(pin.x + step, step, pin.y, y)).drops.push(hold);
            }
        }

        const line = [...nodes.values()].sort((a, b) => a.x - b.x);

        if (earthed) {
            (line.find((node) => !node.on) ?? line[0]).earth = true;
        }

        // What each spot on the line is joined to its neighbours by: a pin
        // of its own, or the dot put there
        const ends = line.map(
            (node, index): { hold: Hold; dot: boolean } | null => {
                // A pin and something else at one spot: the dot goes on the pin
                if (node.on && (node.drops.length || node.earth)) {
                    node.drops.push(node.on);
                    node.on = null;
                }

                if (node.on) {
                    return { hold: node.on, dot: false };
                }

                const neighbours =
                    (index > 0 ? 1 : 0) + (index < line.length - 1 ? 1 : 0);
                const meeting =
                    node.drops.length + (node.earth ? 1 : 0) + neighbours;

                if (meeting < 3) {
                    // Two pins and nothing else: they are joined to each other
                    if (!neighbours) {
                        const [first, second] = [
                            ...node.drops,
                            ...(node.earth
                                ? [
                                      extra(earth, 'top', {
                                          x: node.x,
                                          y: y + GRID,
                                      }),
                                  ]
                                : []),
                        ];

                        if (first && second) {
                            wire(endOf(first), endOf(second));
                        }

                        return null;
                    }

                    // One pin and one neighbour: the wire just turns a corner
                    return { hold: node.drops[0], dot: false };
                }

                const join = extra(dot, 'top', { x: node.x, y });

                for (const hold of node.drops) {
                    // A pin that is itself where the dot is, is met head on
                    const side =
                        hold.pin.y === y
                            ? OPPOSITE[hold.pin.side ?? 'right']
                            : hold.pin.y < y
                              ? 'top'
                              : 'bottom';

                    wire(endOf(hold), endOf(join, side));
                }

                if (node.earth) {
                    wire(
                        endOf(join, 'bottom'),
                        endOf(extra(earth, 'top', { x: node.x, y: y + GRID })),
                    );
                }

                return { hold: join, dot: true };
            },
        );

        for (let index = 0; index < ends.length - 1; index++) {
            const from = ends[index];
            const to = ends[index + 1];

            if (from && to) {
                wire(
                    endOf(from.hold, from.dot ? 'right' : null),
                    endOf(to.hold, to.dot ? 'left' : null),
                );
            }
        }
    };

    /**
     * Joins a net's pins by name rather than by wire. What lies in line with
     * `first` is still wired to it, and that wire carries the name; every
     * other pin is given a label reading the same.
     */
    const named = (net: Net, holds: Hold[], first: Hold, boards: boolean) => {
        const name = tagFor(net, first);
        const before = { wires: wires.length, extras: extras.length };

        /** Wires these along the line, the wire carrying the name. */
        const drawn = (line: Hold[]) => {
            wires.length = before.wires;
            extras.length = before.extras;
            naming = line.length > 1 ? name : '';

            if (line.length === 2) {
                wire(endOf(line[0]), endOf(line[1]));
            } else if (line.length > 2) {
                trunk(line, first.pin.y);
            }

            naming = '';

            return !throughParts(wires.slice(before.wires));
        };

        // Nearest first, each pin in line is wired in if no part is in the
        // way of the wire to it
        const line = [first];
        const inLineWith = holds
            .filter(
                (hold) =>
                    hold !== first &&
                    hold.pin.y === first.pin.y &&
                    !(boards && symbolOf(hold.item.symbol)?.module) &&
                    hold.pin.side !== 'top' &&
                    hold.pin.side !== 'bottom',
            )
            .sort(
                (a, b) =>
                    Math.abs(a.pin.x - first.pin.x) -
                    Math.abs(b.pin.x - first.pin.x),
            );

        for (const hold of inLineWith) {
            if (drawn([...line, hold])) {
                line.push(hold);
            }
        }

        drawn(line);
        holds
            .filter((hold) => line.length < 2 || !line.includes(hold))
            .forEach((hold) => inLine(hold, tag, name));
    };

    /** Whether any of these wires, as it will be drawn, crosses a part. */
    const throughParts = (drawn: Item[]): boolean => {
        const bodies = [...placed.values()].map((each) => symbolBox(each.item));
        const all = [
            ...[...placed.values()].map((each) => each.item),
            ...extras,
            ...drawn,
        ];
        const byId = new Map(all.map((item) => [item.id, item]));
        const attached = attachmentsOf(all);

        return drawn.some((line) => {
            const path = connectorPoints(line, byId, attached);

            for (let index = 0; index + 3 < path.length; index += 2) {
                const [x1, y1, x2, y2] = path.slice(index, index + 4);

                // A wire may touch a part at its pin, on its edge; inside
                // its box it has no business
                const inside = bodies.some(
                    (box) =>
                        Math.max(x1, x2) > box.x + 2 &&
                        Math.min(x1, x2) < box.x + box.width - 2 &&
                        Math.max(y1, y2) > box.y + 2 &&
                        Math.min(y1, y2) < box.y + box.height - 2,
                );

                if (inside) {
                    return true;
                }
            }

            return false;
        });
    };

    for (const net of circuit.nets) {
        const holds: Hold[] = net.pins.flatMap((ref) => {
            const item = placed.get(ref.part)?.item;
            const pin = item
                ? pinsOf(item).find((each) => each.name === ref.pin)
                : undefined;

            return item && pin ? [{ item, pin }] : [];
        });

        routing = net;

        if (net.kind === 'power') {
            holds.forEach((hold) => capped(hold, supply, net.name));

            continue;
        }

        const hanging = holds.filter((hold) => hold.pin.side === 'bottom');
        const floor = Math.max(...hanging.map((hold) => hold.pin.y)) + LEAD;

        if (net.kind === 'ground') {
            // The pins that hang down share the way back, and one ground;
            // any other is given a ground of its own
            const shared = net === rail && hanging.length >= 2 ? hanging : [];

            if (shared.length) {
                trunk(shared, floor, true);
            }

            holds
                .filter((hold) => !shared.includes(hold))
                .forEach((hold) => capped(hold, earth));

            continue;
        }

        const level =
            net === rail && hanging.length
                ? floor
                : (tracks.get(net)?.y ?? holds[0]?.pin.y ?? 0);

        // Pins of two boards, or two of one board's that are not in line,
        // are not joined by a wire run between the rows: each is given the
        // net's name instead, and the name is the join. Whatever lies on the
        // net's own line is still wired along it, and that wire carries the
        // name.
        const onModules = holds.filter(
            (hold) => symbolOf(hold.item.symbol)?.module,
        );
        const apart =
            new Set(onModules.map((hold) => hold.item.id)).size > 1 ||
            (onModules.length > 1 &&
                onModules.some((hold) => hold.pin.y !== level));

        if (apart) {
            named(net, holds, onModules[0], true);

            continue;
        }

        // Wired the plain way -- unless that runs a wire through a part,
        // which reads as joined to it: then the pins are joined by name too
        const before = { wires: wires.length, extras: extras.length };

        if (holds.length === 2) {
            wire(endOf(holds[0]), endOf(holds[1]));
        } else if (holds.length > 2) {
            trunk(holds, level);
        }

        if (throughParts(wires.slice(before.wires))) {
            wires.length = before.wires;
            extras.length = before.extras;
            named(
                net,
                holds,
                holds.find((hold) => hold.pin.side === 'right') ?? holds[0],
                false,
            );
        }
    }

    return { wires, extras };
};
