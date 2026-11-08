// A circuit on AC, run a cycle at a time: worked out step by step through
// each cycle, read as a meter reads AC, and run from switching on until
// nothing changes from one cycle to the next.
import { symbolOf, wordsOf } from '@/features/boards/circuit/symbols';
import type { Item } from '@/features/boards/model/items';
import { withBroken } from './broken';
import { acOf, distinctBreaks } from './common';
import { benchOnce } from './once';
import type { Bench, BenchState, Once, PartReading, Trouble } from './types';

/** The AC adapter on the board, if there is one: what makes it run on AC. */
export const acIn = (items: Item[]) =>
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
    const runs: Once[] = [];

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

        const some = (field: 'glow' | 'speed' | 'wiper') =>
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
            ...some('wiper'),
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
        pins: last.pins.map((pin) => {
            const of = (one: Bench) =>
                one.pins.find(
                    (each) => each.part === pin.part && each.pin === pin.pin,
                );

            return {
                ...pin,
                level: mean(runs.map((one) => of(one)?.level ?? 0)),
                current: mean(runs.map((one) => of(one)?.current ?? 0)),
            };
        }),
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
            const breaks = distinctBreaks(
                runs.flatMap((one) => one.breaks ?? []),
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

/**
 * So many cycles run from switching on, each from where the last left off:
 * or fewer, till settled, once nothing changes from one to the next.
 */
export const cyclesFrom = (
    items: Item[],
    state: BenchState,
    most: number,
    tillSettled: boolean,
): Bench => {
    let bench = cycleBench(items, { ...state, step: 1 });

    for (
        let at = 1;
        at < most && bench.ok && (!tillSettled || bench.settling);
        at++
    ) {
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

/** Cycles run from switching on until nothing changes from one to the next. */
const cyclesTillSettled = (items: Item[], state: BenchState): Bench =>
    cyclesFrom(items, state, 400, true);

/** Settled cycles, with what is broken said as on DC. */
export const settledCycles = (items: Item[], state: BenchState): Bench =>
    withBroken(
        items,
        state,
        cyclesTillSettled(items, state),
        cyclesTillSettled,
    );

/** A cycle where the last left off, the page's, carried on from as it is. */
export const pageCycle = (items: Item[], state: BenchState): Bench => {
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
