// Solving a circuit whose parts change with what they are given: each
// transistor on, off or part way, each motor driver's inputs high or low,
// each bulb's filament as hot as it runs -- built, solved and taken again
// until nothing changes.
import { solveCircuit } from '@/features/boards/circuit/solve';
import type { Solved } from '@/features/boards/circuit/solve';
import { bulbOhms, bulbRating, coldOhms } from '../bulbs';
import { TRANSISTORS } from './common';
import { buildPieces } from './pieces';
import type { BenchState } from './types';
import { whole } from './wiring';
import type { Row, Wiring } from './wiring';

/** How each part that changes is taken to be, until it settles. */
export type Taken = {
    transistors: Row[];
    conducting: Map<string, 'off' | 'on' | number>;
    drivers: Row[];
    driving: Map<string, { in1: boolean; in2: boolean; en: boolean }>;
    jumpered: (name: string) => boolean;
    lamps: Row[];
    lampOhms: Map<string, number>;
    relays: Row[];
    energised: Map<string, boolean>;
};

/** Each part that changes, as it is taken to begin with. */
export const takenAt = ({ reading }: Wiring, state: BenchState): Taken => {
    // How each transistor is taken to be, until it settles
    const transistors = reading.parts.filter(
        (part) => part.symbol.sim === 'npn' && whole(part),
    );
    const conducting = new Map<string, 'off' | 'on' | number>(
        transistors.map((part) => [part.name, 'off']),
    );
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

    // Each relay module's coil, pulled in or not: let go to begin with
    const relays = reading.parts.filter(
        (part) => part.symbol.sim === 'relay' && whole(part),
    );
    const energised = new Map(relays.map((part) => [part.name, false]));

    return {
        transistors,
        conducting,
        drivers,
        driving,
        jumpered,
        lamps,
        lampOhms,
        relays,
        energised,
    };
};

/** Built and solved until what each part is taken to be settles. */
export const settle = (
    wiring: Wiring,
    state: BenchState,
    taken: Taken,
): Solved | null => {
    const { pieces, nets, netOf } = wiring;
    const {
        transistors,
        conducting,
        drivers,
        driving,
        lamps,
        lampOhms,
        relays,
        energised,
    } = taken;
    let solved = null as Solved | null;

    // A bulb's filament takes a few more rounds to settle as hot as it runs
    for (let round = 0; round < (lamps.length ? 16 : 8); round++) {
        buildPieces(wiring, state, taken);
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
            (!transistors.length &&
                !drivers.length &&
                !lamps.length &&
                !relays.length)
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

        // A relay pulls in while its optocoupler's light is lit and its
        // coil has the volts to hold it: 3.75 V of its 5
        for (const part of relays) {
            const lit =
                (answered.parts.get(`${part.name}_in`)?.current ?? 0) > 5e-4;
            const given =
                (answered.nets.get(netOf(part.name, 'VCC')) ?? 0) -
                (answered.nets.get(netOf(part.name, 'GND')) ?? 0);
            const next = lit && given >= 3.75;

            if (next !== energised.get(part.name)) {
                energised.set(part.name, next);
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

    return solved;
};
