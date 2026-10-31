// A breadboard as steps to build it by, at a real bench: the board, then each
// part with the holes its legs go in, then the wires -- signals, then ground,
// then the supply -- and the battery last of all. And a breadboard checked
// against the diagram it should be, said as what is missing and what is
// joined that shouldn't be.
import { parseCircuit } from '@/features/boards/circuit/parse';
import { pinsOf, symbolOf, wordsOf } from '@/features/boards/circuit/symbols';
import { JUMPER_COLOURS } from '@/features/boards/model/connectors';
import { isConnector } from '@/features/boards/model/items';
import type { Endpoint, Item } from '@/features/boards/model/items';
import { diagramOf } from './toDiagram';

export type GuideStep = {
    text: string;
    // What to light up on the board for it: items, and holes by name
    items: string[];
    holes: string[];
};

const COLOUR_NAMES: Record<string, string> = Object.fromEntries(
    JUMPER_COLOURS.map((colour, at) => [
        colour,
        ['red', 'black', 'orange', 'yellow', 'green', 'blue', 'violet', 'grey'][
            at
        ],
    ]),
);

const RAILS: Record<string, string> = {
    tp: 'the top + rail',
    tn: 'the top − rail',
    bp: 'the bottom + rail',
    bn: 'the bottom − rail',
};

/** A label as words in a sentence: "Resistor" is a resistor, "DC motor" stays. */
const inWords = (label: string) =>
    /^[A-Z][a-z]/.test(label) ? label[0].toLowerCase() + label.slice(1) : label;

/** What a part is, said as a person would: "R1, a 220 Ω resistor". */
const called = (item: Item) => {
    const symbol = symbolOf(item.symbol)!;
    const { name, value } = wordsOf(item);

    if (symbol.sim === 'arduino') {
        return `${name}, the Arduino Uno`;
    }

    if (symbol.role === 'breadboard') {
        return /full/i.test(symbol.label)
            ? 'a full breadboard'
            : 'a half breadboard';
    }

    const what = inWords(symbol.label.replace(/\s*\(.*\)$/, ''));
    // A value the label says already -- a TIP120's, a battery's -- once
    const said =
        value &&
        !what.toLowerCase().includes(value.toLowerCase().replace(/\s/g, ''))
            ? `${value} ${what}`
            : what;

    return `${name}, ${/^[aeiouAEIOU]|^LED/.test(said) ? 'an' : 'a'} ${said}`;
};

/** A part's leg, said by what it is for: "the + lead", "the base". */
export const legName = (sim: string | undefined, pin: string): string => {
    switch (sim) {
        case 'battery':
        case 'vsource':
            return pin === '+' ? 'the + lead' : 'the − lead';
        case 'led':
            return pin === 'a' ? 'the long leg (+)' : 'the short leg (−)';
        case 'diode':
            return pin === 'a' ? 'the plain end' : 'the striped end';
        case 'npn':
            return (
                { b: 'the base', c: 'the collector', e: 'the emitter' }[pin] ??
                pin
            );
        case 'pot':
            return pin === 'w' ? 'the middle leg (wiper)' : `leg ${pin}`;
        case 'motor':
            return `lead ${pin}`;
        case 'ac':
            return pin === 'l' ? 'the red lead' : 'the black lead';
        case 'arduino':
            return /^GND\d*$/.test(pin) ? 'GND' : pin;
        default:
            return /^\d+$/.test(pin) ? `leg ${pin}` : pin;
    }
};

/** A part's legs, said by what each is for, in the holes they go in. */
const legsOf = (item: Item, holeOf: (pin: string) => string | null) => {
    const sim = symbolOf(item.symbol)?.sim;
    const at = (pin: string) => holeOf(pin) ?? '?';

    switch (sim) {
        case 'led':
            return `its long leg (+) in ${at('a')}, its short leg in ${at('k')}`;
        case 'diode':
            return `${at('a')} to ${at('k')}, its stripe towards ${at('k')}`;
        case 'npn':
            return `its base in ${at('b')}, collector in ${at('c')} and emitter in ${at('e')}${
                item.symbol === 'bb_tip120'
                    ? ', its printed face towards you'
                    : ', its flat face towards you'
            }`;
        case 'pot':
            return `its middle leg (the wiper) in ${at('w')}, the others in ${at('1')} and ${at('2')}`;
        case 'switch':
            return `its legs in ${at('1')}, ${at('c')} and ${at('2')}`;
        case 'button':
            return `across the gap, its legs in ${at('1')}, ${at('1b')}, ${at('2')} and ${at('2b')}`;
        default:
            return `in ${pinsOf(item)
                .map((pin) => at(pin.name))
                .join(' and ')}`;
    }
};

/** The steps to build what is on these items, in the order to build it. */
export const guideSteps = (items: Item[]): GuideStep[] => {
    const shown = items.filter((item) => !item.hidden);
    const byId = new Map(shown.map((item) => [item.id, item]));
    const boards = shown.filter(
        (item) => symbolOf(item.symbol)?.role === 'breadboard',
    );
    // Every hole of every breadboard, by where it is
    const holes = new Map<string, { board: Item; name: string }>();

    for (const board of boards) {
        for (const pin of pinsOf(board)) {
            holes.set(`${Math.round(pin.x)},${Math.round(pin.y)}`, {
                board,
                name: pin.name,
            });
        }
    }

    const holeUnder = (item: Item, pin: string) => {
        const leg = pinsOf(item).find((each) => each.name === pin);

        return leg
            ? (holes.get(`${Math.round(leg.x)},${Math.round(leg.y)}`)?.name ??
                  null)
            : null;
    };
    const parts = shown.filter((item) => {
        const symbol = symbolOf(item.symbol);

        return !!symbol?.real && symbol.role !== 'breadboard';
    });
    const inBoard = parts.filter((item) =>
        pinsOf(item).some((pin) => holeUnder(item, pin.name)),
    );
    const beside = parts.filter((item) => !inBoard.includes(item));
    const batteries = beside.filter(
        (item) => symbolOf(item.symbol)?.sim === 'battery',
    );
    const steps: GuideStep[] = [];

    for (const board of boards) {
        steps.push({
            text: `Start with ${called(board)}. Down each column its five holes are joined, and along each edge its rails are.`,
            items: [board.id],
            holes: [],
        });
    }

    for (const item of beside.filter((each) => !batteries.includes(each))) {
        steps.push({
            text: `Put ${called(item)}, beside the breadboard${
                symbolOf(item.symbol)?.sim === 'arduino'
                    ? ', not plugged in yet'
                    : ''
            }.`,
            items: [item.id],
            holes: [],
        });
    }

    for (const item of inBoard) {
        const legs = pinsOf(item)
            .map((pin) => holeUnder(item, pin.name))
            .filter((hole): hole is string => !!hole);

        steps.push({
            text: `Push ${called(item)}, into the breadboard: ${legsOf(item, (pin) => holeUnder(item, pin))}.`,
            items: [item.id],
            holes: legs,
        });
    }

    // An end of a wire, said: a hole, a rail, or a part's pin
    const endOf = (end: Endpoint | null) => {
        const host = end?.item ? byId.get(end.item) : undefined;

        if (!host || !end?.pin) {
            return { words: 'somewhere', hole: null as string | null };
        }

        if (symbolOf(host.symbol)?.role === 'breadboard') {
            const rail = /^(tp|tn|bp|bn)\d+$/.exec(end.pin)?.[1];

            return {
                words: rail ? `${RAILS[rail]} (${end.pin})` : end.pin,
                hole: end.pin,
            };
        }

        return {
            words: `${wordsOf(host).name}'s ${legName(symbolOf(host.symbol)?.sim, end.pin).replace(/^the /, '')}`,
            hole: null,
        };
    };

    const wires = shown.filter(
        (item) =>
            isConnector(item) &&
            [item.from, item.to].some(
                (end) =>
                    !!end?.item && !!symbolOf(byId.get(end.item)?.symbol)?.real,
            ),
    );
    const touches = (wire: Item, ids: Item[]) =>
        [wire.from, wire.to].some((end) =>
            ids.some((each) => each.id === end?.item),
        );
    const onRail = (wire: Item, rails: RegExp) =>
        [wire.from, wire.to].some((end) => rails.test(end?.pin ?? ''));
    // Signals first; then ground; then the supply; the battery's own last
    const order = (wire: Item) =>
        touches(wire, batteries)
            ? 3
            : onRail(wire, /^(tp|bp)\d+$/) ||
                [wire.from, wire.to].some((end) =>
                    ['5V', '3V3', 'VIN', '12V'].includes(end?.pin ?? ''),
                )
              ? 2
              : onRail(wire, /^(tn|bn)\d+$/) ||
                  [wire.from, wire.to].some((end) =>
                      /^GND\d*$/.test(end?.pin ?? ''),
                  )
                ? 1
                : 0;

    const said = [...wires].sort((a, b) => order(a) - order(b));
    let checked = false;

    for (const wire of said) {
        // Before the battery's own wires, one look over everything
        if (order(wire) === 3 && !checked) {
            checked = true;
            steps.push({
                text: `Before the battery: check every leg and wire against the picture -- an LED's long leg, a diode's stripe, a transistor's face. Then ${batteries.map((item) => wordsOf(item).name).join(' and ')} last.`,
                items: batteries.map((item) => item.id),
                holes: [],
            });
        }

        const [from, to] = [endOf(wire.from), endOf(wire.to)];
        const colour = COLOUR_NAMES[wire.stroke?.toLowerCase()] ?? '';

        steps.push({
            text: `Wire ${from.words} to ${to.words}${colour ? `, in ${colour}` : ''}.`,
            items: [wire.id],
            holes: [from.hole, to.hole].filter(
                (hole): hole is string => !!hole,
            ),
        });
    }

    return steps;
};

export type Checked =
    | { ok: boolean; differences: string[] }
    | { error: string };

/**
 * A breadboard against the diagram it should be: each part there, each net
 * of the diagram one net on the breadboard, and none of them joined to
 * another. What differs, in words, first what is missing.
 */
export const checkAgainst = (items: Item[], diagram: string): Checked => {
    const parsed = parseCircuit(diagram);

    if (!parsed.ok) {
        return { error: parsed.error };
    }

    const wanted = parsed.circuit;
    const have = diagramOf(items);
    const differences: string[] = [];
    // A pin, said: "R1's leg 2", "D1's long leg (+)", "U1's D9"
    const simOf = new Map(
        wanted.parts.map((part) => [
            part.name,
            part.symbol.sim ??
                (
                    {
                        resistor: 'resistor',
                        led: 'led',
                        diode: 'diode',
                        npn: 'npn',
                        battery: 'battery',
                        vsource: 'battery',
                        motor: 'motor',
                        lamp: 'lamp',
                        ac: 'ac',
                        inductor: 'inductor',
                        potentiometer: 'pot',
                        arduino_uno: 'arduino',
                        esp32: 'arduino',
                    } as Record<string, string>
                )[part.symbol.id],
        ]),
    );
    const pinWords = (part: string, pin: string) =>
        `${part}'s ${legName(simOf.get(part), pin).replace(/^the /, '')}`;

    for (const part of wanted.parts) {
        if (!have.parts.some((each) => each.name === part.name)) {
            differences.push(`${part.name} isn't on the board yet.`);
        }
    }

    const there = new Set(have.parts.map((part) => part.name));
    const netOf = new Map<string, number>();

    have.nets.forEach((net, at) =>
        net.pins.forEach((pin) => netOf.set(`${pin.part}.${pin.pin}`, at)),
    );

    const wantedOf = new Map<string, number>();

    wanted.nets.forEach((net, at) =>
        net.pins.forEach((pin) => wantedOf.set(`${pin.part}.${pin.pin}`, at)),
    );

    // Each of the diagram's nets in one piece
    for (const net of wanted.nets) {
        const pins = net.pins.filter((pin) => there.has(pin.part));
        const pieces = new Map<string, typeof pins>();

        for (const pin of pins) {
            const at = netOf.get(`${pin.part}.${pin.pin}`);
            const key =
                at === undefined ? `alone:${pin.part}.${pin.pin}` : `${at}`;

            pieces.set(key, [...(pieces.get(key) ?? []), pin]);
        }

        if (pieces.size > 1) {
            const [first, ...rest] = [...pieces.values()].map(
                (piece) => piece[0],
            );

            for (const other of rest) {
                differences.push(
                    `${pinWords(first.part, first.pin)} and ${pinWords(other.part, other.pin)} should be joined, and aren't.`,
                );
            }
        }
    }

    // No two of them joined
    for (const net of have.nets) {
        const apart = new Map<number, { part: string; pin: string }>();

        for (const pin of net.pins) {
            const at = wantedOf.get(`${pin.part}.${pin.pin}`);

            if (at !== undefined && !apart.has(at)) {
                apart.set(at, pin);
            }
        }

        if (apart.size > 1) {
            const [first, ...rest] = [...apart.values()];

            for (const other of rest) {
                differences.push(
                    `${pinWords(first.part, first.pin)} and ${pinWords(other.part, other.pin)} are joined, and shouldn't be.`,
                );
            }
        }
    }

    return { ok: differences.length === 0, differences };
};

/** The diagram kept on a circuit's bench, if it was built from one. */
export const diagramKept = (items: Item[]): string =>
    items.find((item) => item.id === 'bench')?.notes?.trim() ?? '';
