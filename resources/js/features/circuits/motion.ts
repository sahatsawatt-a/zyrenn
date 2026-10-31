import type { Pose } from '@/features/designs/components/moving';
import type { PartReading } from './simulate';
import { filamentColour } from './bulbs';

type Point = [number, number, number];
type Axis = 'x' | 'y' | 'z';

/**
 * What moves in a part's 3D, kept in its record (part.json `motion`): the
 * pieces of its model, by name ("knurl_*" for all that start so), and how --
 * turned about a point between two angles, slid by so much, spun, or lit.
 * `live` says what on a circuit sets it: a pot's knob, a bulb's glow, a
 * button held, a switch's side, a servo's angle, a motor's speed.
 */
export type Motion = {
    parts: string[];
    turn?: { axis: Axis; about: Point; from: number; to: number };
    slide?: Point;
    // Turns a second at full speed
    spin?: { axis: Axis; about: Point; rate: number };
    // "heat": a filament's colour, from dull red to white as it is driven;
    // `light: false` for one of many small ones (a display's segments),
    // that glows without a light of its own
    glow?: { colour?: string; at: Point; reach: number; light?: boolean };
    // Shown working as a sequence rather than a sweep: each character a
    // step of `beat` seconds (0.8 unless said), "1" lit and "0" dark (or
    // "0"-"9" as far along) -- a display counting, a bar graph filling
    steps?: string;
    beat?: number;
    live?: 'knob' | 'glow' | 'pressed' | 'on' | 'angle' | 'speed';
};

/** What a part on a circuit is doing now, to show its 3D so. */
export type Live = {
    reading?: PartReading;
    knob?: number;
    pressed?: boolean;
    on?: boolean;
};

/** Whether a piece of the model, by its name, is one this moves. */
export const moves = (motion: Motion, name: string) =>
    motion.parts.some((part) =>
        part.endsWith('*') ? name.startsWith(part.slice(0, -1)) : name === part,
    );

/** Whether something in it shines: worth seeing with the lights out. */
export const shines = (motion?: Motion[]) =>
    !!motion?.some((each) => each.glow);

/**
 * A bulb's light, seen as a warm one -- a filament's own colour, as hot as
 * it runs -- or a white one, as a daylight bulb is.
 */
export type Tint = 'warm' | 'white';

/** Whether it shines as a filament does, warm or white. */
export const tints = (motion?: Motion[]) =>
    !!motion?.some((each) => each.glow?.colour === 'heat');

// A daylight bulb's white, a little blue beside a filament's
const DAYLIGHT = [241, 245, 255];

/** A filament's colour as hot as it runs, whitened for a white bulb. */
const heatColour = (heat: number, tint: Tint) => {
    const warm = filamentColour(heat);

    if (tint === 'warm') {
        return warm;
    }

    const far = Math.min(Math.max((heat - 0.45) / 0.55, 0), 1);
    const rgb = [1, 3, 5].map((at) => parseInt(warm.slice(at, at + 2), 16));

    return `#${rgb
        .map((each, at) =>
            Math.round(each + (DAYLIGHT[at] - each) * far)
                .toString(16)
                .padStart(2, '0'),
        )
        .join('')}`;
};

const SECONDS = 4;
const wave = (t: number) => 0.5 + 0.5 * Math.sin((2 * Math.PI * t) / SECONDS);
const smooth = (x: number) => x * x * (3 - 2 * x);

/**
 * How far along it is, a few seconds into it being shown working: a knob
 * turned end to end and back from where it is drawn, a bulb warming up and
 * dimming, a button pressed and let go, a switch slid over and back.
 */
export const shownAt = (motion: Motion, t: number): number => {
    if (motion.steps) {
        const step =
            motion.steps[
                Math.floor(t / (motion.beat ?? 0.8)) % motion.steps.length
            ];

        return step === '1' ? 1 : Number(step) / 9 || 0;
    }

    switch (motion.live) {
        case 'pressed': {
            const at = t % 1.5;

            return at < 0.15
                ? smooth(at / 0.15)
                : at < 0.6
                  ? 1
                  : at < 0.75
                    ? 1 - smooth((at - 0.6) / 0.15)
                    : 0;
        }
        case 'on': {
            const at = t % 3;
            const slid = Math.min(1, Math.max(0, (at - 1) / 0.25));
            const back = Math.min(1, Math.max(0, (at - 2.5) / 0.25));

            return smooth(slid) - smooth(back);
        }
        case 'glow':
        case 'speed':
            return 0.5 - 0.5 * Math.cos((2 * Math.PI * t) / SECONDS);
        default:
            return wave(t);
    }
};

/** How far along it is on a circuit, from what the bench says of it. */
export const liveAt = (motion: Motion, live: Live): number => {
    switch (motion.live) {
        case 'knob':
            return live.knob ?? 0.5;
        case 'glow':
            return live.reading?.glow ?? 0;
        case 'pressed':
            return live.pressed ? 1 : 0;
        case 'on':
            return live.on ? 1 : 0;
        case 'angle':
            return (live.reading?.angle ?? 90) / 180;
        case 'speed':
            return live.reading?.speed ?? 0;
        default:
            return 0.5;
    }
};

/**
 * Its pose, so far along (0 to 1; a bulb over its volts more, a motor's
 * speed signed by its way round); a spinning piece is as far round as it has
 * got by now, `spun` turns; a bulb's light warm or white (`tint`).
 */
export const poseAt = (
    motion: Motion,
    along: number,
    spun = 0,
    tint: Tint = 'warm',
): Pose => {
    if (motion.turn) {
        const { axis, about, from, to } = motion.turn;

        return { turn: { axis, about, angle: from + (to - from) * along } };
    }

    if (motion.slide) {
        return {
            offset: motion.slide.map((each) => each * along) as Point,
        };
    }

    if (motion.spin) {
        const { axis, about } = motion.spin;

        return { turn: { axis, about, angle: (spun % 1) * 360 } };
    }

    if (motion.glow) {
        const { colour, at, reach, light } = motion.glow;

        return {
            glow: {
                amount: along,
                // A filament's light follows its heat: light goes as its
                // volts to the 3.4, its colour as the volts (bulbs.ts)
                colour:
                    colour === 'heat'
                        ? heatColour(
                              Math.pow(Math.max(0, along), 1 / 3.4),
                              tint,
                          )
                        : colour,
                at,
                reach,
                ...(light === false ? { light } : {}),
                ...(colour === 'heat' ? { hot: true } : {}),
            },
        };
    }

    return {};
};
