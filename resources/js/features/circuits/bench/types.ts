// What the bench is given and what it says: the state a circuit is run in
// (its pins, buttons, knobs, time going by), and each part's reading, the
// warnings and the fixes that come out.
import type { Fix } from '../fixes';
import type { WorldReading } from '../world';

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
    // What sensors sense, set from outside (a twin's world), by item id:
    // over a PIR's click, an LDR's slider, a line sensor's click (world.ts)
    world?: ReadonlyMap<string, WorldReading>;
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
    // A potentiometer: the volts on its wiper, from ground
    wiper?: number;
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
    // Each board pin that is wired: what the sketch drives it to (null, an
    // input), the volts on it (what an input reads) and what it is asked to give
    pins: {
        part: string;
        pin: string;
        volts: number | null;
        level: number;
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

/** What a motor's start does to a part, for a moment (steadyBench). */
export type Surge = {
    item: string;
    name: string;
    tag: string;
    text: string;
    fix?: string;
};

/**
 * A bench worked out once (benchOnce): with what starting does, and what
 * each piece carried, for a cycle to add up.
 */
export type Once = Bench & {
    surges?: Surge[];
    flows?: Map<string, { current: number; power: number }>;
};
