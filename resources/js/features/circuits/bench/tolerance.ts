// Resistors' tolerance: what each reading could be with every resistor
// anywhere within it, and what would go wrong at its edges.
import { quantity, written } from '@/features/boards/circuit/solve';
import { symbolOf, wordsOf } from '@/features/boards/circuit/symbols';
import type { Item } from '@/features/boards/model/items';
import { toleranceOf } from '../catalogue';
import { said, withValue } from '../fixes';
import type { Fix } from '../fixes';
import { troubled } from './common';
import { workedOut } from './run';
import type { Bench, BenchState } from './types';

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
        workedOut(items, { ...state, exact: true, nudged });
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
                troubled(parts, id, {
                    level: 'caution',
                    ...(trouble.pin ? { pin: trouble.pin } : {}),
                    tag: `±${within}%: ${trouble.tag.replace(/!$/, '')}`,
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
