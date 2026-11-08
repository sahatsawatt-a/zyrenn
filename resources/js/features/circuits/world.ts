// What a circuit's sensors sense, set from outside it: by a robot's twin
// (#146), whose physics knows how far the wall is, whether the floor under
// a sensor is a dark line, how bright it is -- or by a test. Kept by the
// sensor's item id. A sensor nothing is set for works as it always has:
// a motion sensor and a line sensor clicked on the board, a light sensor's
// slider, an HC-SR04's distance slider in the breadboard panel.
//
// What each reading does on the bench:
//
// - distance (cm), an HC-SR04 (bb_hcsr04): its ECHO pulse, 58 µs a cm,
//   timed in the chip's cycles (arduino/ranger.ts); past 400 cm nothing
//   comes back. Read when its TRIG pulse ends, so it never works the
//   breadboard out again
// - motion (0/1), a PIR (bb_pir): its OUT high while 1
// - light (0..1), an LDR (bb_ldr): as its slider, 1 MΩ dark to 1 kΩ in full
//   light (ldrOhms); lightOfLux turns lux into it
// - line (0..1), an IR line sensor module (bb_ir_line): 1 over a dark line,
//   0 over a light floor (irLine)
import { computed, shallowRef } from 'vue';
import { readCircuit } from '@/features/boards/circuit/netlist';
import { symbolOf } from '@/features/boards/circuit/symbols';
import type { Item } from '@/features/boards/model/items';
import type { Ranger } from './arduino/ranger';
import type { Bench } from './bench/types';

export type WorldReading = {
    distance?: number | null;
    motion?: number;
    light?: number;
    line?: number;
};

// Every reading as set, read at once (an HC-SR04's distance at its trigger)
const kept = new Map<string, WorldReading>();

/**
 * What the breadboard is worked out from (BenchState.world): motion, light
 * and line, by item id. A new map only when one of them changes -- light to
 * a hundredth -- so a twin setting them each frame works it out again only
 * for a change; a distance never does.
 */
export const world = shallowRef<ReadonlyMap<string, WorldReading>>(new Map());

const electrical = (reading: WorldReading = {}) =>
    JSON.stringify([
        reading.motion === undefined ? null : +(reading.motion >= 0.5),
        reading.light === undefined
            ? null
            : Math.round(clamp(reading.light) * 100),
        reading.line === undefined
            ? null
            : Math.round(clamp(reading.line) * 100),
    ]);

const clamp = (value: number) =>
    Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;

const publish = () => {
    world.value = new Map(
        [...kept].filter(
            ([, reading]) =>
                reading.motion !== undefined ||
                reading.light !== undefined ||
                reading.line !== undefined,
        ),
    );
};

/**
 * A sensor's reading set from outside, by its item id: only the fields
 * given change; one given as undefined goes back to the board's own.
 */
export const setWorld = (id: string, reading: WorldReading): void => {
    const was = kept.get(id);
    const now = { ...was, ...reading };

    for (const key of Object.keys(now) as (keyof WorldReading)[]) {
        if (now[key] === undefined) {
            delete now[key];
        }
    }

    if (Object.keys(now).length) {
        kept.set(id, now);
    } else {
        kept.delete(id);
    }

    if (electrical(was) !== electrical(kept.get(id))) {
        publish();
    }
};

/** Readings set from outside let go: these sensors', or every one. */
export const clearWorld = (ids?: Iterable<string>): void => {
    const before = kept.size;

    if (ids) {
        for (const id of ids) {
            kept.delete(id);
        }
    } else {
        kept.clear();
    }

    if (kept.size !== before) {
        publish();
    }
};

/** What is set from outside for a sensor now, if anything. */
export const worldOf = (id: string): WorldReading | undefined => kept.get(id);

// ------------------------------------------------------- What each senses

/**
 * An LDR's resistance at a light of 0 (dark) to 1 (full light): 1 MΩ down
 * to 1 kΩ, a decade a third of the way. That is a GL5528's curve -- 15 kΩ at
 * 10 lux (its 8-20 kΩ), falling as lux to the 0.7 (its γ) -- from about
 * 0.03 lux to 500.
 */
export const ldrOhms = (light: number): number =>
    Math.round(10 ** (6 - 3 * clamp(light)));

// The GL5528 the slider stands for
const LDR_10_LUX = 15_000;
const LDR_GAMMA = 0.7;

/** The light (0..1) an LDR sees at so many lux, on that curve. */
export const lightOfLux = (lux: number): number => {
    if (!(lux > 0)) {
        return 0;
    }

    const ohms = LDR_10_LUX * (lux / 10) ** -LDR_GAMMA;

    return clamp((6 - Math.log10(ohms)) / 3);
};

/**
 * A TCRT5000 line sensor module (an LM393 comparing its phototransistor
 * with its knob) over a floor: a light floor sends its IR back, the
 * phototransistor conducts, AO is low and DO is pulled LOW (its DO LED
 * lit); a dark line sends little back, AO is high and DO HIGH. So DO reads
 * HIGH (1) over a dark line, as on the common modules. AO is its 10 kΩ
 * pull-up over the phototransistor: about 0.1 of VCC on white, 0.9 on
 * black, and DO flips half way, its knob in the middle.
 */
export const irLine = (line: number) => {
    const dark = clamp(line);

    return {
        // DO high: nothing comes back
        high: dark >= 0.5,
        // The phototransistor, from AO to GND, under its 10 kΩ pull-up
        ohms: Math.round(1100 * (90_000 / 1100) ** dark),
    };
};

/** The distance an HC-SR04 sees when nothing is set from outside: its slider's, 0..1 over 2 to 400 cm. */
export const distanceOfKnob = (knob: number): number =>
    Math.round(2 + 398 * clamp(knob));

// ----------------------------------------------- An HC-SR04 on the chip

/** Each HC-SR04 on these items, by name and item id, and what its TRIG and ECHO are joined to ("U1.D9"). */
export const rangersOn = (items: Item[]) => {
    const { parts, nets } = readCircuit(items);
    const joined = (name: string, pin: string) =>
        nets
            .filter((net) =>
                net.pins.some((each) => each.part === name && each.pin === pin),
            )
            .flatMap((net) =>
                net.pins
                    .filter((each) => each.part !== name)
                    .map((each) => `${each.part}.${each.pin}`),
            );

    return parts
        .filter((part) => part.symbol.sim === 'ultrasonic')
        .map((part) => ({
            id: part.item.id,
            name: part.name,
            trig: joined(part.name, 'TRIG'),
            echo: joined(part.name, 'ECHO'),
        }));
};

// The chip's pins by number: D0..D13 are 0..13, A0..A5 14..19
const PIN_NAMES = Array.from({ length: 20 }, (_, at) =>
    at < 14 ? `D${at}` : `A${at - 14}`,
);

/**
 * The HC-SR04s a board's chip triggers and hears, for its sketch run
 * (ArduinoIO.rangers): those with TRIG and ECHO each wired straight to one
 * of its pins. Each answers what is set from outside, or its slider; and
 * nothing while it has under 4 V.
 */
export const rangersFor = (
    wired: ReturnType<typeof rangersOn>,
    board: string,
    bench: () => Bench,
    knobs: () => ReadonlyMap<string, number>,
): Ranger[] => {
    const pin = (keys: string[]) =>
        PIN_NAMES.indexOf(
            keys
                .find((key) => key.startsWith(`${board}.`))
                ?.slice(board.length + 1) ?? '',
        );

    return wired.flatMap(({ id, name, trig, echo }) => {
        const [from, to] = [pin(trig), pin(echo)];

        if (from < 0 || to < 0) {
            return [];
        }

        return [
            {
                trig: from,
                echo: to,
                cm: () => {
                    const { volts } = bench();
                    const supply =
                        (volts.get(`${name}.VCC`) ?? 0) -
                        (volts.get(`${name}.GND`) ?? 0);

                    if (supply < 4) {
                        return undefined;
                    }

                    const set = worldOf(id);

                    return set && 'distance' in set
                        ? (set.distance ?? null)
                        : distanceOfKnob(knobs().get(id) ?? 0.5);
                },
            },
        ];
    });
};

/**
 * For a breadboard's panel: each board's HC-SR04s by its name, the same
 * list while the wiring stays the same (the chip asks each millisecond).
 */
export function useRangers(
    items: () => Item[],
    bench: () => Bench,
    knobs: () => ReadonlyMap<string, number>,
) {
    // Read only on a board that has one
    const wired = computed(() =>
        items().some((item) => symbolOf(item.symbol)?.sim === 'ultrasonic')
            ? rangersOn(items())
            : [],
    );
    const made = new Map<string, { from: unknown; list: Ranger[] }>();

    return (board: string) => (): Ranger[] => {
        const now = wired.value;
        let kept = made.get(board);

        if (kept?.from !== now) {
            kept = { from: now, list: rangersFor(now, board, bench, knobs) };
            made.set(board, kept);
        }

        return kept.list;
    };
}
