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
//
// How it is worked out is in bench/: the wiring and the pieces each part
// stands as, settled and solved, each part read and held to its ratings
// (once.ts), and round that the circuit as it runs on DC (steady.ts,
// pwm.ts) and on AC (ac.ts), what is broken, and resistors' tolerance.
import { symbolOf, wordsOf } from '@/features/boards/circuit/symbols';
import type { Item } from '@/features/boards/model/items';
import { acIn, cyclesFrom } from './bench/ac';
import { acOf } from './bench/common';
import { workedOut } from './bench/run';
import { withTolerance } from './bench/tolerance';
import type { Bench, BenchState } from './bench/types';

export { acOf, withTolerance };
export type {
    Bench,
    BenchState,
    Break,
    PartReading,
    PinDrive,
    PinDrives,
    Trouble,
} from './bench/types';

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
 * knobs are -- a pin given a share of 5 V by a sketch (analogWrite) being
 * PWM: switched fully on and off, too fast for a motor or an eye to follow.
 * So it is worked out on and off, and each part shown as it is on average:
 * a motor at half speed for half the time on, not as if the pin gave 2.5 V,
 * which a transistor would take for on.
 */
export const runBench = (items: Item[], state: BenchState): Bench => {
    const bench = workedOut(items, state);

    // On AC, cycle by cycle, as it is. Stepped through time, it is worked
    // out a frame at a time: the page asks for the resistors' tolerance once
    // it has settled (withTolerance)
    return acIn(items) || state.step || state.exact
        ? bench
        : withTolerance(items, state, bench);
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

        return cyclesFrom(items, state, cycles, false);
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
