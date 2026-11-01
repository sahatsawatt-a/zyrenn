// What is built, worked out once as it stands: wired, settled and solved,
// then each part read and held to what it takes, said in the words of
// someone wiring it, each with how to put it right.
import type { Net } from '@/features/boards/circuit/parse';
import type { PartAnswer, Solved } from '@/features/boards/circuit/solve';
import type { Item } from '@/features/boards/model/items';
import type { Fix } from '../fixes';
import { troubled } from './common';
import {
    legsJoinedToNothing,
    openBatteryLoops,
    wiredSoItCantWork,
} from './miswired';
import { heldToRatings } from './ratings';
import { readParts } from './readings';
import { settle, takenAt } from './settle';
import type { Taken } from './settle';
import type {
    Bench,
    BenchState,
    Break,
    Once,
    PartReading,
    Surge,
    Trouble,
} from './types';
import { wiringOf } from './wiring';
import type { Wiring } from './wiring';

/**
 * A circuit solved, as its stages read it and say what they find: each
 * part's reading, the warnings and fixes, what breaks and what surges.
 */
export type Run = Wiring &
    Taken & {
        state: BenchState;
        result: Extract<Solved, { ok: true }>;
        answer: (name: string) => PartAnswer | undefined;
        at: (net: Net) => number;
        parts: Map<string, PartReading>;
        troubled: (id: string, trouble: Trouble) => void;
        warnings: string[];
        fixes: Fix[];
        breaks: Break[];
        surges: Surge[];
        // Each Arduino pin that is wired, and what it is asked to give
        pins: Bench['pins'];
        // With time going by: each capacitor's charge and inductor's current
        // now, and whether any is still changing
        charges: Map<string, number>;
        currents: Map<string, number>;
        settling: boolean;
        // What starts, and why it surges (startsOf)
        starts: string;
        surging: string;
    };

/** What starts, said once, and why it surges as it does. */
const startsOf = ({ reading }: Wiring, { lamps }: Taken) => {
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

    return { starts: starting.join(' and '), surging };
};

/** What is built, worked out once as it stands. */
export const benchOnce = (items: Item[], state: BenchState): Once => {
    const wiring = wiringOf(items);
    const warnings: string[] = wiring.reading.problems.filter((text) =>
        text.includes('shorted'),
    );
    const taken = takenAt(wiring, state);
    const solved = settle(wiring, state, taken);
    const parts = new Map<string, PartReading>();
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

    const run: Run = {
        ...wiring,
        ...taken,
        state,
        result: solved,
        answer: (name) => solved.parts.get(name),
        at: (net) => solved.nets.get(net) ?? 0,
        parts,
        troubled: (id, trouble) => troubled(parts, id, trouble),
        warnings,
        fixes: [],
        breaks: [],
        surges: [],
        pins: [],
        charges: new Map(),
        currents: new Map(),
        settling: false,
        ...startsOf(wiring, taken),
    };

    for (const [key, net] of wiring.where) {
        volts.set(key, run.at(net));
    }

    readParts(run);
    heldToRatings(run);
    legsJoinedToNothing(run);
    wiredSoItCantWork(run);
    openBatteryLoops(run);

    const { fixes, surges, breaks, charges, currents, settling } = run;

    return {
        ok: true,
        parts,
        pins: run.pins,
        volts,
        warnings,
        fixes,
        ...(state.step ? { charges, currents, settling } : {}),
        ...(surges.length ? { surges } : {}),
        // What each piece carried, for a cycle to add up
        ...(state.time !== undefined
            ? {
                  flows: new Map(
                      [...solved.parts].map(([key, got]) => [
                          key,
                          { current: got.current, power: got.power },
                      ]),
                  ),
              }
            : {}),
        ...(breaks.length && !state.starting ? { breaks } : {}),
    };
};
