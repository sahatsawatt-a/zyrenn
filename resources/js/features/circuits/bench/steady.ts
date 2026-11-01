// A circuit on DC as it runs, beyond working it out once: a board asked for
// far more than it gives browning out and starting again, and the surge as
// motors start and cold bulbs come on.
import { symbolOf, wordsOf } from '@/features/boards/circuit/symbols';
import type { Item } from '@/features/boards/model/items';
import { withBroken } from './broken';
import { troubled } from './common';
import { benchOnce } from './once';
import type { Bench, BenchState } from './types';

/**
 * Runs what is built on these items, as `state` says its pins, buttons and
 * knobs are.
 *
 * A pin asked for far more than it can give doesn't give it: its voltage
 * falls away, and the board browns out and starts again, over and over. So
 * what it drives doesn't run -- worked out again with that board's pins let
 * go -- while what the pin was asked for, and the warning, still stand.
 */
export const steadyBench = (items: Item[], state: BenchState): Bench => {
    const bench = runningBench(items, state);

    return bench.ok
        ? withBroken(
              items,
              state,
              withStarts(items, state, bench),
              runningBench,
          )
        : bench;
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
        troubled(parts, surge.item, { level: 'caution', tag: surge.tag });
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
