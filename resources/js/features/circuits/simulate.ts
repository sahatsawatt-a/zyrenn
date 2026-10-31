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
import {
    quantity,
    solveCircuit,
    written,
} from '@/features/boards/circuit/solve';
import { symbolOf, wordsOf } from '@/features/boards/circuit/symbols';
import type { SymbolDef } from '@/features/boards/circuit/symbols';
import type { Item } from '@/features/boards/model/items';
import { ohmsOf } from './bands';
import { boardOf, logicOf } from './boards';
import {
    BULB_BLOWS,
    BULB_DARK,
    BULB_HOT,
    BULB_WARM,
    bulbFor,
    bulbGlow,
    bulbLife,
    bulbOhms,
    bulbRating,
    coldOhms,
} from './bulbs';
import {
    amountOf,
    limitsFor,
    recordOf,
    toleranceOf,
    variantOf,
} from './catalogue';
import type { Limits } from './catalogue';
import {
    WATTS,
    batteriesBy,
    said,
    short,
    quarterTurned,
    swappedWires,
    turnedRound,
    valueAtLeast,
    withValue,
    asOther,
} from './fixes';
import type { Change, Fix } from './fixes';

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
    // Time going by: each capacitor's charge, in volts from its first leg to
    // its second, by item id, as it was \`step\` seconds ago. Without a step
    // the circuit is worked out as it stands once settled, every capacitor
    // charged and passing nothing
    charges?: Map<string, number>;
    step?: number;
    // Each motor as it starts, not yet turning: worked out to see what its
    // surge does to the rest (steadyBench)
    starting?: boolean;
    // Resistors taken as so many times their value, by item id: somewhere
    // within their tolerance (withTolerance)
    nudged?: Map<string, number>;
    // Worked out at the values as written only: no tolerance pass
    exact?: boolean;
    // On AC: the moment it is worked out at, in seconds, each inductor's
    // current a step ago by item id, what each piece carried over the last
    // cycle -- its rms current and mean heat, which ratings are of -- and
    // each bulb's rms volts, which its filament is as hot as
    time?: number;
    currents?: Map<string, number>;
    cycle?: Map<string, { rms: number; power: number }>;
    warm?: Map<string, number>;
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
    // An LED: how brightly it glows, 0 to 1. A bulb: its light against its
    // rating's, more than 1 over its volts
    glow?: number;
    // A motor: how fast it turns against its full speed, signed by direction
    speed?: number;
    // A transistor: whether it lets current through
    state?: 'on' | 'off' | 'part way';
    // A servo: the angle its arm is told to, by the pulses on its signal
    angle?: number;
    // A motor driver: which way it drives its motor, or that it lets it go
    mode?: 'forward' | 'backward' | 'brake' | 'coasting';
    // A battery: how many hours it would last at this draw
    lasts?: number;
    // How far its current and voltage may be from these, its resistors
    // anywhere within their tolerance: lowest and highest
    spread?: { current: [number, number]; voltage: [number, number] };
    // On AC, over a cycle, as a meter reads it: rms volts and amps, the
    // highest volts either way, the mean (what is left once smoothed) and
    // how far it swings (a smoothed supply's ripple)
    ac?: {
        rms: number;
        current: number;
        peak: number;
        mean: number;
        ripple: number;
    };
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
    // How to put right what the warnings say: in words, and a change to make
    fixes: Fix[];
    // With time going by: each capacitor's charge now, by item id, and
    // whether any is still changing -- worth working out again in a moment
    charges?: Map<string, number>;
    settling?: boolean;
    // Each inductor's current now, by item id; on AC, where the cycle got
    // to, what each piece carried over it and each bulb's rms volts -- to
    // carry on from -- and each part's volts through the cycle, for a scope
    currents?: Map<string, number>;
    time?: number;
    cycle?: Map<string, { rms: number; power: number }>;
    warm?: Map<string, number>;
    waves?: Map<string, number[]>;
    period?: number;
    // What this run pushes past what it survives: the page breaks them, kept
    // on the item (\`broken\`) until each is replaced
    breaks?: Break[];
};

/** A part, or one pin of an Arduino, past what it survives. */
export type Break = { item: string; name: string; what: string };

/** An AC adapter's value, "9V 50Hz": its rms volts and how many times a second it swings. */
export const acOf = (value: string) => ({
    volts: Number(/(\d+(?:\.\d+)?)\s*V\b/i.exec(value)?.[1] ?? 9),
    hertz: Number(/(\d+(?:\.\d+)?)\s*Hz\b/i.exec(value)?.[1] ?? 50),
});

/**
 * Whether a capacitor is still charging: by how fast, not by how much a step,
 * which would stop a slow one short of full at the page's sixty a second.
 * 2 mV a second: a 10 s one is left within 20 mV.
 */
const charging = (now: number, was: number, step: number) =>
    Math.abs(now - was) / step > 0.002;

/** What a motor's start does to a part, for a moment (steadyBench). */
type Surge = {
    item: string;
    name: string;
    tag: string;
    text: string;
    fix?: string;
};

// A board's pins -- what they sag by, give and take -- are its profile's (boards.ts)
/** The gain of each kind of transistor, and its base's drop. */
const TRANSISTORS: Record<string, { gain: number; drop: number }> = {
    bb_npn: { gain: 100, drop: 0.7 },
    bb_tip120: { gain: 1000, drop: 1.4 },
};
/** An LED as bright as it gets, and as much as it takes (its record's peak). */
const LED_FULL = 0.015;
const ledMost = () => amountOf(recordOf('bb_led')?.peaks?.current) ?? 0.03;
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
    const bench = runningBench(items, state);

    return bench.ok
        ? withBroken(items, state, withStarts(items, state, bench))
        : bench;
};

// What each kind of part does when it breaks, said of it
const BROKE: Record<string, [tag: string, said: (name: string) => string]> = {
    led: [
        'Burnt out',
        (name) =>
            `${name} has burnt out: more current went through it than it can take. It stays dark, passing nothing, until it is replaced.`,
    ],
    diode: [
        'Burnt out',
        (name) =>
            `${name} has burnt out: more current went through it than it can take. It passes nothing until it is replaced.`,
    ],
    resistor: [
        'Burnt out',
        (name) =>
            `${name} has burnt out: it got far hotter than it can take, and broke inside. Nothing goes through it until it is replaced.`,
    ],
    capacitor: [
        'Burst',
        (name) =>
            `${name} has burst: put in backwards, it swelled and split open. It holds nothing until it is replaced.`,
    ],
    lamp: [
        'Blown',
        (name) =>
            `${name} has blown: with far more volts across it than it is made for, its filament melted through. It stays dark, passing nothing, until it is replaced.`,
    ],
    npn: [
        'Shorted',
        (name) =>
            `${name} has failed shorted, as transistors mostly do: its collector and emitter are joined, so what it switches stays on, whatever its base does, until it is replaced.`,
    ],
};

/**
 * What is broken said, each with what broke it -- worked out as if it were
 * whole, so the cause's fix comes first ("Make R1 220 Ω") -- and then the
 * change that puts a new one in.
 */
const withBroken = (
    items: Item[],
    state: BenchState,
    bench: Bench,
    // How it is worked out whole: as it runs on DC, by cycles on AC
    whole: (items: Item[], state: BenchState) => Bench = runningBench,
): Bench => {
    const broken = items.filter(
        (item) => item.kind === 'symbol' && item.broken?.length,
    );

    if (!broken.length) {
        return bench;
    }

    const asWhole = whole(
        items.map((item) =>
            item.broken?.length ? { ...item, broken: [] } : item,
        ),
        state,
    );
    const parts = new Map(bench.parts);
    const warnings: string[] = [];
    const fixes: Fix[] = [];

    for (const item of broken) {
        const name = wordsOf(item).name;
        const sim = symbolOf(item.symbol)?.sim ?? '';
        const replace = {
            label: `Replace ${name}`,
            edits: [{ item: item.id, patch: { broken: [] } }],
        };
        const said = (item.broken ?? []).map((what) =>
            what === 'part'
                ? {
                      tag: BROKE[sim]?.[0] ?? 'Broken',
                      pin: undefined,
                      text:
                          BROKE[sim]?.[1](name) ??
                          `${name} is broken, and does nothing until it is replaced.`,
                  }
                : {
                      tag: 'Dead',
                      pin: what,
                      text: `${name} pin ${what} is dead: it was asked for more than the 40 mA a pin can give, and gave out. It drives and reads nothing now: use another pin, or put in a new board.`,
                  },
        );

        for (const { tag, pin, text } of said) {
            const now = parts.get(item.id) ?? { voltage: 0, current: 0 };

            parts.set(item.id, {
                ...now,
                trouble: [
                    ...(now.trouble ?? []),
                    { level: 'danger', tag, ...(pin ? { pin } : {}) },
                ],
            });
            warnings.push(text);
            // What broke it, as it would be whole: its own fixes, and those
            // said of what it was on
            const about = pin ? `${name} pin ${pin} ` : `${name} `;
            const causes = asWhole.fixes.filter(
                (fix) =>
                    !bench.warnings.includes(fix.problem) &&
                    (pin
                        ? fix.problem.startsWith(about)
                        : fix.name === name || fix.problem.startsWith(about)),
            );

            for (const cause of causes) {
                fixes.push({ ...cause, problem: text });
            }

            fixes.push({
                item: item.id,
                name,
                problem: text,
                fix: causes.length
                    ? `Then put in a new ${pin ? 'board' : name}: with what broke it put right, it won't break again.`
                    : `Put in a new ${pin ? 'board' : name}.`,
                change: {
                    ...replace,
                    label: pin ? `Replace ${name}` : replace.label,
                },
            });
        }
    }

    return {
        ...bench,
        parts,
        warnings: [...warnings, ...bench.warnings],
        fixes: [...fixes, ...bench.fixes].filter(
            (fix, at, all) =>
                all.findIndex(
                    (each) =>
                        each.problem === fix.problem && each.fix === fix.fix,
                ) === at,
        ),
    };
};

/**
 * A motor, starting, draws several times what it does turning, and a bulb
 * switched on, cold, about ten times what it does lit (each's record's
 * \`start\`): what that surge does to the rest -- a transistor past the most it
 * survives, the board's 5V pin -- worked out with every motor stood still
 * and every bulb cold, and said as being for a moment. Not what is said
 * already as it runs.
 */
const withStarts = (items: Item[], state: BenchState, bench: Bench): Bench => {
    const turning = items.some(
        (item) =>
            ['motor', 'lamp'].includes(symbolOf(item.symbol)?.sim ?? '') &&
            Math.abs(bench.parts.get(item.id)?.current ?? 0) > 0.005,
    );

    if (!turning) {
        return bench;
    }

    const start = benchOnce(items, { ...state, starting: true });
    const surges = (start.ok ? (start.surges ?? []) : []).filter(
        (surge) =>
            !bench.parts
                .get(surge.item)
                ?.trouble?.some((each) => each.level === 'danger'),
    );

    if (!surges.length) {
        return bench;
    }

    const parts = new Map(bench.parts);

    for (const surge of surges) {
        const now = parts.get(surge.item) ?? { voltage: 0, current: 0 };

        parts.set(surge.item, {
            ...now,
            trouble: [
                ...(now.trouble ?? []),
                { level: 'caution', tag: surge.tag },
            ],
        });
    }

    return {
        ...bench,
        parts,
        warnings: [...bench.warnings, ...surges.map((surge) => surge.text)],
        fixes: [
            ...bench.fixes,
            ...surges.flatMap((surge) =>
                surge.fix
                    ? [
                          {
                              item: surge.item,
                              name: surge.name,
                              problem: surge.text,
                              fix: surge.fix,
                          },
                      ]
                    : [],
            ),
        ],
    };
};

/** As it runs: an overloaded board's pins let go while it resets. */
const runningBench = (items: Item[], state: BenchState): Bench => {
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

    return {
        ...then,
        parts,
        pins: first.pins,
        warnings: first.warnings,
        fixes: first.fixes,
        breaks: first.breaks,
    };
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
    // On AC, cycle by cycle: a cycle a frame on the page, else till settled
    if (acIn(items)) {
        return state.step
            ? pageCycle(items, state)
            : settledCycles(items, state);
    }

    const bench = averagedBench(items, state);

    // Stepped through time, it is worked out a frame at a time: the page
    // asks for the resistors' tolerance once it has settled (withTolerance)
    return state.step || state.exact
        ? bench
        : withTolerance(items, state, bench);
};

/** The AC adapter on the board, if there is one: what makes it run on AC. */
const acIn = (items: Item[]) =>
    items.find(
        (item) => item.kind === 'symbol' && symbolOf(item.symbol)?.sim === 'ac',
    );

/** Steps a cycle is worked out in: enough for its shape, few enough for a frame. */
const STEPS_PER_CYCLE = 40;

/**
 * One cycle of an AC circuit, from where the last left off: worked out step
 * by step through it, each capacitor and inductor carried from one step to
 * the next, and read as a meter reads AC -- each part's mean, rms, peak and
 * swing, its volts through the cycle for a scope -- and held to what heats
 * it (its rms current and mean heat over the cycle before). What is wrong at
 * any moment of it is said once, as it is at its worst.
 */
const cycleBench = (items: Item[], state: BenchState): Bench => {
    const { hertz } = acOf(wordsOf(acIn(items)!).value);
    const period = 1 / hertz;
    const step = period / STEPS_PER_CYCLE;
    const start = state.time ?? 0;
    let charges = state.charges ?? new Map<string, number>();
    let currents = state.currents ?? new Map<string, number>();
    const runs: ReturnType<typeof benchOnce>[] = [];

    for (let at = 1; at <= STEPS_PER_CYCLE; at++) {
        const one = benchOnce(items, {
            ...state,
            step,
            time: start + at * step,
            charges,
            currents,
        });

        if (!one.ok) {
            return one;
        }

        runs.push(one);
        charges = one.charges ?? charges;
        currents = one.currents ?? currents;
    }

    const mean = (values: number[]) =>
        values.reduce((all, each) => all + each, 0) / (values.length || 1);
    const rms = (values: number[]) =>
        Math.sqrt(mean(values.map((each) => each * each)));
    // A sentence or tag the same but for its numbers, said at its worst
    const shape = (text: string) => text.replace(/-?\d+(?:\.\d+)?/g, '#');
    // Its first amount, not a name's number ("D1")
    const size = (text: string) =>
        Math.abs(Number(/(?:^|\s)(-?\d+(?:\.\d+)?)/.exec(text)?.[1] ?? 0));
    const worst = new Map<string, { text: string; run: number }>();

    runs.forEach((one, run) =>
        one.warnings.forEach((text) => {
            const was = worst.get(shape(text));

            if (!was || size(text) > size(was.text)) {
                worst.set(shape(text), { text, run });
            }
        }),
    );

    const ids = new Set(runs.flatMap((one) => [...one.parts.keys()]));
    const parts = new Map<string, PartReading>();
    const waves = new Map<string, number[]>();

    for (const id of ids) {
        const readings = runs
            .map((one) => one.parts.get(id))
            .filter((each): each is PartReading => !!each);
        const volts = readings.map((each) => each.voltage);
        const amps = readings.map((each) => each.current);
        const last = readings[readings.length - 1];
        const tags = new Map<string, Trouble>();

        for (const trouble of readings.flatMap((each) => each.trouble ?? [])) {
            const key = `${trouble.pin ?? ''}|${trouble.level}|${shape(trouble.tag)}`;
            const was = tags.get(key);

            if (!was || size(trouble.tag) > size(was.tag)) {
                tags.set(key, trouble);
            }
        }

        const some = (field: 'glow' | 'speed') =>
            readings.some((each) => each[field] !== undefined)
                ? { [field]: mean(readings.map((each) => each[field] ?? 0)) }
                : {};

        waves.set(id, volts);
        parts.set(id, {
            ...last,
            voltage: mean(volts),
            current: mean(amps),
            ...some('glow'),
            ...some('speed'),
            ac: {
                rms: rms(volts),
                current: rms(amps),
                peak: Math.max(0, ...volts.map(Math.abs)),
                mean: mean(volts),
                ripple: Math.max(...volts) - Math.min(...volts),
            },
            trouble: tags.size ? [...tags.values()] : undefined,
        });
    }

    // What each piece carried over the cycle, and each bulb's rms volts:
    // what the next cycle is held to and lit by
    const pieces = new Set(
        runs.flatMap((one) => [...(one.flows?.keys() ?? [])]),
    );
    const cycle = new Map(
        [...pieces].map((key) => {
            const flowed = runs.map(
                (one) => one.flows?.get(key) ?? { current: 0, power: 0 },
            );

            return [
                key,
                {
                    rms: rms(flowed.map((each) => each.current)),
                    power: mean(flowed.map((each) => Math.abs(each.power))),
                },
            ];
        }),
    );
    const warm = new Map(
        items.flatMap((item) =>
            symbolOf(item.symbol)?.sim === 'lamp' && parts.get(item.id)?.ac
                ? [[wordsOf(item).name, parts.get(item.id)!.ac!.rms] as const]
                : [],
        ),
    );
    // Still changing: a capacitor or a coil not yet where the last cycle
    // left it, a bulb not yet as hot, or the first cycle, held to nothing yet
    const moved = (now: Map<string, number>, was?: Map<string, number>) =>
        [...now].some(
            ([key, value]) =>
                Math.abs(value - (was?.get(key) ?? 0)) >
                0.002 * Math.max(1, Math.abs(value)),
        );
    const settling =
        !state.cycle ||
        moved(charges, state.charges) ||
        moved(currents, state.currents) ||
        moved(warm, state.warm);
    const texts = [...worst.values()].map((each) => each.text);
    const last = runs[runs.length - 1];

    return {
        ok: true,
        parts,
        pins: last.pins.map((pin) => ({
            ...pin,
            current: mean(
                runs.map(
                    (one) =>
                        one.pins.find(
                            (each) =>
                                each.part === pin.part && each.pin === pin.pin,
                        )?.current ?? 0,
                ),
            ),
        })),
        volts: new Map(
            [...last.volts.keys()].map((key) => [
                key,
                mean(runs.map((one) => one.volts.get(key) ?? 0)),
            ]),
        ),
        warnings: texts,
        fixes: [...worst.values()].flatMap(({ text, run }) =>
            runs[run].fixes.filter((fix) => fix.problem === text),
        ),
        ...(() => {
            const breaks = runs
                .flatMap((one) => one.breaks ?? [])
                .filter(
                    (one, at, all) =>
                        all.findIndex(
                            (each) =>
                                each.item === one.item &&
                                each.what === one.what,
                        ) === at,
                );

            return breaks.length ? { breaks } : {};
        })(),
        charges,
        currents,
        time: start + period,
        cycle,
        warm,
        waves,
        period,
        settling,
    };
};

/** Cycles run from switching on until nothing changes from one to the next. */
const cyclesTillSettled = (
    items: Item[],
    state: BenchState,
    most = 400,
): Bench => {
    let bench = cycleBench(items, { ...state, step: 1 });

    for (let at = 1; at < most && bench.ok && bench.settling; at++) {
        bench = cycleBench(items, {
            ...state,
            step: 1,
            charges: bench.charges,
            currents: bench.currents,
            time: bench.time,
            cycle: bench.cycle,
            warm: bench.warm,
        });
    }

    return bench;
};

/** Settled cycles, with what is broken said as on DC. */
const settledCycles = (items: Item[], state: BenchState): Bench =>
    withBroken(
        items,
        state,
        cyclesTillSettled(items, state),
        cyclesTillSettled,
    );

/** A cycle where the last left off, the page's, carried on from as it is. */
const pageCycle = (items: Item[], state: BenchState): Bench => {
    const bench = cycleBench(items, state);

    return bench.settling
        ? bench
        : withBroken(items, state, bench, (whole, now) =>
              cycleBench(whole, {
                  ...now,
                  charges: bench.charges,
                  currents: bench.currents,
                  cycle: bench.cycle,
                  warm: bench.warm,
                  time: bench.time,
              }),
          );
};

/** Worked out as `state` drives its pins, PWM as the mean of its ways. */
const averagedBench = (items: Item[], state: BenchState): Bench => {
    // A share of what its board gives HIGH: 5 V on an Uno, 3.3 on an ESP32
    const pulsed = [...state.pins]
        .filter(
            (entry): entry is [string, number] =>
                typeof entry[1] === 'number' &&
                entry[1] > 0.05 &&
                entry[1] < logicOf(items, entry[0]) - 0.05,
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
            const high = logicOf(items, key);
            const duty = drive / high;

            pins.set(key, on ? high : 0);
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
            // What it holds over its mean draw
            ...(some('lasts')
                ? {
                      lasts:
                          1 /
                          mean((bench) => {
                              const lasts = read(bench)?.lasts;

                              return lasts ? 1 / lasts : 0;
                          }),
                  }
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
        // Whatever breaks in any way it runs for a while
        breaks: ways
            .filter(({ weight }) => weight > 0.01)
            .flatMap(({ bench }) => bench.breaks ?? [])
            .filter(
                (one, at, all) =>
                    all.findIndex(
                        (each) =>
                            each.item === one.item && each.what === one.what,
                    ) === at,
            ),
        // Charged as each way would, on average: it follows the pulses' mean
        ...(state.step
            ? (() => {
                  const charges = new Map(
                      [...(heaviest.charges?.keys() ?? [])].map((id) => [
                          id,
                          mean((bench) => bench.charges?.get(id)),
                      ]),
                  );

                  return {
                      charges,
                      settling: [...charges].some(([id, volts]) =>
                          charging(
                              volts,
                              state.charges?.get(id) ?? 0,
                              state.step!,
                          ),
                      ),
                  };
              })()
            : {}),
        // Each warning's fixes once, as its first way of running said them
        fixes: ways
            .flatMap(({ bench }) => bench.fixes)
            .filter(
                (fix, at, all) =>
                    all.findIndex(
                        (each) =>
                            each.problem === fix.problem &&
                            each.fix === fix.fix,
                    ) === at,
            ),
    };
};

/**
 * The circuit so many seconds after it is switched on, every capacitor flat
 * to begin with: stepped through the time as the page does as it runs, for
 * those who can't watch it (MCP's get-circuit-bench "after").
 */
export const benchAfter = (
    items: Item[],
    state: BenchState,
    seconds: number,
): Bench => {
    // On AC, so many whole cycles
    const source = acIn(items);

    if (source) {
        const cycles = Math.max(
            1,
            Math.min(
                600,
                Math.round(seconds * acOf(wordsOf(source).value).hertz),
            ),
        );
        let bench = cycleBench(items, { ...state, step: 1 });

        for (let at = 1; at < cycles && bench.ok; at++) {
            bench = cycleBench(items, {
                ...state,
                step: 1,
                charges: bench.charges,
                currents: bench.currents,
                time: bench.time,
                cycle: bench.cycle,
                warm: bench.warm,
            });
        }

        return bench;
    }

    const steps = 200;
    const step = Math.max(seconds, 1e-6) / steps;
    let charges = new Map<string, number>();
    let bench = runBench(items, { ...state, charges, step });

    for (let at = 1; at < steps && bench.ok; at++) {
        charges = bench.charges ?? charges;
        bench = runBench(items, { ...state, charges, step });
    }

    return bench;
};

/** Resistors held to their tolerance at once, and the edges worked out. */
const TOLERANCE_MOST = 10;
const EDGES_MOST = 8;

/**
 * Real resistors are only so near their value -- ±5% for the usual gold
 * band, ±1% for a close one. Each is worked out a little off on its own, to
 * see what every reading follows it by, and each part given its spread: what
 * its resistors could make of it, all off the worst way. Where something
 * moves, the circuit is worked out at that edge -- every resistor off the way
 * that raises it, and the way that lowers it -- and what would harm
 * something there, or leave an input reading either way, and doesn't as
 * written, is said as a caution, with the resistor to blame and how to be
 * clear of it. A part only past its rating at an edge is not: ratings
 * leave room. Nothing breaks from it.
 */
export const withTolerance = (
    items: Item[],
    state: BenchState,
    bench: Bench,
): Bench => {
    if (!bench.ok || state.exact || state.starting) {
        return bench;
    }

    const resistors = items
        .flatMap((item) => {
            if (
                item.kind !== 'symbol' ||
                symbolOf(item.symbol)?.sim !== 'resistor' ||
                item.broken?.length
            ) {
                return [];
            }

            const { name, value } = wordsOf(item);
            const share = toleranceOf(item.symbol ?? '', value);
            const ohms = quantity(value || '220');

            return share && ohms
                ? [{ item, name, value: value || '220', share, ohms }]
                : [];
        })
        .slice(0, TOLERANCE_MOST);

    if (!resistors.length) {
        return bench;
    }

    const run = (nudged: Map<string, number>) =>
        runBench(items, { ...state, exact: true, nudged });
    // Each reading by what it is: a part's current or voltage, a pin's
    // current, the volts on a pin
    const readings = (one: Bench) => {
        const read = new Map<string, number>();

        for (const [id, part] of one.parts) {
            read.set(`${id}|current`, part.current);
            read.set(`${id}|voltage`, part.voltage);
        }

        for (const pin of one.pins) {
            read.set(`pin|${pin.part}.${pin.pin}`, pin.current);
        }

        for (const [key, volts] of one.volts) {
            read.set(`at|${key}`, volts);
        }

        return read;
    };
    const base = readings(bench);
    // What each reading follows each resistor by, at the top of its tolerance
    const follows = resistors.map((resistor) => {
        const off = run(new Map([[resistor.item.id, 1 + resistor.share]]));
        const read = off.ok ? readings(off) : base;

        return new Map(
            [...base].map(([key, was]) => [key, (read.get(key) ?? was) - was]),
        );
    });
    const reach = (key: string) =>
        follows.reduce((all, each) => all + Math.abs(each.get(key) ?? 0), 0);

    const parts = new Map(bench.parts);

    for (const [id, part] of bench.parts) {
        const current = reach(`${id}|current`);
        const voltage = reach(`${id}|voltage`);

        if (
            current > Math.abs(part.current) * 0.002 + 1e-7 ||
            voltage > Math.abs(part.voltage) * 0.002 + 1e-5
        ) {
            parts.set(id, {
                ...part,
                spread: {
                    current: [part.current - current, part.current + current],
                    voltage: [part.voltage - voltage, part.voltage + voltage],
                },
            });
        }
    }

    // The edges worth working out, each once: what moves most first
    const moving = [...base.keys()]
        .filter((key) => !key.endsWith('|voltage'))
        .map((key) => ({
            key,
            by: reach(key) / (Math.abs(base.get(key) ?? 0) + 1e-6),
        }))
        .filter(({ by }) => by > 0.01)
        .sort((a, b) => b.by - a.by);
    const edges = new Map<string, { signs: number[]; key: string }>();

    for (const { key } of moving) {
        for (const way of [1, -1]) {
            const signs = follows.map(
                (each) => Math.sign(each.get(key) ?? 0) * way,
            );
            const id = signs.join(',');

            if (signs.some(Boolean) && !edges.has(id)) {
                edges.set(id, { signs, key });
            }
        }
    }

    const known = new Set(bench.warnings);
    // What is said of each part and pin as written, worst first: an edge
    // says only what is worse
    const marked = new Map<string, 'danger' | 'caution'>();

    for (const [id, part] of bench.parts) {
        for (const each of part.trouble ?? []) {
            const at = `${id}|${each.pin ?? ''}`;

            if (marked.get(at) !== 'danger') {
                marked.set(at, each.level);
            }
        }
    }
    const warnings: string[] = [];
    const fixes: Fix[] = [];
    const nudgedAt = (signs: number[], share?: number) =>
        new Map(
            resistors.flatMap((resistor, at) =>
                signs[at]
                    ? ([
                          [
                              resistor.item.id,
                              1 + signs[at] * (share ?? resistor.share),
                          ],
                      ] as [string, number][])
                    : [],
            ),
        );

    for (const { signs, key } of [...edges.values()].slice(0, EDGES_MOST)) {
        const edge = run(nudgedAt(signs));

        if (!edge.ok) {
            continue;
        }

        for (const [id, part] of edge.parts) {
            for (const trouble of part.trouble ?? []) {
                const at = `${id}|${trouble.pin ?? ''}`;
                const item = items.find((each) => each.id === id);

                // What harms something, or leaves an input reading either
                // way: not a part merely past its rating at an edge
                if (
                    marked.get(at) === 'danger' ||
                    (marked.get(at) === 'caution' &&
                        trouble.level !== 'danger') ||
                    !item ||
                    (trouble.level !== 'danger' &&
                        !(trouble.pin && /\d V$/.test(trouble.tag)))
                ) {
                    continue;
                }

                const name = wordsOf(item).name;
                const text = edge.warnings.find(
                    (warning) =>
                        !known.has(warning) &&
                        (trouble.pin
                            ? warning.startsWith(
                                  `${name} pin ${trouble.pin} `,
                              ) ||
                              warning.startsWith(`${name}'s ${trouble.pin} `)
                            : warning.startsWith(`${name} `)),
                );

                if (!text) {
                    continue;
                }

                marked.set(at, 'danger');
                // To blame: the resistors off at this edge that move it most
                const blame = resistors
                    .map((resistor, index) => ({
                        resistor,
                        sign: signs[index],
                        by: Math.abs(follows[index].get(key) ?? 0),
                    }))
                    .filter(({ sign }) => sign)
                    .sort((a, b) => b.by - a.by)
                    .slice(0, 2);
                const how = blame
                    .map(
                        ({ resistor, sign }) =>
                            `${resistor.name} is ${Math.round(resistor.share * 100)}% ${sign > 0 ? 'over' : 'under'} its ${said(resistor.ohms, 'Ω')} (${written(resistor.ohms * (1 + sign * resistor.share), 'Ω')})`,
                    )
                    .join(' and ');
                const within = Math.round(blame[0].resistor.share * 100);
                const problem = `If ${how}, as a ±${within}% resistor may be: ${text}`;

                warnings.push(problem);
                const now = parts.get(id) ?? { voltage: 0, current: 0 };
                parts.set(id, {
                    ...now,
                    trouble: [
                        ...(now.trouble ?? []),
                        {
                            level: 'caution',
                            ...(trouble.pin ? { pin: trouble.pin } : {}),
                            tag: `±${within}%: ${trouble.tag.replace(/!$/, '')}`,
                        },
                    ],
                });

                // What it says to do there, then a close one in its place
                // when that is enough
                for (const fix of edge.fixes.filter(
                    (each) => each.problem === text,
                )) {
                    fixes.push({ ...fix, problem });
                }

                const first = blame[0].resistor;

                if (first.share > 0.01) {
                    const close = run(nudgedAt(signs, 0.01));
                    const clear = !close.parts
                        .get(id)
                        ?.trouble?.some(
                            (each) => (each.pin ?? '') === (trouble.pin ?? ''),
                        );

                    if (close.ok && clear) {
                        fixes.push({
                            item: first.item.id,
                            name: first.name,
                            problem,
                            fix: `Use a ±1% resistor for ${first.name}: five bands, the last brown. Within 1% of its value, it stays clear of this.`,
                            change: {
                                label: `Make ${first.name} a 1% one`,
                                edits: [
                                    {
                                        item: first.item.id,
                                        patch: withValue(
                                            first.item,
                                            `${first.value.replace(/\s*±?\s*\d+(?:\.\d+)?\s*%/g, '')} 1%`,
                                        ),
                                    },
                                ],
                            },
                        });
                    }
                }
            }
        }
    }

    return {
        ...bench,
        parts,
        warnings: [...bench.warnings, ...warnings],
        fixes: [...bench.fixes, ...fixes],
    };
};

/** What is built, worked out once as it stands. */
const benchOnce = (
    items: Item[],
    state: BenchState,
): Bench & {
    surges?: Surge[];
    flows?: Map<string, { current: number; power: number }>;
} => {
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
    // What of a part is broken on the bench: "part", or an Arduino's pins
    const brokenOf = (part: { item: Item }) => new Set(part.item.broken ?? []);
    const whole = (part: { item: Item }) => !brokenOf(part).has('part');
    const breaks: Break[] = [];
    // How each transistor is taken to be, until it settles
    const transistors = reading.parts.filter(
        (part) => part.symbol.sim === 'npn' && whole(part),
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

    // Each bulb's filament, its resistance as hot as it was last worked out:
    // cold as it is switched on, else taken as lit to begin with
    const lamps = reading.parts.filter(
        (part) => part.symbol.sim === 'lamp' && whole(part),
    );
    const lampOhms = new Map(
        lamps.map((part) => {
            const rating = bulbRating(part.value);

            // On AC, as hot as its rms volts over the last cycle
            const warm = state.warm?.get(part.name);

            return [
                part.name,
                state.starting
                    ? coldOhms(rating)
                    : warm !== undefined
                      ? bulbOhms(rating, warm)
                      : rating.ohms,
            ];
        }),
    );

    // A net inside a part, between the pieces it is worked out as: made once,
    // and emptied with the rest each time it is built
    const insides = new Map<string, Net>();
    const inner = (name: string): Net => {
        let net = insides.get(name);

        if (!net) {
            net = { name, named: false, kind: 'wire', pins: [] };
            nets.push(net);
            insides.set(name, net);
        }

        return net;
    };

    const build = () => {
        pieces.length = 0;
        nets.forEach((net) => (net.pins = []));
        // The pins of real parts, put back on their nets: the pieces below
        // take their place

        for (const part of reading.parts) {
            const { name, value, item } = part;
            const on = (pin: string) => netOf(name, pin);

            switch (part.symbol.sim) {
                // Burnt out, each of these passes nothing
                case 'resistor':
                    if (whole(part)) {
                        const nudge = state.nudged?.get(item.id);

                        add(
                            name,
                            'resistor',
                            nudge
                                ? String(
                                      (quantity(value || '220') ?? 220) * nudge,
                                  )
                                : value || '220',
                            [on('1'), on('2')],
                        );
                    }
                    break;
                case 'led':
                    if (whole(part)) {
                        add(name, 'led', value || 'red', [on('a'), on('k')]);
                    }
                    break;
                case 'diode':
                    if (whole(part)) {
                        add(name, 'diode', '0.7V', [on('a'), on('k')]);
                    }
                    break;
                // An AC adapter: its volts at this moment, behind its
                // transformer's windings. Not stepping, a cycle's middle: 0 V
                case 'ac': {
                    const { volts, hertz } = acOf(value);
                    const now =
                        state.time === undefined
                            ? 0
                            : volts *
                              Math.SQRT2 *
                              Math.sin(2 * Math.PI * hertz * state.time);
                    const between = inner(`${name}~`);

                    add(name, 'vsource', `${now.toFixed(6)}V`, [
                        on('n'),
                        between,
                    ]);
                    add(
                        `${name}_inside`,
                        'resistor',
                        String(
                            quantity(recordOf(part.symbol.id)?.inside ?? '') ??
                                1.5,
                        ),
                        [between, on('l')],
                    );
                    break;
                }
                // An inductor: the wire it is wound of, and then -- steady --
                // nothing more; stepped through time, what lets its current
                // change over the step (step ÷ L, as a capacitor is stepped)
                // beside the current it carried a step ago
                case 'inductor': {
                    const henries = quantity(value || '10m') ?? 0.01;
                    const between = inner(`${name}~`);

                    add(
                        `${name}_wire`,
                        'resistor',
                        String(
                            quantity(
                                variantOf(part.symbol.id, value)?.dcr ?? '',
                            ) ?? 1,
                        ),
                        [on('1'), between],
                    );

                    if (state.step) {
                        add(
                            name,
                            'resistor',
                            String(Math.max(0.001, henries / state.step)),
                            [between, on('2')],
                        );
                        add(
                            `${name}_was`,
                            'isource',
                            `${(state.currents?.get(item.id) ?? 0).toFixed(9)}A`,
                            [between, on('2')],
                        );
                    } else {
                        add(name, 'vsource', '0V', [between, on('2')]);
                    }

                    break;
                }
                // A bulb's filament, as hot as what is across it makes it
                case 'lamp':
                    if (whole(part)) {
                        add(
                            name,
                            'resistor',
                            String(
                                lampOhms.get(name) ?? bulbRating(value).ohms,
                            ),
                            [on('1'), on('2')],
                        );
                    }
                    break;
                // Once charged, a capacitor passes nothing on DC: what leaks
                // through it is all, enough to read the volts across it.
                // With time going by it is its charge a moment ago, behind
                // what lets that change over the step -- step ÷ C, the way
                // a capacitor is stepped through time (backward Euler)
                case 'capacitor': {
                    const [first, second] = part.symbol.pins.map((pin) =>
                        on(pin.name),
                    );
                    const farads = quantity(value || '100n');

                    add(name, 'resistor', '1000000000', [first, second]);

                    // Burst, it holds nothing
                    if (state.step && farads && whole(part)) {
                        const inside = inner(`${name}~`);
                        const charge = state.charges?.get(item.id) ?? 0;

                        add(
                            `${name}_charge`,
                            'battery',
                            `${charge.toFixed(6)}V`,
                            [inside, first],
                        );
                        add(
                            `${name}_step`,
                            'resistor',
                            String(Math.max(0.001, state.step / farads)),
                            [inside, second],
                        );
                    }

                    break;
                }
                // Turning, a motor's coil pushes back on what drives it, and
                // it draws its running current: taken as its value in ohms.
                // Starting, nothing pushes back yet: so many times as much
                case 'motor': {
                    const ohms = quantity(value || '15') ?? 15;
                    const start = recordOf(part.symbol.id)?.start ?? 1;

                    add(
                        name,
                        'motor',
                        String(state.starting ? ohms / start : ohms),
                        [on('1'), on('2')],
                    );
                    break;
                }
                // A battery's volts sag across its own resistance as it is
                // asked for more
                case 'battery': {
                    const inside = quantity(
                        recordOf(part.symbol.id)?.inside ?? '',
                    );

                    if (inside) {
                        const between = inner(`${name}~`);

                        add(name, 'battery', value || '3V', [on('-'), between]);
                        add(`${name}_inside`, 'resistor', String(inside), [
                            between,
                            on('+'),
                        ]);
                    } else {
                        add(name, 'battery', value || '3V', [on('-'), on('+')]);
                    }

                    break;
                }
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

                    // Failed, as they mostly do, shorted: its collector and
                    // emitter joined whatever its base does
                    if (!whole(part)) {
                        add(`${name}_ce`, 'resistor', '0.5', [
                            on('c'),
                            on('e'),
                        ]);
                        break;
                    }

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
                    const board = boardOf(part.symbol.id);
                    const ground = on(board.ground);
                    ground.kind = 'ground';

                    // Its own supply, from the USB lead: 5V and 3V3 pins
                    // (an ESP32's VIN and 3V3)
                    for (const { pin, volts, ohms } of board.supplies) {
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

                    // Each pin it drives, behind what a real pin sags by --
                    // not one that only reads, whatever it is set to
                    for (const pin of part.symbol.pins) {
                        const drive = state.pins.get(`${name}.${pin.name}`);

                        if (
                            brokenOf(part).has(pin.name) ||
                            drive === undefined ||
                            drive === null ||
                            board.inputOnly.includes(pin.name) ||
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
                        // Pulled up, it is held at its logic volts by its
                        // weak resistor inside: a button to ground pulls it down
                        add(
                            `${name}_${pin.name}_drive`,
                            'vsource',
                            drive === 'pullup'
                                ? `${board.logic}V`
                                : `${drive}V`,
                            [ground, inside],
                        );
                        add(
                            `${name}_${pin.name}_pin`,
                            'resistor',
                            String(
                                drive === 'pullup'
                                    ? board.pullUp
                                    : board.pinOhms,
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

    // A bulb's filament takes a few more rounds to settle as hot as it runs
    for (let round = 0; round < (lamps.length ? 16 : 8); round++) {
        build();
        // Nothing left to work out -- what it had broken -- is nothing flowing
        solved = pieces.length
            ? solveCircuit({
                  parts: pieces,
                  nets: nets.filter((net) => net.pins.length),
              })
            : {
                  ok: true,
                  nets: new Map(),
                  parts: new Map(),
                  ground: {
                      name: 'ground',
                      named: false,
                      kind: 'ground',
                      pins: [],
                  },
                  notes: [],
                  warnings: [],
              };

        if (
            !solved.ok ||
            (!transistors.length && !drivers.length && !lamps.length)
        ) {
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

        // Each bulb as hot as the volts across it now make it: cold
        // whatever it is given as it is switched on
        for (const part of state.starting || state.warm ? [] : lamps) {
            const now = lampOhms.get(part.name)!;
            const next = bulbOhms(
                bulbRating(part.value),
                answered.parts.get(part.name)?.voltage ?? 0,
            );

            if (Math.abs(next - now) > now * 0.001) {
                lampOhms.set(part.name, next);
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
            fixes: [],
        };
    }

    const result = solved;
    const answer = (name: string) => result.parts.get(name);
    const at = (net: Net) => result.nets.get(net) ?? 0;
    const charges = new Map<string, number>();
    const currents = new Map<string, number>();
    let settling = false;
    const surges: Surge[] = [];
    // What starts, said once: "M1 starts", "M1 and M2 start", "LP1 comes on"
    const namedAs = (sim: string, one: string, more: string) => {
        const named = reading.parts
            .filter((each) => each.symbol.sim === sim)
            .map((each) => each.name);

        return named.length
            ? [`${named.join(' and ')} ${named.length > 1 ? more : one}`]
            : [];
    };
    const starting = [
        ...namedAs('motor', 'starts', 'start'),
        ...namedAs('lamp', 'comes on', 'come on'),
    ];
    const starts = starting.join(' and ');
    // Why, for those of them there are
    const surging = [
        ...(reading.parts.some((each) => each.symbol.sim === 'motor')
            ? [
                  'A motor draws several times its running current until it turns.',
              ]
            : []),
        ...(lamps.length
            ? [
                  'A bulb, cold, draws about ten times its running current until its filament heats up, in a few hundredths of a second.',
              ]
            : []),
    ].join(' ');

    // ---- how to put right what is wrong ----
    /** A pin asked for too much: what is on it, and how to drive that instead. */
    const pinAdvice = (uno: Row, pin: string, current: number) => {
        const net = netOf(uno.name, pin);
        const on = reading.parts.filter((each) =>
            each.symbol.pins.some((one) => netOf(each.name, one.name) === net),
        );
        // On the pin, or behind the resistor on it
        const led =
            on.find((each) => each.symbol.sim === 'led') ??
            reading.parts.find(
                (each) =>
                    each.symbol.sim === 'led' &&
                    on.some(
                        (one) =>
                            one.symbol.sim === 'resistor' &&
                            sharesNet(one, ['1', '2'], each, ['a', 'k']),
                    ),
            );
        const load = on.find((each) =>
            ['motor', 'servo', 'driver', 'lamp'].includes(
                each.symbol.sim ?? '',
            ),
        );

        if (load && load.symbol.sim === 'lamp') {
            advise(
                uno,
                `Drive ${load.name} through a transistor: pin ${pin} to a 1 kΩ resistor to the transistor's base; ${load.name} between + and its collector; its emitter to GND. A bulb draws far more than a pin gives.`,
            );
        } else if (load && load.symbol.sim === 'motor') {
            advise(
                uno,
                `Drive ${load.name} through a transistor: pin ${pin} to a 1 kΩ resistor to the transistor's base; ${load.name} between + and its collector; its emitter to GND; and a diode across ${load.name}, its stripe to +.`,
            );
        } else if (led) {
            ledAdvice(led, current, boardOf(uno.symbol.id).logic);
        }
    };

    const fixes: Fix[] = [];
    type Row = (typeof reading.parts)[number];
    /** A fix for the warning just said: in words, and the change it is when it is one. */
    const advise = (part: Row, fix: string, change?: Change | null) =>
        fixes.push({
            item: part.item.id,
            name: part.name,
            problem: warnings[warnings.length - 1],
            fix,
            ...(change ? { change } : {}),
        });
    const changing = (
        part: Row,
        label: string,
        patch: Partial<Item> | null,
    ): Change | null =>
        patch ? { label, edits: [{ item: part.item.id, patch }] } : null;
    /** Whether a fix said already changes this part: then another to it would undo it. */
    const changed = (part: Row) =>
        fixes.some((fix) =>
            fix.change?.edits.some((edit) => edit.item === part.item.id),
        );
    /**
     * A part of two legs turned round: by its wires when both legs are wired,
     * where it stands when both are in holes -- not when one is each.
     */
    const roundAgain = (part: Row): Change | null => {
        const label = `Turn ${part.name} round`;
        const wires = swappedWires(items, part.item);
        const legs = new Set(
            items.flatMap((item) =>
                [item.from, item.to]
                    .filter((end) => end?.item === part.item.id)
                    .map((end) => end?.pin),
            ),
        );

        if (legs.size === 0) {
            return changing(part, label, turnedRound(part.item));
        }

        return legs.size === 2 && wires.length ? { label, edits: wires } : null;
    };
    /** The volts what drives the circuit gives: its biggest battery, or an Uno's 5 V. */
    const supply = () =>
        Math.max(
            0,
            ...reading.parts
                .filter((each) => each.symbol.sim === 'battery')
                .map((each) => amountOf(each.value) ?? 0),
            reading.parts.some((each) => each.symbol.sim === 'arduino') ? 5 : 0,
        );
    const sharesNet = (
        one: Row,
        pinsOfOne: string[],
        other: Row,
        pinsOfOther: string[],
    ) =>
        pinsOfOne.some((a) =>
            pinsOfOther.some(
                (b) => netOf(one.name, a) === netOf(other.name, b),
            ),
        );
    /**
     * An LED let through too much: its resistor made as big as gives about
     * 15 mA, from the volts across it now -- or, with none in line, one to
     * put in, from what drives it.
     */
    const ledAdvice = (led: Row, current: number, from = supply()) => {
        const drop = amountOf(variantOf('bb_led', led.value)?.drop) ?? 1.8;
        const target = LED_FULL;
        const resistor = reading.parts.find(
            (each) =>
                each.symbol.sim === 'resistor' &&
                sharesNet(each, ['1', '2'], led, ['a', 'k']) &&
                Math.abs(Math.abs(answer(each.name)?.current ?? 0) - current) <
                    current * 0.1,
        );

        if (resistor) {
            // Fed by a pin, the pin's volts sag under so much: what it would
            // drop with the LED's current, from what the pin gives
            const fed = reading.parts
                .filter((each) => each.symbol.sim === 'arduino')
                .flatMap((each) =>
                    each.symbol.pins.flatMap((pin) => {
                        const drive = state.pins.get(
                            `${each.name}.${pin.name}`,
                        );

                        return typeof drive === 'number' &&
                            where.has(`${each.name}.${pin.name}`) &&
                            sharesNet(resistor, ['1', '2'], each, [pin.name])
                            ? [drive - target * boardOf(each.symbol.id).pinOhms]
                            : [];
                    }),
                );
            const across = fed.length
                ? Math.max(0, Math.max(...fed) - drop)
                : Math.abs(answer(resistor.name)?.voltage ?? 0);
            const pick = valueAtLeast('bb_resistor', across / target);

            if (pick) {
                const ohms = said(pick, 'Ω');

                advise(
                    led,
                    `Make ${resistor.name} ${ohms} in place of ${resistor.value}: about ${Math.round((across / pick) * 1000)} mA then flows through ${led.name}, bright and safe.`,
                    changing(
                        resistor,
                        `Make ${resistor.name} ${ohms}`,
                        withValue(resistor.item, short(pick)),
                    ),
                );

                return;
            }
        }

        const pick = valueAtLeast(
            'bb_resistor',
            Math.max(0, from - drop) / target,
        );

        if (pick) {
            advise(
                led,
                `Put a ${said(pick, 'Ω')} resistor in line with ${led.name}, between it and + (or the pin): about ${Math.round((Math.max(0, from - drop) / pick) * 1000)} mA then flows, bright and safe.`,
            );
        }
    };

    /**
     * A bulb given too many volts or too few: one made for what it is given;
     * and given too many through a resistor, that resistor made as big as
     * takes the rest.
     */
    const lampAdvice = (lamp: Row, across: number) => {
        const rating = bulbRating(lamp.value);
        const current = Math.abs(answer(lamp.name)?.current ?? 0);
        const resistor =
            across > rating.volts
                ? reading.parts.find(
                      (each) =>
                          each.symbol.sim === 'resistor' &&
                          whole(each) &&
                          sharesNet(each, ['1', '2'], lamp, ['1', '2']) &&
                          Math.abs(
                              Math.abs(answer(each.name)?.current ?? 0) -
                                  current,
                          ) <
                              current * 0.1,
                  )
                : undefined;
        const pick =
            resistor && current
                ? valueAtLeast(
                      'bb_resistor',
                      Math.abs(answer(resistor.name)?.voltage ?? 0) / current +
                          (across - rating.volts) / rating.amps,
                  )
                : null;

        if (resistor && pick) {
            const heat = rating.amps ** 2 * pick;
            const watts = WATTS.find(([each]) => each >= heat * 1.5);
            const value =
                watts && watts[0] > 0.25
                    ? `${short(pick)} ${watts[1]}`
                    : short(pick);
            const ohms = `${said(pick, 'Ω')}${value.includes('W') ? ` ${watts![1].replace('W', ' W')}` : ''}`;

            advise(
                lamp,
                `Make ${resistor.name} ${ohms} in place of ${resistor.value}: it takes what is over the ${written(rating.volts, 'V')} ${lamp.name} is made for.`,
                changing(
                    resistor,
                    `Make ${resistor.name} ${ohms}`,
                    withValue(resistor.item, value),
                ),
            );
        }

        const better = bulbFor(across);
        const light = better ? bulbGlow(bulbRating(better), across) : 0;

        if (better && bulbRating(better).volts !== rating.volts) {
            advise(
                lamp,
                light > 0.8
                    ? `Use a ${better} bulb in its place: made for ${written(bulbRating(better).volts, 'V')}, it lights fully on the ${written(across, 'V')} it is given.`
                    : `Use a ${better} bulb in its place: made for ${written(bulbRating(better).volts, 'V')}, on the ${written(across, 'V')} it is given it glows at about ${Math.round(light * 100)}% of its full light, and lasts.`,
                changing(
                    lamp,
                    `Make ${lamp.name} a ${better} bulb`,
                    withValue(lamp.item, better),
                ),
            );
        }

        // Kept, with a resistor in line taking what is over its volts
        const keep =
            !resistor && across > rating.volts
                ? valueAtLeast(
                      'bb_resistor',
                      (across - rating.volts) / rating.amps,
                  )
                : null;

        if (keep) {
            const heat = rating.amps ** 2 * keep;
            const watts = WATTS.find(([each]) => each >= heat * 1.5);
            const rated =
                watts && watts[0] > 0.25
                    ? ` ${watts[1].replace('W', ' W')}`
                    : '';

            advise(
                lamp,
                `${better ? 'Or keep it, with' : 'Keep it, with'} a ${said(keep, 'Ω')}${rated} resistor in line with it: that takes the ${written(across - rating.volts, 'V')} over what it is made for.`,
            );
        }
    };

    for (const [key, net] of where) {
        volts.set(key, at(net));
    }

    for (const part of reading.parts) {
        const { name, item } = part;
        const got = answer(name);

        // Broken: what is across it, and what a shorted one lets through;
        // what broke it is said by withBroken
        if (!whole(part)) {
            const [first, second] = part.symbol.pins;
            parts.set(item.id, {
                voltage:
                    first && second
                        ? at(netOf(name, first.name)) -
                          at(netOf(name, second.name))
                        : 0,
                current: Math.abs(answer(`${name}_ce`)?.current ?? 0),
            });
            continue;
        }

        switch (part.symbol.sim) {
            case 'led': {
                const current = got?.current ?? 0;
                const backwards = -(got?.voltage ?? 0);
                // On AC, held to what heats it: its rms over the last cycle
                const heats = state.cycle?.get(name)?.rms ?? current;

                parts.set(item.id, {
                    voltage: got?.voltage ?? 0,
                    current,
                    glow: Math.max(0, Math.min(1, current / LED_FULL)),
                });

                if (heats > ledMost()) {
                    breaks.push({ item: item.id, name, what: 'part' });
                    troubled(item.id, {
                        level: 'danger',
                        tag: `${Math.round(heats * 1000)} mA!`,
                    });
                    warnings.push(
                        `${name} would burn out: about ${Math.round(heats * 1000)} mA flows through it, and an LED takes about 20 mA. A resistor in line with it holds the current back: a bigger one, if it has one already.`,
                    );
                    ledAdvice(part, heats);
                } else if (backwards > 5) {
                    // More than 5 V backwards breaks down its junction: on
                    // AC, every other half of each cycle
                    troubled(item.id, { level: 'danger', tag: 'Reverse!' });
                    warnings.push(
                        `${name} has ${written(backwards, 'V')} across it backwards: an LED takes 5 V that way at most.`,
                    );
                    advise(
                        part,
                        state.time !== undefined
                            ? `Put a diode (1N4148 or 1N4001) across ${name} the other way round, its stripe to ${name}'s long leg: it carries the other half of each cycle, and ${name} never has more than 0.7 V backwards.`
                            : `Turn ${name} round where it is, so its longer leg (+) goes where its shorter one is.`,
                        state.time !== undefined ? null : roundAgain(part),
                    );
                } else if (backwards > 1 && state.time === undefined) {
                    troubled(item.id, { level: 'caution', tag: 'Backwards' });
                    warnings.push(
                        `${name} is in backwards: turn it round, its longer leg to +.`,
                    );
                    advise(
                        part,
                        `Turn ${name} round where it is, so its longer leg (+) goes where its shorter one is.`,
                        roundAgain(part),
                    );
                }

                break;
            }
            // Lit as hot as it runs; over its volts whiter and shorter-lived,
            // and well over, blown
            case 'lamp': {
                const rating = bulbRating(part.value);
                const voltage = got?.voltage ?? 0;
                // On AC its filament is as hot as its rms volts
                const across = state.warm?.get(name) ?? Math.abs(voltage);
                const over = across / rating.volts;
                const is = written(across, 'V');
                const made = written(rating.volts, 'V');
                const life = bulbLife(rating, across);
                const share =
                    life < 0.01
                        ? 'under 1%'
                        : `about ${Math.round(life * 100)}%`;

                parts.set(item.id, {
                    voltage,
                    current: got?.current ?? 0,
                    glow: state.starting
                        ? 0
                        : Math.min(3, bulbGlow(rating, across)),
                });

                if (state.starting) {
                    break;
                }

                if (over >= BULB_BLOWS) {
                    breaks.push({ item: item.id, name, what: 'part' });
                    troubled(item.id, { level: 'danger', tag: `${is}!` });
                    warnings.push(
                        `${name} would blow: ${is} across it is far more than the ${made} it is made for, and its filament melts through.`,
                    );
                    lampAdvice(part, across);
                } else if (over > BULB_WARM) {
                    troubled(item.id, {
                        level: over > BULB_HOT ? 'danger' : 'caution',
                        tag: `${is}!`,
                    });
                    warnings.push(
                        over > BULB_HOT
                            ? `${name} has ${is} across it: far more than the ${made} it is made for. It glows white-hot and soon burns out, lasting ${share} as long as it would.`
                            : `${name} has ${is} across it: more than the ${made} it is made for. It glows whiter and wears out sooner, lasting ${share} as long as it would.`,
                    );
                    lampAdvice(part, across);
                } else if (over > 0.05 && over < BULB_DARK) {
                    troubled(item.id, { level: 'caution', tag: 'Too dim' });
                    warnings.push(
                        `${name} gets ${is} of the ${made} it is made for: too little to light it, its filament only warms.`,
                    );
                    lampAdvice(part, across);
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
            case 'inductor': {
                const current =
                    (answer(name)?.current ?? 0) +
                    (answer(`${name}_was`)?.current ?? 0);
                const was = state.currents?.get(item.id) ?? 0;

                parts.set(item.id, {
                    voltage: at(netOf(name, '1')) - at(netOf(name, '2')),
                    current,
                });

                if (state.step) {
                    currents.set(item.id, current);
                    settling ||= charging(current, was, state.step);
                }

                break;
            }
            case 'capacitor': {
                const [first, second] = part.symbol.pins.map((pin) =>
                    at(netOf(name, pin.name)),
                );
                const voltage = first - second;
                const was = state.charges?.get(item.id) ?? 0;

                parts.set(item.id, {
                    voltage,
                    current: answer(`${name}_step`)?.current ?? 0,
                });

                if (state.step) {
                    charges.set(item.id, voltage);
                    settling ||= charging(voltage, was, state.step);
                }

                // One that has a + leg, the wrong way round
                if (part.symbol.pins[0].name === '+' && voltage < -1) {
                    breaks.push({ item: item.id, name, what: 'part' });
                    troubled(item.id, { level: 'danger', tag: 'Backwards' });
                    warnings.push(
                        `${name} is in backwards: its + leg (the longer) to the higher side, the striped side to ground. The wrong way round it bulges and can burst.`,
                    );
                    advise(
                        part,
                        `Turn ${name} round where it is: its + leg to the higher side, the stripe to ground.`,
                        roundAgain(part),
                    );
                }

                break;
            }
            case 'battery': {
                const current = Math.abs(got?.current ?? 0);
                // What it holds, at what it is asked for
                const holds = quantity(
                    recordOf(part.symbol.id)?.capacity ?? '',
                );
                parts.set(item.id, {
                    voltage: at(netOf(name, '+')) - at(netOf(name, '-')),
                    current,
                    ...(holds && current > 1e-6
                        ? { lasts: holds / current }
                        : {}),
                });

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
                const board = boardOf(part.symbol.id);
                const amps = (current: number) =>
                    `${Math.round(current * 1000)} mA`;

                for (const pin of part.symbol.pins) {
                    const key = `${name}.${pin.name}`;

                    if (
                        !where.has(key) ||
                        // Dead: said by withBroken
                        brokenOf(part).has(pin.name) ||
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

                    const set = state.pins.get(key) ?? null;
                    // One that only reads drives nothing, whatever it is set to
                    const only = board.inputOnly.includes(pin.name);
                    const driven = only ? null : set;
                    const drive = typeof driven === 'number' ? driven : null;
                    const current = Math.abs(
                        answer(`${name}_${pin.name}_pin`)?.current ?? 0,
                    );

                    if (board.power.test(pin.name)) {
                        const supply = board.supplies.find(
                            (each) => each.pin === pin.name,
                        );
                        const given = Math.abs(
                            answer(`${name}_${pin.name}_out`)?.current ?? 0,
                        );

                        // USB's: motors starting on it reset the board
                        if (
                            supply?.usb &&
                            state.starting &&
                            given > supply.most
                        ) {
                            surges.push({
                                item: item.id,
                                name,
                                tag: 'Resets',
                                text: `As ${starts}, for a moment ${name}'s ${pin.name} pin is asked for ${given.toFixed(2)} A: more than the 0.5 A USB gives, so the board may reset each time.`,
                                fix: `Power the motors from a battery pack of their own, its − joined to ${name}'s GND.`,
                            });
                        } else if (supply?.usb && given > supply.gives) {
                            troubled(item.id, {
                                level: 'danger',
                                pin: pin.name,
                                tag: `${given.toFixed(2)} A!`,
                            });
                            warnings.push(
                                `${name}'s ${pin.name} pin is asked for ${given.toFixed(2)} A: ${supply.said}. Give the motors a battery of their own.`,
                            );
                            advise(part, supply.fix.replace('{name}', name));
                        } else if (
                            supply &&
                            !supply.usb &&
                            given > supply.gives
                        ) {
                            const danger = given > supply.most;

                            troubled(item.id, {
                                level: danger ? 'danger' : 'caution',
                                pin: pin.name,
                                tag: `${amps(given)}${danger ? '!' : ''}`,
                            });
                            warnings.push(
                                `${name}'s ${pin.name} pin is asked for ${amps(given)}: ${supply.said}${danger ? ', and its regulator overheats' : ''}.`,
                            );
                            advise(part, supply.fix);
                        }

                        continue;
                    }

                    arduinoPins.push({
                        part: name,
                        pin: pin.name,
                        volts: drive,
                        current,
                    });

                    const level = at(netOf(name, pin.name));

                    // More than its pins take: a 5 V sensor on a 3.3 V board.
                    // Brought down by two resistors, worked out for it
                    if (level > board.tolerates + 0.05 && drive === null) {
                        troubled(item.id, {
                            level: 'danger',
                            pin: pin.name,
                            tag: `${written(level, 'V')}!`,
                        });
                        warnings.push(
                            `${name} pin ${pin.name} has ${written(level, 'V')} on it: a ${board.logic} V board's pins take ${board.tolerates} V at most, and this harms it.`,
                        );
                        const top = 10000;
                        const bottom = valueAtLeast(
                            'bb_resistor',
                            (top * board.logic) /
                                Math.max(0.1, level - board.logic),
                        );

                        advise(
                            part,
                            bottom
                                ? `Bring it down with two resistors: ${said(top, 'Ω')} from what drives it to pin ${pin.name}, and ${said(bottom, 'Ω')} from pin ${pin.name} to GND -- about ${written((level * bottom) / (top + bottom), 'V')} then. Or a level shifter.`
                                : `Bring it down with a level shifter between them.`,
                        );
                    }

                    // Set to drive, a pin that only reads: it can't
                    if (only && typeof set === 'number') {
                        troubled(item.id, {
                            level: 'caution',
                            pin: pin.name,
                            tag: 'Input only',
                        });
                        warnings.push(
                            `${name} pin ${pin.name} only reads: it can't drive anything, so what is on it gets nothing.`,
                        );
                        advise(
                            part,
                            `Drive it from a pin that can: GPIO 4, 5, 13, 16 to 19, 21 to 23, 25 to 27 or 32, 33.`,
                        );
                    } else if (only && set === 'pullup') {
                        troubled(item.id, {
                            level: 'caution',
                            pin: pin.name,
                            tag: 'No pull-up',
                        });
                        warnings.push(
                            `${name} pin ${pin.name} has no pull-up inside: INPUT_PULLUP leaves it floating.`,
                        );
                        advise(
                            part,
                            `Put a 10 kΩ resistor from pin ${pin.name} to 3V3, or use a pin with a pull-up of its own.`,
                        );
                    }

                    // Held HIGH as it starts, a strapping pin stops it starting
                    if (
                        board.notHighAtStart.includes(pin.name) &&
                        drive === null &&
                        level > board.high
                    ) {
                        troubled(item.id, {
                            level: 'caution',
                            pin: pin.name,
                            tag: 'HIGH at start',
                        });
                        warnings.push(
                            `${name} pin ${pin.name} is held HIGH: as the board starts that sets its flash to 1.8 V, and it won't boot.`,
                        );
                        advise(
                            part,
                            `Move what holds it HIGH to another pin, or let it be LOW as the board starts.`,
                        );
                    }

                    // An input with only a button on it: while the button is
                    // up nothing holds it, and it reads whatever it picks up.
                    // A pin nothing has set yet is one, as on a board just
                    // switched on
                    if (driven === null) {
                        const sims = new Set(
                            netOf(name, pin.name).pins.map(
                                (each) =>
                                    reading.parts.find(
                                        (row) => row.name === each.part,
                                    )?.symbol.sim,
                            ),
                        );

                        if (
                            (sims.has('button') || sims.has('switch')) &&
                            !sims.has('resistor') &&
                            !sims.has('pot') &&
                            set !== 'pullup'
                        ) {
                            troubled(item.id, {
                                level: 'caution',
                                pin: pin.name,
                                tag: 'Floating',
                            });
                            warnings.push(
                                `${name} pin ${pin.name} floats while the button is up: nothing holds it high or low, so it reads at random.`,
                            );
                            advise(
                                part,
                                only
                                    ? `Put a 10 kΩ resistor from pin ${pin.name} to 3V3, with the button's other side to GND: it reads LOW when pressed. It has no pull-up of its own.`
                                    : `In the sketch, pinMode(${board.number(pin.name)}, INPUT_PULLUP), with the button's other side to GND: it reads LOW when pressed. Or put a 10 kΩ resistor from pin ${pin.name} to GND.`,
                            );
                        }
                    }

                    // An input reads HIGH from one level and LOW below
                    // another: in between, it may read either. Not a pin
                    // analogRead reads, where any volts at all are a reading
                    if (
                        (driven === null || driven === 'pullup') &&
                        !board.analog(pin.name) &&
                        level > board.low &&
                        level < board.high
                    ) {
                        troubled(item.id, {
                            level: 'caution',
                            pin: pin.name,
                            tag: written(level, 'V'),
                        });
                        warnings.push(
                            `${name} pin ${pin.name} is at ${written(level, 'V')}: an input reads HIGH from ${written(board.high, 'V')} and LOW below ${written(board.low, 'V')}, and in between may read either.`,
                        );
                        advise(
                            part,
                            `Move it clear of the middle: change the resistors that set it (a divider's lower one smaller for LOW, larger for HIGH), or read it with analogRead on ${board.sketch ? 'an A pin' : 'a pin that reads volts'} and compare it in the sketch.`,
                        );
                    }

                    if (current > board.most) {
                        breaks.push({ item: item.id, name, what: pin.name });
                        troubled(item.id, {
                            level: 'danger',
                            pin: pin.name,
                            tag: `${amps(current)}!`,
                        });
                        warnings.push(
                            `${name} pin ${pin.name} is asked for ${amps(current)}: a pin gives ${amps(board.safe)} safely and ${amps(board.most)} at the most, and would be damaged. It can't give it: its voltage falls away and the board keeps resetting, so what it drives won't run. Drive this through a transistor.`,
                        );
                        pinAdvice(part, pin.name, current);
                    } else if (current > board.safe) {
                        troubled(item.id, {
                            level: 'caution',
                            pin: pin.name,
                            tag: amps(current),
                        });
                        warnings.push(
                            `${name} pin ${pin.name} gives ${amps(current)}, more than the ${amps(board.safe)} a pin should give for long.`,
                        );
                        pinAdvice(part, pin.name, current);
                    }
                }

                // All its pins together: an Uno's chip passes 200 mA at the
                // most through its supply pins, whatever each pin gives --
                // when more than one pin gives it: one alone is said above
                const giving = arduinoPins.filter(
                    (each) => each.part === name && each.current > 0.001,
                );
                const together = giving.reduce(
                    (all, each) => all + each.current,
                    0,
                );

                if (
                    board.total &&
                    giving.length > 1 &&
                    together > board.total[0]
                ) {
                    const danger = together > board.total[1];

                    troubled(item.id, {
                        level: danger ? 'danger' : 'caution',
                        tag: `${amps(together)} in all${danger ? '!' : ''}`,
                    });
                    warnings.push(
                        `${name}'s pins give ${amps(together)} together: the chip passes ${amps(board.total[1])} at the most in all${danger ? ', and would be damaged' : `, and runs warm past ${amps(board.total[0])}`}, however little each pin gives.`,
                    );
                    advise(
                        part,
                        `Drive the heaviest through transistors from their own supply, or give the LEDs bigger resistors: 5 mA is bright enough for a light that only says something is on.`,
                    );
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

    // Each part held to what its record says it is rated for: the amps through
    // it, the watts it turns to heat, the volts across it, read from the
    // pieces it was worked out as (its name, or its name and a piece's).
    // Well past its rating (a tenth: ratings are round numbers) it is a
    // caution; past the most it survives (its peaks), a danger. An LED past its peak and a shorted battery have
    // their own words above
    for (const part of reading.parts) {
        const record = recordOf(part.symbol.id);
        // As rated, or as its value says it is: "220 1W"
        const limits = limitsFor(part.symbol.id, part.value);
        // A resistor burns at about four times what it is rated for
        const watts = amountOf(limits?.power);
        const peaks =
            part.symbol.sim === 'resistor' && watts
                ? { ...record?.peaks, power: `${watts * 4}W` }
                : record?.peaks;

        // A bulb is held to its volts above, by its value
        if ((!limits && !peaks) || !whole(part) || part.symbol.sim === 'lamp') {
            continue;
        }

        const pieces = [...result.parts]
            .filter(
                ([key]) => key === part.name || key.startsWith(`${part.name}_`),
            )
            .map(([, got]) => got);
        // On AC, what heats it: its rms current and mean heat over the last
        // cycle; its volts as they peak
        const cycled = state.cycle
            ? [...state.cycle].filter(
                  ([key]) =>
                      key === part.name || key.startsWith(`${part.name}_`),
              )
            : [];
        const measured = cycled.length
            ? {
                  current: Math.max(0, ...cycled.map(([, got]) => got.rms)),
                  power: cycled.reduce((all, [, got]) => all + got.power, 0),
                  voltage: Math.max(
                      0,
                      ...pieces.map((got) => Math.abs(got.voltage)),
                  ),
              }
            : {
                  current: Math.max(
                      0,
                      ...pieces.map((got) => Math.abs(got.current)),
                  ),
                  power: pieces.reduce(
                      (all, got) => all + Math.abs(got.power),
                      0,
                  ),
                  voltage: Math.max(
                      0,
                      ...pieces.map((got) => Math.abs(got.voltage)),
                  ),
              };
        const battery = part.symbol.sim === 'battery';
        const over = (limits: Limits | undefined, room: number) =>
            (['current', 'power', 'voltage'] as const).find((what) => {
                const most = amountOf(limits?.[what]);

                return most !== null && measured[what] > most * room;
            });
        const peak = over(peaks, 1.001);
        const what = peak ?? over(limits, 1.1);

        // Starting: only what is past the most it survives, for a moment
        if (state.starting) {
            if (peak && !['motor', 'battery'].includes(part.symbol.sim ?? '')) {
                const unit = { current: 'A', power: 'W', voltage: 'V' }[peak];
                const is = written(measured[peak], unit);

                surges.push({
                    item: part.item.id,
                    name: part.name,
                    tag: `${is} at start`,
                    text: `As ${starts}, for a moment ${part.name} ${peak === 'current' ? 'carries' : peak === 'power' ? 'turns to heat' : 'has across it'} ${is}: more than the ${written(amountOf(peaks?.[peak]) ?? 0, unit)} it is made to survive. ${surging}`,
                    ...(part.symbol.id === 'bb_npn'
                        ? {
                              fix: `Use a TIP120 (5 A) in its place, minding its legs: base, collector, emitter from the left.`,
                          }
                        : {}),
                });
            }

            continue;
        }

        if (
            !what ||
            (part.symbol.sim === 'led' && measured.current > ledMost()) ||
            (battery && measured.current > SHORTED)
        ) {
            continue;
        }

        // Past what it survives, it breaks: these, of the parts rated so
        if (
            peak &&
            ['resistor', 'diode', 'npn'].includes(part.symbol.sim ?? '')
        ) {
            breaks.push({ item: part.item.id, name: part.name, what: 'part' });
        }

        const unit = { current: 'A', power: 'W', voltage: 'V' }[what];
        const is = written(measured[what], unit);
        const most = (peak ? peaks : limits)?.[what] ?? '';
        const rated = written(amountOf(most) ?? 0, unit);

        troubled(part.item.id, {
            level: peak ? 'danger' : 'caution',
            tag: `${is}!`,
        });
        const advice = () => {
            if (what === 'power' && part.symbol.sim === 'resistor') {
                const watts = WATTS.find(
                    ([each]) => each >= measured.power * 1.5,
                );
                const value = part.value.replace(/\s*\d+(\/\d+)?\s*m?W\b/i, '');

                // Not when a fix before this changes it already: the LED's
                // bigger resistor runs cool
                if (watts && !changed(part)) {
                    advise(
                        part,
                        `Use a ${watts[1].replace('W', ' W')} resistor of the same value in its place: it turns ${is} to heat and stays cool.`,
                        changing(
                            part,
                            `Make ${part.name} a ${watts[1].replace('W', ' W')} one`,
                            withValue(part.item, `${value} ${watts[1]}`),
                        ),
                    );
                }
            } else if (what === 'current' && battery) {
                const better = batteriesBy(part.symbol.id).find(
                    (each) =>
                        each.amps >= measured.current * 1.1 &&
                        each.volts >= (amountOf(part.value) ?? 0) * 0.99,
                );

                if (better) {
                    advise(
                        part,
                        `Use a ${better.type} in its place: it gives up to ${written(better.amps, 'A')}.`,
                        changing(
                            part,
                            `Make ${part.name} a ${better.type}`,
                            asOther(part.item, better.id),
                        ),
                    );
                }
            } else if (what === 'current' && part.symbol.sim === 'led') {
                ledAdvice(part, measured.current);
            } else if (what === 'current' && part.symbol.id === 'bb_npn') {
                advise(
                    part,
                    `Use a TIP120 (5 A) in its place, minding its legs: base, collector, emitter from the left.`,
                );
            } else if (
                what === 'current' &&
                ['button', 'switch'].includes(part.symbol.sim ?? '')
            ) {
                advise(
                    part,
                    `Let ${part.name} switch a transistor, and the transistor switch what draws the current.`,
                );
            } else if (what === 'voltage') {
                advise(
                    part,
                    `Give ${part.name} at most ${rated}: a battery of fewer volts, or its own supply.`,
                );
            }
        };
        warnings.push(
            what === 'power'
                ? `${part.name} turns ${is} to heat: more than the ${rated} it is ${peak ? 'made to survive' : 'rated for'}, so it runs hot${peak ? ' and burns' : ''}. A part rated for more, or less current through it, keeps it cool.`
                : what === 'voltage'
                  ? `${part.name} has ${is} across it: more than the ${rated} it is ${peak ? 'made to survive' : 'rated for'}.`
                  : battery
                    ? `${part.name} is asked for ${is}: more than the ${rated} it is ${peak ? 'made to give at all' : 'rated to give steadily'}. Its voltage sags and it runs flat soon.`
                    : `${part.name} carries ${is}: more than the ${rated} it is ${peak ? 'made to survive' : 'rated for'}.`,
        );
        advice();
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

    // ---- what is wired so it can't work as meant ----
    const placed = (row: Row, pin: string) => where.has(`${row.name}.${pin}`);
    // Stood in holes, no wire to it: where it stands is what joins it
    const unwired = (row: Row) =>
        !items.some(
            (item) =>
                item.from?.item === row.item.id ||
                item.to?.item === row.item.id,
        );

    for (const row of reading.parts) {
        const sim = row.symbol.sim ?? '';
        const pins = row.symbol.pins.map((pin) => pin.name);

        // A part the netlist found shorted, no wire to either leg: the strip
        // it stands in joins them, and turned it stands across two
        const shorted = `${row.name} is shorted: both its pins are on one net.`;

        if (pins.length === 2 && warnings.includes(shorted) && unwired(row)) {
            fixes.push({
                item: row.item.id,
                name: row.name,
                problem: shorted,
                fix: `Its legs are both in one strip. Turn ${row.name} a quarter round about its first leg, so its legs sit in two columns.`,
                change:
                    changing(
                        row,
                        `Turn ${row.name} a quarter round`,
                        quarterTurned(row.item),
                    ) ?? undefined,
            });
        }

        // A push button whose two sides share a strip: always pressed
        if (
            sim === 'button' &&
            unwired(row) &&
            placed(row, '1') &&
            placed(row, '2') &&
            netOf(row.name, '1') === netOf(row.name, '2')
        ) {
            troubled(row.item.id, { level: 'caution', tag: 'Always on' });
            warnings.push(
                `${row.name} is always on: its two sides are in one strip, so pressing it changes nothing. Its legs that are joined inside go on one side of the trench, the others on the other.`,
            );
            advise(
                row,
                `Turn ${row.name} a quarter round, so it sits across the trench.`,
                changing(
                    row,
                    `Turn ${row.name} a quarter round`,
                    quarterTurned(row.item),
                ),
            );
        }

        // A motor switched by a transistor with no diode across it: its coil
        // kicks back when switched off, through the transistor
        if (sim === 'motor') {
            const ends = [netOf(row.name, '1'), netOf(row.name, '2')];
            const switched = reading.parts.some(
                (each) =>
                    each.symbol.sim === 'npn' &&
                    ends.includes(netOf(each.name, 'c')),
            );
            const guarded = reading.parts.some(
                (each) =>
                    each.symbol.sim === 'diode' &&
                    ends.includes(netOf(each.name, 'a')) &&
                    ends.includes(netOf(each.name, 'k')),
            );

            if (switched && !guarded) {
                troubled(row.item.id, { level: 'caution', tag: 'No diode' });
                warnings.push(
                    `${row.name} has no diode across it: when the transistor switches it off, its coil kicks back a spike of volts that can kill the transistor.`,
                );
                advise(
                    row,
                    `Put a 1N4001 diode across ${row.name}: its stripe to the + side, its other leg to the side the transistor switches.`,
                );
            }
        }

        // Too few volts to run on: a servo on 3 V
        const needs = amountOf(recordOf(row.symbol.id)?.needs?.voltage);

        if (needs !== null) {
            const given = Math.max(
                0,
                ...[...result.parts]
                    .filter(
                        ([key]) =>
                            key === row.name || key.startsWith(`${row.name}_`),
                    )
                    .map(([, got]) => Math.abs(got.voltage)),
            );

            if (given > 0.3 && given < needs * 0.95) {
                troubled(row.item.id, {
                    level: 'caution',
                    tag: `${written(given, 'V')}`,
                });
                warnings.push(
                    `${row.name} gets only ${written(given, 'V')}: it needs at least ${written(needs, 'V')} to run.`,
                );
                const battery = reading.parts.find(
                    (each) => each.symbol.sim === 'battery',
                );
                const more = battery
                    ? batteriesBy(battery.symbol.id).find(
                          (each) => each.volts >= needs * 1.05,
                      )
                    : undefined;

                if (battery && more) {
                    advise(
                        row,
                        `Make ${battery.name} a ${more.type}: ${written(more.volts, 'V')} runs ${row.name}.`,
                        changing(
                            battery,
                            `Make ${battery.name} a ${more.type}`,
                            asOther(battery.item, more.id),
                        ),
                    );
                } else {
                    advise(
                        row,
                        `Give ${row.name} a supply of at least ${written(needs, 'V')}.`,
                    );
                }
            }
        }
    }

    // A battery with something wired to it and nothing flowing: the loop
    // from its + round to its − isn't closed. Not where something is meant
    // to stop it -- a button let go, a transistor off, an Uno's pin
    const switched = reading.parts.some((row) =>
        ['button', 'npn', 'arduino', 'capacitor'].includes(
            row.symbol.sim ?? '',
        ),
    );

    for (const row of switched ? [] : reading.parts) {
        if (
            row.symbol.sim === 'battery' &&
            (parts.get(row.item.id)?.current ?? 0) < 1e-6 &&
            !alone(row.name, '+') &&
            !warnings.some((text) => text.includes('is joined to nothing'))
        ) {
            // An LED that needs as many volts as the battery gives -- a blue one
            // on a 3 V coin cell -- lets nothing through: the loop is whole
            const battery = amountOf(row.value) ?? Infinity;
            const starved = reading.parts.find(
                (each) =>
                    each.symbol.sim === 'led' &&
                    (amountOf(variantOf('bb_led', each.value)?.drop) ?? 0) >=
                        battery - 0.05,
            );

            if (starved) {
                troubled(row.item.id, {
                    level: 'caution',
                    tag: 'Too few volts',
                });
                warnings.push(
                    `Nothing flows from ${row.name}: its ${row.value} is no more than ${starved.name}, a ${starved.value} LED, takes (about ${variantOf('bb_led', starved.value)?.drop?.replace('V', ' V')}) before it lets any through. Give it a battery of more volts.`,
                );
                const drop =
                    amountOf(variantOf('bb_led', starved.value)?.drop) ?? 3;
                const more = batteriesBy(row.symbol.id).find(
                    (each) => each.volts >= drop + 1.2,
                );

                if (more) {
                    advise(
                        row,
                        `Use a ${more.type} in its place: ${written(more.volts, 'V')} lights ${starved.name}, with its resistor.`,
                        changing(
                            row,
                            `Make ${row.name} a ${more.type}`,
                            asOther(row.item, more.id),
                        ),
                    );
                }
                continue;
            }

            troubled(row.item.id, { level: 'caution', tag: 'Nothing flows' });
            warnings.push(
                `Nothing flows from ${row.name}: the loop from its + round to its − isn't closed. Follow it round, part to part -- a leg one row off breaks it.`,
            );
        }
    }

    return {
        ok: true,
        parts,
        pins: arduinoPins,
        volts,
        warnings,
        fixes,
        ...(state.step ? { charges, currents, settling } : {}),
        ...(surges.length ? { surges } : {}),
        // What each piece carried, for a cycle to add up
        ...(state.time !== undefined
            ? {
                  flows: new Map(
                      [...result.parts].map(([key, got]) => [
                          key,
                          { current: got.current, power: got.power },
                      ]),
                  ),
              }
            : {}),
        ...(breaks.length && !state.starting ? { breaks } : {}),
    };
};
