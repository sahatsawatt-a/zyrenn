// A circuit built on a breadboard, run: what lights, what turns, and what
// would be harmed. The wiring is read as any circuit on a board is
// (circuit/netlist.ts) and worked out on DC (circuit/solve.ts), each part
// standing for what it does --
//
// - an Arduino pin that is driven is a source of its volts behind about
//   25 Ω, the way a real pin sags when asked for too much; one left as an
//   input drives nothing, and is only read
// - a push button is a switch, closed while it is held down
// - a potentiometer is two resistors, split where its knob is
// - a transistor is a diode from its base to its emitter, and between its
//   collector and its emitter a switch that closes once base current flows,
//   letting through as much as its gain allows: worked out again until it
//   settles, on, off or part way
//
// -- and what comes out is said in the words of someone wiring it: this LED
// glows, that motor turns, this pin is asked for more than it can give.
import { readCircuit } from '@/features/boards/circuit/netlist';
import type { Net } from '@/features/boards/circuit/parse';
import { solveCircuit } from '@/features/boards/circuit/solve';
import { symbolOf, wordsOf } from '@/features/boards/circuit/symbols';
import type { SymbolDef } from '@/features/boards/circuit/symbols';
import type { Item } from '@/features/boards/model/items';
import { ohmsOf } from './bands';

/**
 * What drives each Arduino pin, by "U1.D9": its volts as an output, null as
 * an input, or "pullup" as an input pulled up to 5 V inside the chip.
 */
export type PinDrive = number | null | 'pullup';
export type PinDrives = Map<string, PinDrive>;

export type BenchState = {
    pins: PinDrives;
    // The last pulse on each pin a sketch pulses, in ms, by "U1.D9": what a
    // servo's arm turns to
    pulses?: Map<string, number>;
    // Push buttons held down just now, by item id
    pressed: Set<string>;
    // How far each potentiometer is turned, 0 to 1, by item id
    knobs: Map<string, number>;
};

/**
 * Something wrong with a part, to show on it as well as say: on one of its
 * pins, or on the whole of it, with a word or two to put beside it.
 */
export type Trouble = {
    level: 'danger' | 'caution';
    pin?: string;
    tag: string;
};

export type PartReading = {
    voltage: number;
    current: number;
    // What is wrong with it, shown on the board where it is
    trouble?: Trouble[];
    // An LED: how brightly it glows, 0 to 1
    glow?: number;
    // A motor: how fast it turns against its full speed, signed by direction
    speed?: number;
    // A transistor: whether it lets current through
    state?: 'on' | 'off' | 'part way';
    // A servo: the angle its arm is told to, by the pulses on its signal
    angle?: number;
    // A motor driver: which way it drives its motor, or that it lets it go
    mode?: 'forward' | 'backward' | 'brake' | 'coasting';
};

export type Bench = {
    ok: boolean;
    // When it can't be worked out at all, why
    error?: string;
    // By item id
    parts: Map<string, PartReading>;
    // Each Arduino pin that is wired, and what it is asked to give
    pins: {
        part: string;
        pin: string;
        volts: number | null;
        current: number;
    }[];
    // Volts on each part's pin, by "U1.D2", for an Arduino's inputs to read
    volts: Map<string, number>;
    warnings: string[];
};

/** What a pin of an Arduino puts out through, roughly: why a real one sags. */
const PIN_OHMS = 25;
/** An input's pull-up inside the chip, about. */
const PULL_UP_OHMS = 35000;
/** What one pin gives for as long as you like, and at the most. */
const PIN_SAFE = 0.02;
const PIN_MOST = 0.04;
/** The gain of each kind of transistor, and its base's drop. */
const TRANSISTORS: Record<string, { gain: number; drop: number }> = {
    bb_npn: { gain: 100, drop: 0.7 },
    bb_tip120: { gain: 1000, drop: 1.4 },
};
/** An LED as bright as it gets, and as much as it takes. */
const LED_FULL = 0.015;
const LED_MOST = 0.03;
/** A battery asked for more than this is shorted, near enough. */
const SHORTED = 2;

const drawn = (id: string): SymbolDef => symbolOf(id)!;

/** Whether there is a circuit of breadboard parts on these items to run. */
export const hasBench = (items: Item[]): boolean =>
    items.some(
        (item) =>
            item.kind === 'symbol' &&
            !!symbolOf(item.symbol)?.sim &&
            !item.hidden,
    );

/**
 * Runs what is built on these items, as `state` says its pins, buttons and
 * knobs are.
 *
 * A pin asked for far more than it can give doesn't give it: its voltage
 * falls away, and the board browns out and starts again, over and over. So
 * what it drives doesn't run -- worked out again with that board's pins let
 * go -- while what the pin was asked for, and the warning, still stand.
 */
const steadyBench = (items: Item[], state: BenchState): Bench => {
    const first = benchOnce(items, state);
    const resetting = items.filter((item) =>
        first.parts
            .get(item.id)
            ?.trouble?.some(
                (trouble) =>
                    trouble.level === 'danger' &&
                    !!trouble.pin &&
                    trouble.pin !== '5V',
            ),
    );

    if (!first.ok || !resetting.length) {
        return first;
    }

    const names = resetting.map((item) => `${wordsOf(item).name}.`);
    const then = benchOnce(items, {
        ...state,
        pins: new Map(
            [...state.pins].filter(
                ([key]) => !names.some((name) => key.startsWith(name)),
            ),
        ),
    });

    if (!then.ok) {
        return first;
    }

    const parts = new Map(then.parts);

    for (const [id, reading] of first.parts) {
        if (reading.trouble) {
            parts.set(id, {
                ...(parts.get(id) ?? { voltage: 0, current: 0 }),
                trouble: [
                    ...reading.trouble,
                    ...(resetting.some((item) => item.id === id)
                        ? [
                              {
                                  level: 'danger' as const,
                                  pin: 'RESET',
                                  tag: 'Resetting',
                              },
                          ]
                        : []),
                ],
            });
        }
    }

    return { ...then, parts, pins: first.pins, warnings: first.warnings };
};

/**
 * Runs what is built on these items, as `state` says its pins, buttons and
 * knobs are -- a pin given a share of 5 V by a sketch (analogWrite) being
 * PWM: switched fully on and off, too fast for a motor or an eye to follow.
 * So it is worked out on and off, and each part shown as it is on average:
 * a motor at half speed for half the time on, not as if the pin gave 2.5 V,
 * which a transistor would take for on.
 */
export const runBench = (items: Item[], state: BenchState): Bench => {
    const pulsed = [...state.pins]
        .filter(
            (entry): entry is [string, number] =>
                typeof entry[1] === 'number' &&
                entry[1] > 0.05 &&
                entry[1] < 4.95,
        )
        // Each on and off of each: no more than eight ways
        .slice(0, 3);

    if (!pulsed.length) {
        return steadyBench(items, state);
    }

    const ways = Array.from({ length: 2 ** pulsed.length }, (_, way) => {
        const pins = new Map(state.pins);
        let weight = 1;

        pulsed.forEach(([key, drive], at) => {
            const on = (way >> at) & 1;
            const duty = drive / 5;

            pins.set(key, on ? 5 : 0);
            weight *= on ? duty : 1 - duty;
        });

        return { weight, bench: steadyBench(items, { ...state, pins }) };
    });

    if (ways.some(({ bench }) => !bench.ok)) {
        return steadyBench(items, state);
    }

    const mean = (read: (bench: Bench) => number | undefined) =>
        ways.reduce(
            (sum, { weight, bench }) => sum + weight * (read(bench) ?? 0),
            0,
        );
    const heaviest = ways.reduce((best, way) =>
        way.weight > best.weight ? way : best,
    ).bench;
    const ids = new Set(ways.flatMap(({ bench }) => [...bench.parts.keys()]));
    const parts = new Map<string, PartReading>();

    for (const id of ids) {
        const read = (bench: Bench) => bench.parts.get(id);
        const some = (field: keyof PartReading) =>
            ways.some(({ bench }) => read(bench)?.[field] !== undefined);
        const seen = new Set<string>();
        const trouble = ways
            .filter(({ weight }) => weight > 0.01)
            .flatMap(({ bench }) => read(bench)?.trouble ?? [])
            .filter((each) => {
                const key = `${each.pin ?? ''}|${each.level}|${each.tag}`;

                return !seen.has(key) && !!seen.add(key);
            });

        parts.set(id, {
            voltage: mean((bench) => read(bench)?.voltage),
            current: mean((bench) => read(bench)?.current),
            ...(some('glow')
                ? { glow: mean((bench) => read(bench)?.glow) }
                : {}),
            ...(some('speed')
                ? { speed: mean((bench) => read(bench)?.speed) }
                : {}),
            ...(read(heaviest)?.state ? { state: read(heaviest)!.state } : {}),
            ...(trouble.length ? { trouble } : {}),
        });
    }

    return {
        ok: true,
        parts,
        // As the sketch drives them, and what each gives on average
        pins: heaviest.pins.map((pin) => {
            const driven = state.pins.get(`${pin.part}.${pin.pin}`);

            return {
                ...pin,
                volts: typeof driven === 'number' ? driven : pin.volts,
                current: mean(
                    (bench) =>
                        bench.pins.find(
                            (each) =>
                                each.part === pin.part && each.pin === pin.pin,
                        )?.current,
                ),
            };
        }),
        volts: new Map(
            [...heaviest.volts.keys()].map((key) => [
                key,
                mean((bench) => bench.volts.get(key)),
            ]),
        ),
        warnings: [...new Set(ways.flatMap(({ bench }) => bench.warnings))],
    };
};

/** What is built, worked out once as it stands. */
const benchOnce = (items: Item[], state: BenchState): Bench => {
    const reading = readCircuit(items);
    const nets: Net[] = reading.nets.map((net) => ({
        name: net.name,
        named: net.named,
        kind: net.kind,
        pins: [],
    }));
    const where = new Map<string, Net>();

    reading.nets.forEach((net, at) => {
        for (const pin of net.pins) {
            where.set(`${pin.part}.${pin.pin}`, nets[at]);
        }
    });

    // A pin joined to nothing is on a net of its own
    const netOf = (part: string, pin: string): Net => {
        const key = `${part}.${pin}`;
        let net = where.get(key);

        if (!net) {
            net = { name: key, named: false, kind: 'wire', pins: [] };
            nets.push(net);
            where.set(key, net);
        }

        return net;
    };

    type Piece = { name: string; symbol: SymbolDef; value: string };
    const pieces: Piece[] = [];
    const add = (name: string, symbol: string, value: string, ends: Net[]) => {
        const piece = { name, symbol: drawn(symbol), value };
        pieces.push(piece);
        piece.symbol.pins.forEach((pin, at) =>
            ends[at]?.pins.push({ part: name, pin: pin.name }),
        );
    };

    const warnings: string[] = reading.problems.filter((text) =>
        text.includes('shorted'),
    );
    // How each transistor is taken to be, until it settles
    const transistors = reading.parts.filter(
        (part) => part.symbol.sim === 'npn',
    );
    const conducting = new Map<string, 'off' | 'on' | number>(
        transistors.map((part) => [part.name, 'off']),
    );
    const arduinoPins: Bench['pins'] = [];
    // Each motor driver's inputs as last read: high or low, ENA with them
    const drivers = reading.parts.filter(
        (part) => part.symbol.sim === 'driver',
    );
    const driving = new Map(
        drivers.map((part) => [
            part.name,
            { in1: false, in2: false, en: false },
        ]),
    );
    // ENA joined to nothing has its jumper on: always enabled
    const jumpered = (name: string) =>
        !reading.nets.some(
            (net) =>
                net.pins.some(
                    (pin) => pin.part === name && pin.pin === 'ENA',
                ) && net.pins.some((pin) => pin.part !== name),
        );

    const build = () => {
        pieces.length = 0;
        nets.forEach((net) => (net.pins = []));
        // The pins of real parts, put back on their nets: the pieces below
        // take their place

        for (const part of reading.parts) {
            const { name, value, item } = part;
            const on = (pin: string) => netOf(name, pin);

            switch (part.symbol.sim) {
                case 'resistor':
                    add(name, 'resistor', value || '220', [on('1'), on('2')]);
                    break;
                case 'led':
                    add(name, 'led', value || 'red', [on('a'), on('k')]);
                    break;
                case 'diode':
                    add(name, 'diode', '0.7V', [on('a'), on('k')]);
                    break;
                case 'motor':
                    add(name, 'motor', value || '15', [on('1'), on('2')]);
                    break;
                case 'battery':
                    add(name, 'battery', value || '3V', [on('-'), on('+')]);
                    break;
                case 'button':
                    add(
                        name,
                        'switch',
                        state.pressed.has(item.id) ? 'closed' : 'open',
                        [on('1'), on('2')],
                    );
                    break;
                // Its inputs barely draw from the pins that drive them; each
                // output is joined to the motor's supply or to ground, as IN1
                // and IN2 say, or let go while ENA is low
                case 'driver': {
                    const ground = on('GND');
                    const supply = on('12V');
                    const now = driving.get(name)!;

                    for (const input of ['IN1', 'IN2', 'ENA']) {
                        add(`${name}_${input}`, 'resistor', '100k', [
                            on(input),
                            ground,
                        ]);
                    }

                    if (now.en || jumpered(name)) {
                        add(`${name}_out1`, 'resistor', '1.5', [
                            on('OUT1'),
                            now.in1 ? supply : ground,
                        ]);
                        add(`${name}_out2`, 'resistor', '1.5', [
                            on('OUT2'),
                            now.in2 ? supply : ground,
                        ]);
                    }

                    break;
                }
                // A servo draws a little from its supply and nothing from its
                // signal, which only says where its arm goes
                case 'servo':
                    add(`${name}_draw`, 'resistor', '500', [
                        on('VCC'),
                        on('GND'),
                    ]);
                    add(`${name}_sig`, 'resistor', '100k', [
                        on('SIG'),
                        on('GND'),
                    ]);
                    break;
                // A motion sensor's OUT: 5 V while it sees motion (a click on
                // it), else pulled low; it draws a little from its supply
                case 'pir':
                    add(`${name}_draw`, 'resistor', '50k', [
                        on('VCC'),
                        on('GND'),
                    ]);

                    if (item.on) {
                        add(`${name}_out`, 'battery', '5V', [
                            on('GND'),
                            on('OUT'),
                        ]);
                    } else {
                        add(`${name}_out`, 'resistor', '10k', [
                            on('OUT'),
                            on('GND'),
                        ]);
                    }

                    break;
                // A light sensor: 1 MΩ in the dark down to 1 kΩ in full light
                case 'ldr': {
                    const light = state.knobs.get(item.id) ?? 0.5;

                    add(
                        name,
                        'resistor',
                        `${Math.round(10 ** (6 - 3 * light))}`,
                        [on('1'), on('2')],
                    );
                    break;
                }
                // Its middle leg to the left one, or slid over, the right
                case 'switch':
                    add(`${name}_left`, 'switch', item.on ? 'open' : 'closed', [
                        on('c'),
                        on('1'),
                    ]);
                    add(
                        `${name}_right`,
                        'switch',
                        item.on ? 'closed' : 'open',
                        [on('c'), on('2')],
                    );
                    break;
                case 'pot': {
                    const ohms = ohmsOf(value) ?? 10000;
                    const turned = Math.min(
                        1,
                        Math.max(0, state.knobs.get(item.id) ?? 0.5),
                    );

                    add(
                        `${name}_1w`,
                        'resistor',
                        String(Math.max(1, ohms * turned)),
                        [on('1'), on('w')],
                    );
                    add(
                        `${name}_w2`,
                        'resistor',
                        String(Math.max(1, ohms * (1 - turned))),
                        [on('w'), on('2')],
                    );
                    break;
                }
                case 'npn': {
                    const kind =
                        TRANSISTORS[part.symbol.id] ?? TRANSISTORS.bb_npn;
                    const now = conducting.get(name);

                    add(`${name}_be`, 'diode', `${kind.drop}V`, [
                        on('b'),
                        on('e'),
                    ]);

                    if (now === 'on') {
                        add(`${name}_ce`, 'resistor', '0.5', [
                            on('c'),
                            on('e'),
                        ]);
                    } else if (typeof now === 'number') {
                        add(`${name}_ce`, 'isource', `${now}`, [
                            on('c'),
                            on('e'),
                        ]);
                    }

                    break;
                }
                case 'arduino': {
                    const ground = on('GND1');
                    ground.kind = 'ground';

                    // Its own supply, from the USB lead: 5V and 3V3 pins
                    for (const [pin, volts, ohms] of [
                        ['5V', 5, 0.2],
                        ['3V3', 3.3, 1],
                    ] as const) {
                        if (where.has(`${name}.${pin}`)) {
                            const inside: Net = {
                                name: `${name}.${pin}~`,
                                named: false,
                                kind: 'wire',
                                pins: [],
                            };
                            nets.push(inside);
                            add(
                                `${name}_${pin}_supply`,
                                'vsource',
                                `${volts}V`,
                                [ground, inside],
                            );
                            add(
                                `${name}_${pin}_out`,
                                'resistor',
                                String(ohms),
                                [inside, on(pin)],
                            );
                        }
                    }

                    // Each pin it drives, behind what a real pin sags by
                    for (const pin of part.symbol.pins) {
                        const drive = state.pins.get(`${name}.${pin.name}`);

                        if (
                            drive === undefined ||
                            drive === null ||
                            !where.has(`${name}.${pin.name}`)
                        ) {
                            continue;
                        }

                        const inside: Net = {
                            name: `${name}.${pin.name}~`,
                            named: false,
                            kind: 'wire',
                            pins: [],
                        };
                        nets.push(inside);
                        // Pulled up, it is held at 5 V by its weak resistor
                        // inside: a button to ground pulls it down
                        add(
                            `${name}_${pin.name}_drive`,
                            'vsource',
                            drive === 'pullup' ? '5V' : `${drive}V`,
                            [ground, inside],
                        );
                        add(
                            `${name}_${pin.name}_pin`,
                            'resistor',
                            String(
                                drive === 'pullup' ? PULL_UP_OHMS : PIN_OHMS,
                            ),
                            [inside, on(pin.name)],
                        );
                    }

                    break;
                }
            }
        }
    };

    let solved = null as ReturnType<typeof solveCircuit> | null;

    for (let round = 0; round < 8; round++) {
        build();
        solved = solveCircuit({
            parts: pieces,
            nets: nets.filter((net) => net.pins.length),
        });

        if (!solved.ok || (!transistors.length && !drivers.length)) {
            break;
        }

        let changed = false;
        const answered = solved;

        // A driver's inputs read as they are now: above half its 5 V is high
        for (const part of drivers) {
            const high = (pin: string) =>
                (answered.nets.get(netOf(part.name, pin)) ?? 0) > 2.5;
            const now = driving.get(part.name)!;
            const next = {
                in1: high('IN1'),
                in2: high('IN2'),
                en: high('ENA'),
            };

            if (
                next.in1 !== now.in1 ||
                next.in2 !== now.in2 ||
                next.en !== now.en
            ) {
                driving.set(part.name, next);
                changed = true;
            }
        }

        for (const part of transistors) {
            const kind = TRANSISTORS[part.symbol.id] ?? TRANSISTORS.bb_npn;
            const base = solved.parts.get(`${part.name}_be`)?.current ?? 0;
            const through = solved.parts.get(`${part.name}_ce`);
            const now = conducting.get(part.name)!;
            const most = kind.gain * Math.max(0, base);
            let next: 'off' | 'on' | number = now;

            if (base < 1e-5) {
                next = 'off';
            } else if (now === 'off') {
                next = 'on';
            } else if (now === 'on' && (through?.current ?? 0) > most) {
                // More than its gain lets through: it holds the current there
                next = most;
            } else if (
                typeof now === 'number' &&
                Math.abs(now - most) > most * 0.01
            ) {
                next = most;
            }

            if (next !== now) {
                conducting.set(part.name, next);
                changed = true;
            }
        }

        if (!changed) {
            break;
        }
    }

    const parts = new Map<string, PartReading>();

    /** Marks what is wrong with a part, for the board to show on it. */
    const troubled = (id: string, trouble: Trouble) => {
        const now = parts.get(id) ?? { voltage: 0, current: 0 };

        parts.set(id, { ...now, trouble: [...(now.trouble ?? []), trouble] });
    };
    const volts = new Map<string, number>();

    if (!solved || !solved.ok) {
        return {
            ok: false,
            error:
                solved && !solved.ok
                    ? /no one answer/.test(solved.error)
                        ? 'It can’t be worked out: a battery or a pin may be wired straight from + to −, which is a short circuit.'
                        : `It can’t be worked out: ${solved.error}.`
                    : 'There is nothing to run.',
            parts,
            pins: [],
            volts,
            warnings,
        };
    }

    const result = solved;
    const answer = (name: string) => result.parts.get(name);
    const at = (net: Net) => result.nets.get(net) ?? 0;

    for (const [key, net] of where) {
        volts.set(key, at(net));
    }

    for (const part of reading.parts) {
        const { name, item } = part;
        const got = answer(name);

        switch (part.symbol.sim) {
            case 'led': {
                const current = got?.current ?? 0;
                parts.set(item.id, {
                    voltage: got?.voltage ?? 0,
                    current,
                    glow: Math.max(0, Math.min(1, current / LED_FULL)),
                });

                if (current > LED_MOST) {
                    troubled(item.id, {
                        level: 'danger',
                        tag: `${Math.round(current * 1000)} mA!`,
                    });
                    warnings.push(
                        `${name} would burn out: about ${Math.round(current * 1000)} mA flows through it, and an LED takes about 20 mA. A resistor in line with it holds the current back: a bigger one, if it has one already.`,
                    );
                } else if ((got?.voltage ?? 0) < -1) {
                    troubled(item.id, { level: 'caution', tag: 'Backwards' });
                    warnings.push(
                        `${name} is in backwards: turn it round, its longer leg to +.`,
                    );
                }

                break;
            }
            case 'motor': {
                const voltage = got?.voltage ?? 0;
                parts.set(item.id, {
                    voltage,
                    current: got?.current ?? 0,
                    speed: Math.max(-2, Math.min(2, voltage / 3)),
                });
                break;
            }
            case 'npn': {
                const now = conducting.get(name);
                const through = answer(`${name}_ce`);
                parts.set(item.id, {
                    voltage: through?.voltage ?? 0,
                    current: through?.current ?? 0,
                    state:
                        now === 'on'
                            ? 'on'
                            : now === 'off'
                              ? 'off'
                              : 'part way',
                });
                break;
            }
            case 'servo': {
                const supply = answer(`${name}_draw`);
                // The pulse on whichever pin its signal is wired to
                const signal = reading.nets
                    .find((net) =>
                        net.pins.some(
                            (pin) => pin.part === name && pin.pin === 'SIG',
                        ),
                    )
                    ?.pins.map((pin) =>
                        state.pulses?.get(`${pin.part}.${pin.pin}`),
                    )
                    .find((pulse) => pulse !== undefined);
                const powered = Math.abs(supply?.voltage ?? 0) > 4;

                parts.set(item.id, {
                    voltage: supply?.voltage ?? 0,
                    current: Math.abs(supply?.current ?? 0),
                    ...(powered && signal !== undefined
                        ? {
                              angle: Math.round(
                                  Math.min(
                                      180,
                                      Math.max(
                                          0,
                                          ((signal - 0.544) / (2.4 - 0.544)) *
                                              180,
                                      ),
                                  ),
                              ),
                          }
                        : {}),
                });
                break;
            }
            case 'driver': {
                const now = driving.get(name)!;
                const on = now.en || jumpered(name);
                const out = answer(`${name}_out1`);

                parts.set(item.id, {
                    voltage: out?.voltage ?? 0,
                    current: Math.abs(out?.current ?? 0),
                    mode: !on
                        ? 'coasting'
                        : now.in1 === now.in2
                          ? 'brake'
                          : now.in1
                            ? 'forward'
                            : 'backward',
                });
                break;
            }
            case 'battery': {
                const current = Math.abs(got?.current ?? 0);
                parts.set(item.id, { voltage: got?.voltage ?? 0, current });

                if (current > SHORTED) {
                    troubled(item.id, {
                        level: 'danger',
                        tag: `Shorted: ${current.toFixed(1)} A`,
                    });
                    warnings.push(
                        `${name} is shorted: about ${current.toFixed(1)} A flows straight from its + to its −. Find the wire that joins them with nothing in between.`,
                    );
                }

                break;
            }
            case 'arduino': {
                for (const pin of part.symbol.pins) {
                    const key = `${name}.${pin.name}`;

                    if (
                        !where.has(key) ||
                        // Wired to something else, not only to its own
                        // other name (SDA is A4)
                        !reading.nets.some(
                            (net) =>
                                net.pins.some(
                                    (each) =>
                                        each.part === name &&
                                        each.pin === pin.name,
                                ) &&
                                net.pins.some((each) => each.part !== name),
                        )
                    ) {
                        continue;
                    }

                    const driven = state.pins.get(key) ?? null;
                    const drive = typeof driven === 'number' ? driven : null;
                    const current = Math.abs(
                        answer(`${name}_${pin.name}_pin`)?.current ?? 0,
                    );

                    if (
                        /^(GND\d|5V|3V3|VIN|NC|IOREF|RESET|AREF)$/.test(
                            pin.name,
                        )
                    ) {
                        if (pin.name === '5V') {
                            const supply = Math.abs(
                                answer(`${name}_5V_out`)?.current ?? 0,
                            );

                            if (supply > 0.45) {
                                troubled(item.id, {
                                    level: 'danger',
                                    pin: '5V',
                                    tag: `${supply.toFixed(2)} A!`,
                                });
                                warnings.push(
                                    `${name}'s 5V pin is asked for ${supply.toFixed(2)} A: from USB it gives about 0.5 A. Give the motors a battery of their own.`,
                                );
                            }
                        }

                        continue;
                    }

                    arduinoPins.push({
                        part: name,
                        pin: pin.name,
                        volts: drive,
                        current,
                    });

                    if (current > PIN_MOST) {
                        troubled(item.id, {
                            level: 'danger',
                            pin: pin.name,
                            tag: `${Math.round(current * 1000)} mA!`,
                        });
                        warnings.push(
                            `${name} pin ${pin.name} is asked for ${Math.round(current * 1000)} mA: a pin gives 20 mA safely and 40 mA at the most, and would be damaged. It can't give it: its voltage falls away and the board keeps resetting, so what it drives won't run. Drive this through a transistor.`,
                        );
                    } else if (current > PIN_SAFE) {
                        troubled(item.id, {
                            level: 'caution',
                            pin: pin.name,
                            tag: `${Math.round(current * 1000)} mA`,
                        });
                        warnings.push(
                            `${name} pin ${pin.name} gives ${Math.round(current * 1000)} mA, more than the 20 mA a pin should give for long.`,
                        );
                    }
                }

                break;
            }
            default:
                parts.set(item.id, {
                    voltage: got?.voltage ?? 0,
                    current: got?.current ?? 0,
                });
        }
    }

    // A part with one leg joined and another joined to nothing: on a
    // breadboard, a leg one row off -- the commonest slip of all. Said on that
    // leg; a part not wired in at all is still being placed, and isn't
    const netWith = (part: string, pin: string) =>
        reading.nets.find((net) =>
            net.pins.some((each) => each.part === part && each.pin === pin),
        );
    const alone = (part: string, pin: string) =>
        (netWith(part, pin)?.pins ?? []).every((each) => each.part === part);

    for (const row of reading.parts) {
        const symbol = row.symbol;

        // An Uno, a driver board, a switch's other side and a pot used as a
        // rheostat have legs that are rightly left alone
        if (
            !symbol.real ||
            !symbol.sim ||
            ['arduino', 'driver', 'switch', 'pot'].includes(symbol.sim)
        ) {
            continue;
        }

        // Its legs, those joined inside it (a button's two sides) as one
        const legs = symbol.pins.flatMap((pin) => {
            const bus = symbol.buses?.find((each) => each.includes(pin.name));

            return !bus ? [[pin.name]] : bus[0] === pin.name ? [bus] : [];
        });
        const loose = legs.filter((leg) =>
            leg.every((pin) => alone(row.name, pin)),
        );

        if (!loose.length || loose.length === legs.length) {
            continue;
        }

        for (const [leg] of loose) {
            troubled(row.item.id, {
                level: 'caution',
                pin: leg,
                tag: 'Joined to nothing',
            });
            warnings.push(
                `${row.name}'s leg ${leg} is joined to nothing, so nothing flows through ${row.name}. Put it in a row with what it should meet, or wire that row in.`,
            );
        }
    }

    // A battery with something wired to it and nothing flowing: the loop
    // from its + round to its − isn't closed. Not where something is meant
    // to stop it -- a button let go, a transistor off, an Uno's pin
    const switched = reading.parts.some((row) =>
        ['button', 'npn', 'arduino'].includes(row.symbol.sim ?? ''),
    );

    for (const row of switched ? [] : reading.parts) {
        if (
            row.symbol.sim === 'battery' &&
            (parts.get(row.item.id)?.current ?? 0) < 1e-6 &&
            !alone(row.name, '+') &&
            !warnings.some((text) => text.includes('is joined to nothing'))
        ) {
            troubled(row.item.id, { level: 'caution', tag: 'Nothing flows' });
            warnings.push(
                `Nothing flows from ${row.name}: the loop from its + round to its − isn't closed. Follow it round, part to part -- a leg one row off breaks it.`,
            );
        }
    }

    return { ok: true, parts, pins: arduinoPins, volts, warnings };
};
