// A circuit running on the bench, as a robot's twin (#146) takes it: what
// each servo and motor is told to do, and what each sensor senses set back
// from the twin's world (world.ts). The bench is worked out where the board
// is shown (useBoardCircuit), and a sketch run from its panel
// (BreadboardPanel); each says so here, so a twin shown anywhere on the
// page follows the same run.
import type { MaybeRefOrGetter } from 'vue';
import { computed, onScopeDispose, shallowRef, toValue, watch } from 'vue';
import { symbolOf, wordsOf } from '@/features/boards/circuit/symbols';
import type { Item } from '@/features/boards/model/items';
import type { Bench } from './bench/types';
import { clearWorld, setWorld } from './world';
import type { WorldReading } from './world';

/**
 * What a part that moves is told: a servo's angle in degrees (0 to 180;
 * null while it has no power or no pulses), a DC motor's speed against its
 * full speed, -1 (full back) to 1 (full ahead) -- by the way its legs are
 * driven, through an L298N or a transistor, PWM taken as its average.
 */
export type Actuator =
    | { kind: 'servo'; angle: number | null }
    | { kind: 'motor'; speed: number };

/** Each servo and motor on these items, by item id, as this bench has them. */
export const actuatorsOf = (
    items: Item[],
    bench: Bench | null | undefined,
): Map<string, Actuator> => {
    const out = new Map<string, Actuator>();

    for (const item of items) {
        const sim = symbolOf(item.symbol)?.sim;
        const reading = bench?.ok ? bench.parts.get(item.id) : undefined;

        if (sim === 'servo') {
            out.set(item.id, {
                kind: 'servo',
                angle: reading?.angle ?? null,
            });
        } else if (sim === 'motor') {
            const speed = reading?.speed ?? 0;

            out.set(item.id, {
                kind: 'motor',
                // -0 said as 0
                speed:
                    Math.round(Math.max(-1, Math.min(1, speed)) * 1000) /
                        1000 || 0,
            });
        }
    }

    return out;
};

/** What a part of a twin does: moves, or senses one thing of the world. */
export type TwinPartKind =
    | 'servo'
    | 'motor'
    | 'distance'
    | 'motion'
    | 'light'
    | 'line';

const KINDS: Record<string, TwinPartKind> = {
    servo: 'servo',
    motor: 'motor',
    ultrasonic: 'distance',
    pir: 'motion',
    ldr: 'light',
    irline: 'line',
};

/** The parts of these items a twin moves or feeds, with their names on the board ("M1"). */
export const twinPartsOf = (items: Item[]) =>
    items.flatMap((item) => {
        const kind = KINDS[symbolOf(item.symbol)?.sim ?? ''];

        return kind && !item.hidden
            ? [{ id: item.id, name: wordsOf(item).name, kind }]
            : [];
    });

// Every bench worked out on the page now, by who works it out
const benches = shallowRef<ReadonlyMap<object, Bench>>(new Map());
// The Unos running a sketch now, by item id
const sketches = shallowRef<ReadonlySet<string>>(new Set());

/** A bench worked out on the page (null once it is gone): useBoardCircuit's. */
export const showBench = (by: object, bench: Bench | null): void => {
    const now = new Map(benches.value);

    if (bench) {
        now.set(by, bench);
    } else {
        now.delete(by);
    }

    benches.value = now;
};

/** An Uno's sketch started or stopped: BreadboardPanel's. */
export const sketchRunning = (uno: string, on: boolean): void => {
    if (sketches.value.has(uno) === on) {
        return;
    }

    const now = new Set(sketches.value);

    if (on) {
        now.add(uno);
    } else {
        now.delete(uno);
    }

    sketches.value = now;
};

/**
 * A twin of the circuit on these items: `actuators` follows the bench as it
 * is worked out again (each time a pin, a pulse or a sensor changes, 20
 * times a second at most); `running` while one of its Unos runs a sketch;
 * `setWorld` sets what a sensor senses, by its item id; `onFrame` calls back
 * each animation frame while a sketch runs, with the actuators then. What
 * this twin set is let go when it is gone.
 */
export function useCircuitTwin(items: MaybeRefOrGetter<Item[]>) {
    const bench = computed(() => {
        const ids = new Set(toValue(items).map((item) => item.id));

        // The one that has these parts: a page shows one circuit as a rule
        return (
            [...benches.value.values()].find((each) =>
                [...each.parts.keys()].some((id) => ids.has(id)),
            ) ?? null
        );
    });
    const actuators = computed(() => actuatorsOf(toValue(items), bench.value));
    const parts = computed(() => twinPartsOf(toValue(items)));
    const running = computed(() =>
        toValue(items).some((item) => sketches.value.has(item.id)),
    );
    const set = new Set<string>();

    const frames = new Set<(now: Map<string, Actuator>) => void>();
    let frame = 0;
    const tick = () => {
        frame = 0;

        if (!running.value || !frames.size) {
            return;
        }

        frames.forEach((each) => each(actuators.value));
        frame = requestAnimationFrame(tick);
    };
    const loop = () => {
        if (!frame && running.value && frames.size) {
            frame = requestAnimationFrame(tick);
        }
    };

    watch(running, loop);

    onScopeDispose(() => {
        cancelAnimationFrame(frame);
        frames.clear();
        clearWorld(set);
    });

    return {
        parts,
        actuators,
        running,
        bench,
        setWorld(id: string, reading: WorldReading) {
            set.add(id);
            setWorld(id, reading);
        },
        clearWorld(ids?: Iterable<string>) {
            const going = [...(ids ?? set)];

            going.forEach((id) => set.delete(id));
            clearWorld(going);
        },
        onFrame(each: (now: Map<string, Actuator>) => void) {
            frames.add(each);
            loop();

            return () => frames.delete(each);
        },
    };
}
