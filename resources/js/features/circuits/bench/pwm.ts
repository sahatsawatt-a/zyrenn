// A circuit with pins a sketch drives part of the time (analogWrite): worked
// out with each such pin on and with it off, and each part shown as it is
// on average over them.
import type { Item } from '@/features/boards/model/items';
import { logicOf } from '../boards';
import { charging, distinctBreaks, distinctFixes } from './common';
import { steadyBench } from './steady';
import type { Bench, BenchState, PartReading } from './types';

/** Worked out as `state` drives its pins, PWM as the mean of its ways. */
export const averagedBench = (items: Item[], state: BenchState): Bench => {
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

        const angle = ways
            .map(({ bench }) => read(bench)?.angle)
            .find((each) => each !== undefined);

        parts.set(id, {
            voltage: mean((bench) => read(bench)?.voltage),
            current: mean((bench) => read(bench)?.current),
            ...(some('glow')
                ? { glow: mean((bench) => read(bench)?.glow) }
                : {}),
            ...(some('speed')
                ? { speed: mean((bench) => read(bench)?.speed) }
                : {}),
            ...(some('wiper')
                ? { wiper: mean((bench) => read(bench)?.wiper) }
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
            // A servo's angle is its pulses', the same each way; a driver's
            // way round as it mostly is
            ...(angle !== undefined ? { angle } : {}),
            ...(read(heaviest)?.mode ? { mode: read(heaviest)!.mode } : {}),
            ...(trouble.length ? { trouble } : {}),
        });
    }

    return {
        ok: true,
        parts,
        // As the sketch drives them, and what each gives on average
        pins: heaviest.pins.map((pin) => {
            const driven = state.pins.get(`${pin.part}.${pin.pin}`);
            const of = (bench: Bench) =>
                bench.pins.find(
                    (each) => each.part === pin.part && each.pin === pin.pin,
                );

            return {
                ...pin,
                volts: typeof driven === 'number' ? driven : pin.volts,
                level: mean((bench) => of(bench)?.level),
                current: mean((bench) => of(bench)?.current),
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
        breaks: distinctBreaks(
            ways
                .filter(({ weight }) => weight > 0.01)
                .flatMap(({ bench }) => bench.breaks ?? []),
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
        fixes: distinctFixes(ways.flatMap(({ bench }) => bench.fixes)),
    };
};
