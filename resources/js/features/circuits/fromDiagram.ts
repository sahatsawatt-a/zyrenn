// A circuit diagram built on a breadboard: each part as it looks, its legs
// pushed into the holes the way a person wires one -- pins that are joined
// share a strip where they can, jumpers join the strips where they cannot,
// the supply and ground go along the rails, and an Uno and a battery sit
// beside the board, wired in. Read from a diagram's parts and nets, whether
// drawn on a board (circuit/netlist.ts) or written as text (circuit/parse.ts),
// so the breadboard is the same circuit: readCircuit() of what this makes
// joins the same pins.
import {
    JUMPER_COLOURS,
    JUMPER_STUB,
} from '@/features/boards/model/connectors';
import { makeItem } from '@/features/boards/model/items';
import type { Item } from '@/features/boards/model/items';
import { circuitText, readCircuit } from '@/features/boards/circuit/netlist';
import { parseCircuit } from '@/features/boards/circuit/parse';
import {
    LABEL_LINE,
    pinsOf,
    symbolBox,
    symbolLabels,
    symbolOf,
    withWords,
    writtenValue,
} from '@/features/boards/circuit/symbols';
import type { SymbolDef } from '@/features/boards/circuit/symbols';
import { quantity } from '@/features/boards/circuit/solve';
import { isBoard } from './boards';
import { bulbRating } from './bulbs';
import { choicesOf, PARTS } from './catalogue';
import { diagramText } from './toDiagram';

export type DiagramPart = { name: string; symbol: SymbolDef; value: string };

export type DiagramNet = {
    // As written, "5V" or "VCC": a supply's name says which of an Uno's
    // supplies it is
    name?: string;
    kind: 'ground' | 'power' | 'wire';
    pins: { part: string; pin: string }[];
};

export type Built = {
    items: Item[];
    // The parts with nothing to stand for them on a breadboard, by name
    left: string[];
    // Supplies drawn as a symbol with nothing to give them, by name
    unpowered?: string[];
};

type As = {
    symbol: string;
    pins: Record<string, string>;
    // What it is written as there, when not as in the diagram
    value?: string;
};

/** Volts from a written value: "9V", "4.5 V", "3v3". */
const voltsOf = (value: string) => {
    const typed = /(\d+)(?:[.,](\d+)|v(\d+))?\s*v?/i.exec(value);

    return typed ? Number(`${typed[1]}.${typed[2] ?? typed[3] ?? 0}`) : 9;
};

/**
 * The bulb a diagram's lamp is: as rated, "6V 0.1A", or written in ohms as
 * a lamp is worked out there, the one that many ohms lit.
 */
const bulbAs = (value: string): string => {
    const ohms = quantity(value);
    const choices = choicesOf(PARTS.bb_bulb) ?? [];

    if (/\d\s*V\b/i.test(value)) {
        return value;
    }

    if (ohms === null || !choices.length) {
        return PARTS.bb_bulb?.value ?? '';
    }

    return choices.reduce((best, each) =>
        Math.abs(Math.log(bulbRating(each).ohms / ohms)) <
        Math.abs(Math.log(bulbRating(best).ohms / ohms))
            ? each
            : best,
    );
};

/** The AC adapter a diagram's AC source is built as: the one nearest its volts, at its hertz. */
const acAs = (value: string): string => {
    const volts = Number(/(\d+(?:\.\d+)?)\s*V/i.exec(value)?.[1] ?? 9);
    const hertz = /60\s*Hz/i.test(value) ? 60 : 50;
    const choices = (choicesOf(PARTS.bb_ac) ?? []).filter((each) =>
        each.endsWith(`${hertz}Hz`),
    );

    return (
        choices.reduce<string | null>(
            (best, each) =>
                best === null ||
                Math.abs(parseFloat(each) - volts) <
                    Math.abs(parseFloat(best) - volts)
                    ? each
                    : best,
            null,
        ) ?? '9V 50Hz'
    );
};

const same = (...pins: string[]) =>
    Object.fromEntries(pins.map((pin) => [pin, pin]));

// Parts with two legs that work either way round
const TURNABLE = new Set([
    'bb_resistor',
    'bb_capacitor_ceramic',
    'bb_ldr',
    'bb_inductor',
]);

/** The breadboard part a diagram's symbol with this value is built as, by id. */
export const builtAs = (symbol: SymbolDef, value: string): string | null =>
    breadboardPart({ name: '', symbol, value })?.symbol ?? null;

/** What stands for a diagram's part on a breadboard, and its pins there. */
const breadboardPart = (part: DiagramPart): As | null => {
    // A breadboard's own part stands for itself: a circuit laid out again
    if (part.symbol.real && part.symbol.role !== 'breadboard') {
        return {
            symbol: part.symbol.id,
            pins: same(...part.symbol.pins.map((pin) => pin.name)),
        };
    }

    switch (part.symbol.id) {
        case 'resistor':
        case 'resistor_us':
            return { symbol: 'bb_resistor', pins: same('1', '2') };
        case 'led':
            return { symbol: 'bb_led', pins: same('a', 'k') };
        case 'diode':
            return { symbol: 'bb_diode', pins: same('a', 'k') };
        case 'potentiometer':
            return { symbol: 'bb_pot', pins: same('1', 'w', '2') };
        case 'capacitor':
            return { symbol: 'bb_capacitor_ceramic', pins: same('1', '2') };
        case 'capacitor_polarized':
            return {
                symbol: 'bb_capacitor_electrolytic',
                pins: same('+', '-'),
            };
        case 'button':
            return { symbol: 'bb_button', pins: same('1', '2') };
        // On when slid over: its middle leg and the right one
        case 'switch':
            return { symbol: 'bb_switch', pins: { '1': 'c', '2': '2' } };
        // A pump is a motor, said so
        case 'motor':
            return /pump/i.test(part.value)
                ? { symbol: 'bb_pump', pins: same('1', '2'), value: '25' }
                : { symbol: 'bb_motor', pins: same('1', '2') };
        // AC on a breadboard is an adapter's low voltage, never the mains:
        // the nearest it comes in
        case 'ac':
            return {
                symbol: 'bb_ac',
                pins: same('l', 'n'),
                value: acAs(part.value),
            };
        case 'inductor':
            return { symbol: 'bb_inductor', pins: same('1', '2') };
        case 'lamp':
            return {
                symbol: 'bb_bulb',
                pins: same('1', '2'),
                value: bulbAs(part.value),
            };
        case 'servo':
            return { symbol: 'bb_servo', pins: same('GND', 'VCC', 'SIG') };
        case 'pir':
            return { symbol: 'bb_pir', pins: same('VCC', 'OUT', 'GND') };
        case 'ldr':
            return { symbol: 'bb_ldr', pins: same('1', '2') };
        // On a small board of its own, three pins and its pull-up on it
        case 'dht22':
            return {
                symbol: /module|board/i.test(part.value)
                    ? 'bb_dht22_module'
                    : 'bb_dht22',
                pins: same('VCC', 'DATA', 'GND'),
            };
        case 'soil_moisture':
            return { symbol: 'bb_soil', pins: same('VCC', 'GND', 'AOUT') };
        case 'relay_module':
            return {
                symbol: 'bb_relay',
                pins: same('VCC', 'GND', 'IN', 'COM', 'NO', 'NC'),
            };
        case 'hcsr04':
            return {
                symbol: 'bb_hcsr04',
                pins: same('VCC', 'TRIG', 'ECHO', 'GND'),
            };
        case 'ir_line':
            return {
                symbol: 'bb_ir_line',
                pins: same('VCC', 'GND', 'DO', 'AO'),
            };
        case 'l298n':
            return {
                symbol: 'bb_l298n',
                pins: same(
                    'IN1',
                    'IN2',
                    'ENA',
                    '12V',
                    'GND',
                    '5V',
                    'OUT1',
                    'OUT2',
                ),
            };
        case 'npn':
            return {
                symbol: /tip\s*12/i.test(part.value) ? 'bb_tip120' : 'bb_npn',
                pins: same('b', 'c', 'e'),
            };
        case 'battery':
        case 'vsource': {
            // A coin cell by its code, CR2032, or so called -- the code's
            // number is its size, not its volts
            if (/\bcr\s*\d{4}\b|\bcoin\b|\bbutton cell\b/i.test(part.value)) {
                return {
                    symbol: 'bb_battery_cr2032',
                    pins: same('-', '+'),
                    value: '3V',
                };
            }

            const volts = voltsOf(part.value);

            return {
                symbol:
                    volts <= 3.3
                        ? 'bb_battery_2aa'
                        : volts <= 6.5
                          ? 'bb_battery_4aa'
                          : 'bb_battery_9v',
                pins: same('-', '+'),
            };
        }
        case 'arduino_uno': {
            const uno = symbolOf('bb_uno')!;
            const pins = Object.fromEntries(
                part.symbol.pins.flatMap((pin) => {
                    // Its ground by the digital pins: beside the board's top
                    // rail, not round under the Uno from the power header
                    const there =
                        pin.name === 'GND'
                            ? 'GND3'
                            : uno.pins.some((each) => each.name === pin.name)
                              ? pin.name
                              : null;

                    return there ? [[pin.name, there]] : [];
                }),
            );

            return { symbol: 'bb_uno', pins };
        }
        // An ESP32's pins are named as on its board
        case 'esp32': {
            const esp32 = symbolOf('bb_esp32')!;

            return {
                symbol: 'bb_esp32',
                pins: Object.fromEntries(
                    part.symbol.pins
                        .filter((pin) =>
                            esp32.pins.some((each) => each.name === pin.name),
                        )
                        .map((pin) => [pin.name, pin.name]),
                ),
            };
        }
        default:
            return null;
    }
};

// The breadboard's holes, as parts.ts lays them out: a strip of five down
// each column above the trench (a-e) and below it (f-j), and the rails
const TOP = ['a', 'b', 'c', 'd', 'e'];
const BOTTOM = ['f', 'g', 'h', 'i', 'j'];
// Where a jumper goes in a strip, best first: away from the parts' legs
const JUMPER_ROWS = ['e', 'd', 'c', 'b', 'a', 'f', 'g', 'h', 'i', 'j'];
// The rail each kind of net runs along, the second of a kind on the bottom
const RAILS = { power: ['tp', 'bp'], ground: ['tn', 'bn'] } as const;
// The rail along the bottom beside each along the top
const BELOW: Record<string, string> = { tp: 'bp', tn: 'bn' };

type Box = { x: number; y: number; width: number; height: number };

/** Where a part and the words written beside it lie: a box for each. */
const boxesOf = (item: Item): Box[] => [
    symbolBox(item),
    ...symbolLabels(item).map((label) => {
        // Near enough for Arial at the labels' size
        const width = label.text.length * 7.5;

        return {
            x:
                label.align === 'center'
                    ? label.x - width / 2
                    : label.align === 'right'
                      ? label.x - width
                      : label.x,
            y:
                label.baseline === 'bottom'
                    ? label.y - LABEL_LINE
                    : label.baseline === 'top'
                      ? label.y
                      : label.y - LABEL_LINE / 2,
            width,
            height: LABEL_LINE,
        };
    }),
];

const overlap = (a: Box, b: Box) =>
    a.x < b.x + b.width &&
    b.x < a.x + a.width &&
    a.y < b.y + b.height &&
    b.y < a.y + a.height;

/**
 * Whether a hole is under a part's body, or so near that a jumper leaving
 * it turns over the part: its wire would be drawn across the part.
 */
const byPart = (hole: { x: number; y: number }, part: Box) =>
    hole.x > part.x - 4 &&
    hole.x < part.x + part.width + 4 &&
    hole.y > part.y - 4 - JUMPER_STUB &&
    hole.y < part.y + part.height + 4 + JUMPER_STUB;

const stripOf = (hole: string) => {
    const [, row, column] = /^([a-j])(\d+)$/.exec(hole) ?? [];

    return row ? `${TOP.includes(row) ? 't' : 'b'}${column}` : null;
};

type Placed = {
    part: DiagramPart;
    as: As;
    item: Item;
};

/**
 * Everything for one try at a layout, at one breadboard and one rule for
 * how full a strip may get. Answers null when the circuit does not fit.
 */
const lay = (
    parts: DiagramPart[],
    nets: DiagramNet[],
    boardSymbol: string,
    room: number,
): Built | null => {
    const placed = new Map<string, Placed>();
    const left: string[] = [];
    const unpowered: string[] = [];
    const netOf = new Map<string, number>();

    nets.forEach((net, at) =>
        net.pins.forEach((pin) => netOf.set(`${pin.part}.${pin.pin}`, at)),
    );

    // A battery's terminals are the supply and ground, whatever they are
    // called, and an Uno's 5V, 3V3 and grounds are too
    const kinds = nets.map((net) => net.kind);

    for (const part of parts) {
        const as = breadboardPart(part);

        if (!as) {
            left.push(part.name);
            continue;
        }

        placed.set(part.name, { part, as, item: null! });

        const battery = as.symbol.startsWith('bb_battery');

        for (const [pin, kind] of [
            ['+', 'power'],
            ['-', 'ground'],
            ['5V', 'power'],
            ['3V3', 'power'],
            ['GND', 'ground'],
            ['GND2', 'ground'],
        ] as const) {
            const net = netOf.get(`${part.name}.${pin}`);

            if (
                net !== undefined &&
                kinds[net] === 'wire' &&
                (battery || isBoard(as.symbol))
            ) {
                kinds[net] = kind;
            }
        }
    }

    // ------------------------------------------------- The board and the rest
    // What sits beside a breadboard rather than in it, wired in: the Uno to
    // its left, a battery to its right, a motor above it, a driver below
    const offBoard = [...placed.values()].filter(
        ({ as }) =>
            isBoard(as.symbol) ||
            as.symbol === 'bb_motor' ||
            as.symbol === 'bb_servo' ||
            as.symbol === 'bb_pir' ||
            as.symbol === 'bb_hcsr04' ||
            as.symbol === 'bb_ir_line' ||
            as.symbol === 'bb_soil' ||
            as.symbol === 'bb_pump' ||
            as.symbol === 'bb_relay' ||
            as.symbol === 'bb_l298n' ||
            as.symbol === 'bb_ac' ||
            as.symbol.startsWith('bb_battery'),
    );
    const onBoard = [...placed.values()].filter(
        (each) => !offBoard.includes(each),
    );
    // The board a sketch runs on: an Uno, or an ESP32
    const uno = offBoard.find(({ as }) => isBoard(as.symbol));
    const breadboard = {
        ...makeItem('symbol', uno ? 700 : 0, 0, { symbol: boardSymbol }),
        id: 'bb',
        text: 'Breadboard',
    };
    const holes = new Map(
        pinsOf(breadboard).map((pin) => [pin.name, pin] as const),
    );
    const columns = Math.max(
        ...[...holes.keys()].map((name) =>
            Number(/^a(\d+)$/.exec(name)?.[1] ?? 0),
        ),
    );
    // What each hole holds, and which net each strip is
    const used = new Map<string, 'pin' | 'covered' | 'jumper'>();
    const strips = new Map<string, number>();

    const spots = new Map(
        [...holes].map(([name, hole]) => [
            `${Math.round(hole.x)},${Math.round(hole.y)}`,
            name,
        ]),
    );
    const holeAt = (x: number, y: number) =>
        spots.get(`${Math.round(x)},${Math.round(y)}`) ?? null;
    // A pin joined to nothing has a strip to itself: a net of its own
    let alone = -1;
    // A strip joined to another inside a part, by the one it is joined to
    const joined = new Map<string, string>();

    const freeIn = (strip: string) =>
        (strip.startsWith('t') ? TOP : BOTTOM)
            .map((row) => `${row}${strip.slice(1)}`)
            .filter((hole) => !used.has(hole));

    // ------------------------------------------------- The parts, one by one
    // Taken in the order they join on to each other, so each next part can
    // share a strip with one already in
    const order: Placed[] = [];
    const waiting = [...onBoard];

    while (waiting.length) {
        const joined = waiting.findIndex((each) =>
            Object.keys(each.as.pins).some((pin) => {
                const net = netOf.get(`${each.part.name}.${pin}`);

                return (
                    net !== undefined &&
                    order.some((done) =>
                        Object.keys(done.as.pins).some(
                            (other) =>
                                netOf.get(`${done.part.name}.${other}`) === net,
                        ),
                    )
                );
            }),
        );

        order.push(...waiting.splice(Math.max(0, joined), 1));
    }

    // Each part put on so far, and its words: not to be laid over
    const laidOn: Box[] = [];
    // ...and the parts alone
    const partsOn: Box[] = [];

    for (const each of order) {
        const symbol = symbolOf(each.as.symbol)!;
        const words = withWords(
            each.part.name,
            writtenValue(
                symbol,
                each.as.value ?? (each.part.value || (symbol.value ?? '')),
            ),
        );
        // A part whose two legs may go either way round -- a resistor --
        // is tried turned round too: whichever puts it nearer what it joins
        const ways = TURNABLE.has(each.as.symbol) ? [false, true] : [false];
        let best: {
            x: number;
            y: number;
            score: number;
            holes: Map<string, string>;
            covered: string[];
            turn: boolean;
            nets: Map<string, number>;
        } | null = null;

        for (const turn of ways) {
            const as = each.as;
            // Where a leg is in its box: turned round, from the other corner
            const spot = (pin: { x: number; y: number }) =>
                turn
                    ? { x: symbol.width - pin.x, y: symbol.height - pin.y }
                    : pin;
            const wanted = Object.values(as.pins);
            // All its legs, those the diagram doesn't use too: each stands in a
            // hole of its own
            const pins = symbol.pins;
            const anchor = symbol.pins.find((pin) => pin.name === wanted[0])!;
            /** The diagram's net a leg is on: its own pin's, or the one it is joined to inside. */
            const netOfLeg = (leg: string) => {
                const named = Object.entries(as.pins).find(
                    ([, there]) =>
                        there === leg ||
                        !!symbol.buses?.some(
                            (bus) => bus.includes(there) && bus.includes(leg),
                        ),
                )?.[0];

                return named === undefined
                    ? undefined
                    : netOf.get(`${each.part.name}.${named}`);
            };
            const nets = new Map(
                pins.map((pin) => [pin.name, netOfLeg(pin.name) ?? alone--]),
            );
            for (let column = 1; column <= columns; column++) {
                for (const row of [...TOP, ...BOTTOM]) {
                    const at = holes.get(`${row}${column}`)!;
                    const x = at.x - spot(anchor).x;
                    const y = at.y - spot(anchor).y;
                    const into = new Map<string, string>();
                    const holding = new Map<string, number>();
                    let fits = true;
                    let score = 0;

                    for (const pin of pins) {
                        const hole = holeAt(x + spot(pin).x, y + spot(pin).y);
                        const strip = hole ? stripOf(hole) : null;
                        const net = nets.get(pin.name)!;

                        if (!hole || !strip || used.has(hole)) {
                            fits = false;
                            break;
                        }

                        // A strip is one net: the one already in it, or the one
                        // another of this part's legs puts in it
                        const before = strips.get(strip) ?? holding.get(strip);

                        if (before !== undefined && before !== net) {
                            fits = false;
                            break;
                        }

                        // Most of all for a signal: the supply and ground have
                        // their rails to meet on anyway
                        if (strips.get(strip) === net) {
                            score += kinds[net] === 'wire' ? 16 : 4;
                        }

                        holding.set(strip, net);
                        into.set(pin.name, hole);
                    }

                    if (!fits) {
                        continue;
                    }

                    // The holes its body lies over, which nothing else may be in
                    const covered = [...holes.entries()]
                        .filter(
                            ([name, hole]) =>
                                ![...into.values()].includes(name) &&
                                hole.x > x + 1 &&
                                hole.x < x + symbol.width - 1 &&
                                hole.y > y + 1 &&
                                hole.y < y + symbol.height - 1,
                        )
                        .map(([name]) => name);

                    if (covered.some((hole) => used.has(hole))) {
                        continue;
                    }

                    // Room left in each strip it is in, for the jumpers to come
                    const after = new Set([...into.values(), ...covered]);
                    const crowded = [
                        ...new Set([...into.values()].map(stripOf)),
                    ].some(
                        (strip) =>
                            freeIn(strip!).filter((hole) => !after.has(hole))
                                .length < room,
                    );

                    if (crowded) {
                        continue;
                    }

                    // A strip whose holes left are all by a part has its jumper
                    // drawn over that part: somewhere else, if there is room
                    const body = {
                        x,
                        y,
                        width: symbol.width,
                        height: symbol.height,
                    };
                    score -=
                        10 *
                        [...new Set([...into.values()].map(stripOf))].filter(
                            (strip) => {
                                const left = freeIn(strip!).filter(
                                    (hole) => !after.has(hole),
                                );

                                return (
                                    left.length > 0 &&
                                    left.every((hole) =>
                                        [...partsOn, body].some((part) =>
                                            byPart(holes.get(hole)!, part),
                                        ),
                                    )
                                );
                            },
                        ).length;

                    // Two columns apart from the legs of parts it isn't joined to,
                    // so each is seen on its own and there is room to wire it...
                    const mine = new Set(holding.values());

                    for (const [strip] of holding) {
                        for (const side of [-2, -1, 1, 2]) {
                            const next = strips.get(
                                `${strip[0]}${Number(strip.slice(1)) + side}`,
                            );

                            if (next !== undefined && !mine.has(next)) {
                                score -= Math.abs(side) === 1 ? 6 : 3;
                            }
                        }
                    }

                    // ...a rail hole left uncovered by each of its legs on the
                    // supply or ground, for a short jumper straight to the rail...
                    for (const [pin, hole] of into) {
                        const kind = kinds[nets.get(pin)!];

                        if (kind === undefined || kind === 'wire') {
                            continue;
                        }

                        const strip = stripOf(hole)!;
                        const rail = `${strip[0]}${kind === 'power' ? 'p' : 'n'}`;
                        const column = Number(strip.slice(1));
                        const near = [-2, -1, 0, 1, 2].some((off) => {
                            const at = holes.get(`${rail}${column + off}`);

                            // (the first two left to a board's wires)
                            return (
                                !!at &&
                                column + off > (uno ? 2 : 0) &&
                                ![...partsOn, body].some((part) =>
                                    byPart(at, part),
                                )
                            );
                        });

                        if (!near) {
                            score -= 8;
                        }
                    }

                    // ...its words clear of the others' and of them...
                    const here = boxesOf({
                        ...makeItem('symbol', x, y, { symbol: each.as.symbol }),
                        text: words,
                    });
                    score -=
                        6 *
                        here.filter((box) =>
                            laidOn.some((other) => overlap(box, other)),
                        ).length;

                    // ...above the trench unless it stands across it...
                    if (symbol.id !== 'bb_button') {
                        score -= [...into.values()].filter((hole) =>
                            BOTTOM.includes(hole[0]),
                        ).length;
                    }

                    // ...and otherwise as far left as it goes -- but a few
                    // columns in, leaving the edge to the wires coming in
                    score -=
                        column * 0.1 +
                        Math.max(0, 3 - column) * 2 +
                        TOP.concat(BOTTOM).indexOf(row) * 0.01;

                    if (!best || score > best.score) {
                        best = {
                            x,
                            y,
                            score,
                            holes: into,
                            covered,
                            turn,
                            nets,
                        };
                    }
                }
            }
        }

        if (!best) {
            return null;
        }

        const nets = best.nets;

        for (const [pin, hole] of best.holes) {
            used.set(hole, 'pin');
            strips.set(stripOf(hole)!, nets.get(pin)!);
        }

        // Strips its legs join inside it -- a button's two sides -- are one
        for (const bus of symbol.buses ?? []) {
            const [first, ...rest] = bus.map((leg) =>
                stripOf(best.holes.get(leg) ?? ''),
            );

            rest.forEach((strip) => strip && first && joined.set(strip, first));
        }

        best.covered.forEach((hole) => used.set(hole, 'covered'));
        // Turned round about its corner, as an item is: drawn from the
        // far one, over the same box
        each.item = {
            ...(best.turn
                ? {
                      ...makeItem(
                          'symbol',
                          best.x + symbol.width,
                          best.y + symbol.height,
                          { symbol: each.as.symbol },
                      ),
                      rotation: 180,
                  }
                : makeItem('symbol', best.x, best.y, {
                      symbol: each.as.symbol,
                  })),
            id: each.part.name.toLowerCase(),
            text: words,
        };
        laidOn.push(...boxesOf(each.item));
        partsOn.push(boxesOf(each.item)[0]);
    }

    // ------------------------------------ The Uno, batteries and motors
    let batteries = 0;
    let motors = 0;
    let drivers = 0;

    /** Where an Uno's pin is across, the Uno at 0, 0 as it is put. */
    const unoPin = (name: string) =>
        symbolOf(uno?.as.symbol ?? 'bb_uno')!.pins.find(
            (pin) => pin.name === name,
        )?.x ?? 0;
    // A second board below the first
    let boards = 0;

    // Drivers first: a motor they drive is put beside its driver
    const driverOf = (motor: Placed) =>
        offBoard.find(
            (other) =>
                other.as.symbol === 'bb_l298n' &&
                nets.some(
                    (net) =>
                        net.pins.some((pin) => pin.part === motor.part.name) &&
                        net.pins.some(
                            (pin) =>
                                pin.part === other.part.name &&
                                pin.pin.startsWith('OUT'),
                        ),
                ),
        );

    for (const each of [...offBoard].sort(
        (a, b) =>
            Number(b.as.symbol === 'bb_l298n') -
            Number(a.as.symbol === 'bb_l298n'),
    )) {
        const symbol = symbolOf(each.as.symbol)!;
        const driver =
            each.as.symbol === 'bb_motor' ? driverOf(each) : undefined;
        const { x, y } = isBoard(each.as.symbol)
            ? { x: 0, y: boards++ * (symbol.height + 120) }
            : driver
              ? { x: driver.item.x - symbol.width - 100, y: driver.item.y }
              : each.as.symbol === 'bb_l298n'
                ? uno
                    ? // Above the Uno, its inputs over the pins that
                      // drive them: wires straight down, not round it
                      {
                          x: unoPin('D6') - 140 + drivers++ * 260,
                          y: -symbol.height - 120,
                      }
                    : {
                          x: breadboard.x + 120 + drivers++ * 260,
                          y: breadboard.y + breadboard.height + 100,
                      }
                : [
                        'bb_motor',
                        'bb_servo',
                        'bb_pir',
                        'bb_hcsr04',
                        'bb_ir_line',
                        'bb_soil',
                        'bb_pump',
                        'bb_relay',
                    ].includes(each.as.symbol)
                  ? {
                        x: breadboard.x + 200 + motors++ * 200,
                        y: breadboard.y - symbol.height - 100,
                    }
                  : {
                        x:
                            breadboard.x +
                            breadboard.width +
                            100 +
                            batteries++ * 200,
                        y: 20,
                    };

        each.item = {
            ...makeItem('symbol', x, y, { symbol: each.as.symbol }),
            id: each.part.name.toLowerCase(),
            text: withWords(
                each.part.name,
                writtenValue(
                    symbol,
                    each.as.value ?? (each.part.value || (symbol.value ?? '')),
                ),
            ),
        };
    }

    /** The breadboard's column nearest a point across. */
    const columnAt = (x: number) =>
        Math.min(
            columns,
            Math.max(1, Math.round((x - breadboard.x - 20) / 20)),
        );

    // ------------------------------------------------------------ Jumpers
    // A hole by a part, its wire drawn over the part: kept for when there's
    // no other
    const underPart = (hole: string) => {
        const at = holes.get(hole);

        return !!at && partsOn.some((part) => byPart(at, part));
    };
    /** The holes clear of the parts first, the rest after. */
    const clearFirst = (names: string[]) => [
        ...names.filter((name) => !underPart(name)),
        ...names.filter((name) => underPart(name)),
    ];

    const jumpers: Item[] = [];
    let colour = 0;
    const railOf = new Map<number, string>();
    const taken = { power: 0, ground: 0 };

    nets.forEach((_, at) => {
        const kind = kinds[at];

        // Two rails of each: a third supply is wired as any other net
        if (kind !== 'wire' && taken[kind] < 2) {
            railOf.set(at, RAILS[kind][taken[kind]++]);
        } else {
            kinds[at] = 'wire';
        }
    });

    const jumper = (
        net: number,
        from: { item: string; pin: string },
        to: { item: string; pin: string },
    ) => {
        const kind = kinds[net];
        const stroke =
            kind === 'power'
                ? '#dc2626'
                : kind === 'ground'
                  ? '#111111'
                  : JUMPER_COLOURS.slice(2)[
                        colour % (JUMPER_COLOURS.length - 2)
                    ];

        jumpers.push({
            ...makeItem('arrow', 0, 0),
            id: `wire${jumpers.length + 1}`,
            from: { ...from, side: null, x: 0, y: 0 },
            to: { ...to, side: null, x: 0, y: 0 },
            routing: 'elbow',
            lineWidth: 5,
            stroke,
            startHead: 'circle',
            endHead: 'circle',
            headSize: 7,
        });
    };

    /** A free hole in a strip, best first, taken. */
    const take = (strip: string, rows = JUMPER_ROWS) => {
        const hole = clearFirst(
            rows.map((row) => `${row}${strip.slice(1)}`),
        ).find(
            (each) =>
                stripOf(each) === strip && holes.has(each) && !used.has(each),
        );

        if (hole) {
            used.set(hole, 'jumper');
        }

        return hole ?? null;
    };

    // The rows jumpers between strips run along, each over its columns
    const lanes: { row: string; from: number; to: number }[] = [];

    /**
     * A free hole in each of two strips on one row, for a jumper straight
     * across: a row no other jumper runs along over the same columns, nor
     * any leg lies on between them -- so jumpers side by side don't lie on
     * each other. Holes taken one by one when there is no such row.
     */
    const takeAcross = (a: string, b: string) => {
        const [from, to] = [Number(a.slice(1)), Number(b.slice(1))].sort(
            (x, y) => x - y,
        );

        // Rows whose ends are clear of the parts first
        const rows = [
            ...JUMPER_ROWS.filter(
                (row) =>
                    !underPart(`${row}${a.slice(1)}`) &&
                    !underPart(`${row}${b.slice(1)}`),
            ),
            ...JUMPER_ROWS,
        ];

        for (const row of rows) {
            const ends = [`${row}${a.slice(1)}`, `${row}${b.slice(1)}`];
            const clear =
                stripOf(ends[0]) === a &&
                stripOf(ends[1]) === b &&
                ends.every((hole) => holes.has(hole) && !used.has(hole)) &&
                !lanes.some(
                    (lane) =>
                        lane.row === row && lane.from < to && from < lane.to,
                ) &&
                !Array.from({ length: Math.max(0, to - from - 1) }, (_, i) =>
                    used.get(`${row}${from + 1 + i}`),
                ).includes('pin');

            if (clear) {
                ends.forEach((hole) => used.set(hole, 'jumper'));
                lanes.push({ row, from, to });

                return ends;
            }
        }

        return [take(a), take(b)];
    };

    /** A rail's free hole nearest a column. */
    const railHole = (rail: string, column: number) => {
        const nearest = Array.from({ length: columns * 2 + 1 }, (_, off) =>
            off % 2 ? column - (off + 1) / 2 : column + off / 2,
        ).map((at) => `${rail}${at}`);
        const hole = clearFirst(nearest).find(
            (each) => holes.has(each) && !used.has(each),
        );

        if (hole) {
            used.set(hole, 'jumper');
        }

        return hole ?? null;
    };

    for (const [at, net] of nets.entries()) {
        const ends = net.pins.flatMap((pin) => {
            const each = placed.get(pin.part);
            const there = each?.as.pins[pin.pin];

            return each && there ? [{ each, pin: there }] : [];
        });
        const inStrips = [...strips.entries()]
            .filter(([strip, held]) => held === at && !joined.has(strip))
            .map(([strip]) => strip)
            .sort(
                (a, b) =>
                    Number(a.slice(1)) - Number(b.slice(1)) ||
                    a.localeCompare(b),
            );
        const outside = ends.filter(({ each }) => offBoard.includes(each));
        const rail = railOf.get(at);

        // A supply drawn as a symbol -- "5V", "VCC" -- with nothing on it to
        // give it: an Uno's own 5V (or 3V3) does, when there is an Uno; else
        // it is said, rather than leaving a rail with nothing on it
        if (
            kinds[at] === 'power' &&
            !ends.some(
                ({ each, pin }) =>
                    (each.as.symbol.startsWith('bb_battery') && pin === '+') ||
                    (isBoard(each.as.symbol) &&
                        ['5V', '3V3', 'VIN'].includes(pin)),
            )
        ) {
            if (uno) {
                outside.push({
                    each: uno,
                    pin: /3v3|3\.3/i.test(net.name ?? '')
                        ? '3V3'
                        : uno.as.symbol === 'bb_esp32'
                          ? 'VIN'
                          : '5V',
                });
            } else {
                unpowered.push(net.name ?? 'the + rail');
            }
        }

        if (inStrips.length + outside.length + (rail ? 1 : 0) < 2) {
            continue;
        }

        if (inStrips.length + outside.length === 0) {
            continue;
        }

        // On a rail, each strip straight to it: the top's to the top rail,
        // the bottom's to the bottom one, which is joined to the top's at
        // the end -- as a breadboard is wired by hand
        const below = rail && BELOW[rail];
        const lower =
            below && ![...railOf.values()].includes(below) ? below : null;
        let bridge = false;

        // What is off the board: to the rail, or into a strip, or to each
        // other. To a rail before the strips are, so a board's wires take
        // the holes at the end nearest it
        const wireOutside = (): boolean => {
            for (const [index, { each, pin }] of outside.entries()) {
                // Into the board where it is nearest: the strip, or the rail's hole
                const leg = pinsOf(each.item).find((one) => one.name === pin);
                const near = columnAt(leg?.x ?? 0);
                // In at the row nearest where it comes from: from above, a part's
                // leg in row a; from below, the trench's side of the strip
                const above =
                    (leg?.y ?? 0) < breadboard.y + breadboard.height / 2;
                const rows = above
                    ? [...TOP, ...BOTTOM]
                    : [...BOTTOM].reverse().concat([...TOP].reverse());
                const closest = [...inStrips].sort(
                    (a, b) =>
                        Math.abs(Number(a.slice(1)) - near) -
                        Math.abs(Number(b.slice(1)) - near),
                )[0];
                // What sits below the board takes the bottom rail
                const low =
                    !!lower &&
                    (pinsOf(each.item).find((leg) => leg.name === pin)?.y ??
                        0) >
                        breadboard.y + breadboard.height;
                const to = rail
                    ? railHole(low ? lower! : rail, near)
                    : closest
                      ? take(closest, rows)
                      : null;

                bridge ||= low && !!to;

                if (to) {
                    jumper(
                        at,
                        { item: each.item.id, pin },
                        { item: 'bb', pin: to },
                    );
                } else if (inStrips.length || rail) {
                    return false;
                } else if (index > 0) {
                    const first = outside[0];

                    jumper(
                        at,
                        { item: first.each.item.id, pin: first.pin },
                        { item: each.item.id, pin },
                    );
                }
            }

            return true;
        };

        if (rail && !wireOutside()) {
            return null;
        }

        for (const strip of rail ? inStrips : []) {
            const low = !!lower && strip.startsWith('b');
            const from = take(
                strip,
                low ? [...BOTTOM].reverse() : [...TOP, ...BOTTOM],
            );
            const to = railHole(low ? lower! : rail!, Number(strip.slice(1)));

            if (!from || !to) {
                return null;
            }

            jumper(at, { item: 'bb', pin: from }, { item: 'bb', pin: to });
            bridge ||= low;
        }

        // Off a rail, the strips one to the next
        for (let i = 1; i < (rail ? 0 : inStrips.length); i++) {
            const [a, b] = takeAcross(inStrips[i - 1], inStrips[i]);

            if (!a || !b) {
                return null;
            }

            jumper(at, { item: 'bb', pin: a }, { item: 'bb', pin: b });
        }

        if (!rail && !wireOutside()) {
            return null;
        }

        // The bottom rail joined to the top one, at the end, once used
        if (bridge) {
            const top = railHole(rail!, columns);
            const bottom = railHole(lower!, columns);

            if (!top || !bottom) {
                return null;
            }

            jumper(at, { item: 'bb', pin: top }, { item: 'bb', pin: bottom });
        }

        colour += kinds[at] === 'wire' ? 1 : 0;
    }

    const drawn = [breadboard, ...[...placed.values()].map(({ item }) => item)];

    return {
        items: [benchAround(drawn), ...drawn, ...jumpers],
        left,
        unpowered,
    };
};

/**
 * A white bench under a circuit, round its parts with room for their labels
 * and wires: it keeps black wires and parts seen on a dark board, and holds
 * the circuit together -- moved, the bench takes what is on it along.
 */
export const benchAround = (parts: Item[]): Item => {
    const left = Math.min(...parts.map((part) => part.x)) - 60;
    const top = Math.min(...parts.map((part) => part.y)) - 80;
    const right = Math.max(...parts.map((part) => part.x + part.width)) + 60;
    const bottom = Math.max(...parts.map((part) => part.y + part.height)) + 60;

    return {
        ...makeItem('frame', left, top),
        id: 'bench',
        width: right - left,
        height: bottom - top,
        fill: '#ffffff',
        stroke: '#e2e8f0',
        text: 'Bench',
    };
};

/**
 * A diagram's parts and nets built on a breadboard: on a half one if they
 * fit, a full one if not, sharing strips as much as leaves room for the
 * jumpers. Null when even a full board has no room for it.
 */
export const onBreadboard = (
    parts: DiagramPart[],
    nets: DiagramNet[],
): Built | null => {
    for (const board of ['bb_half', 'bb_full']) {
        for (const room of [1, 2, 3]) {
            const built = lay(parts, nets, board, room);

            if (built) {
                return built;
            }
        }
    }

    return null;
};

/** A circuit written as text (a note's ```circuit), built on a breadboard. */
export const textOnBreadboard = (
    source: string,
): (Built & { error?: undefined }) | { error: string } => {
    const parsed = parseCircuit(source);

    if (!parsed.ok) {
        return { error: parsed.error };
    }

    const built = onBreadboard(parsed.circuit.parts, parsed.circuit.nets);

    return built
        ? keepingDiagram(built, source)
        : { error: 'There is not room for it on a breadboard.' };
};

/**
 * What it was built from, kept on its bench: the diagram a breadboard wired
 * by hand is checked against (guide.ts), and what is read back from it.
 */
const keepingDiagram = (built: Built, text: string): Built => ({
    ...built,
    items: built.items.map((item) =>
        item.id === 'bench' ? { ...item, notes: text.trim() } : item,
    ),
});

/** The circuit drawn on a board, built on a breadboard. */
export const drawingOnBreadboard = (items: Item[]): Built | null => {
    const reading = readCircuit(items);
    const built = onBreadboard(reading.parts, reading.nets);

    return built
        ? keepingDiagram(
              built,
              reading.parts.some((part) => part.symbol.real)
                  ? diagramText(items)
                  : circuitText(reading),
          )
        : null;
};
