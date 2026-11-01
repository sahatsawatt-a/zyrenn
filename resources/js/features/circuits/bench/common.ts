// Small things the bench's stages share: what a transistor, an LED and a
// battery are taken to do, an AC adapter's value, when a charge is still
// changing, a trouble marked on a part, and lists said once.
import { amountOf, recordOf } from '../catalogue';
import type { Fix } from '../fixes';
import type { Break, PartReading, Trouble } from './types';

// A board's pins -- what they sag by, give and take -- are its profile's (boards.ts)
/** The gain of each kind of transistor, and its base's drop. */
export const TRANSISTORS: Record<string, { gain: number; drop: number }> = {
    bb_npn: { gain: 100, drop: 0.7 },
    bb_tip120: { gain: 1000, drop: 1.4 },
};
/** An LED as bright as it gets, and as much as it takes (its record's peak). */
export const LED_FULL = 0.015;
export const ledMost = () =>
    amountOf(recordOf('bb_led')?.peaks?.current) ?? 0.03;
/** A battery asked for more than this is shorted, near enough. */
export const SHORTED = 2;

/** An AC adapter's value, "9V 50Hz": its rms volts and how many times a second it swings. */
export const acOf = (value: string) => ({
    volts: Number(/(\d+(?:\.\d+)?)\s*V\b/i.exec(value)?.[1] ?? 9),
    hertz: Number(/(\d+(?:\.\d+)?)\s*Hz\b/i.exec(value)?.[1] ?? 50),
});

/**
 * Whether a capacitor is still charging: by how fast, not by how much a step,
 * which would stop a slow one short of full at the page's sixty a second.
 * 2 mV a second: a 10 s one is left within 20 mV.
 */
export const charging = (now: number, was: number, step: number) =>
    Math.abs(now - was) / step > 0.002;

/** Marks what is wrong with a part, for the board to show on it. */
export const troubled = (
    parts: Map<string, PartReading>,
    id: string,
    trouble: Trouble,
) => {
    const now = parts.get(id) ?? { voltage: 0, current: 0 };

    parts.set(id, { ...now, trouble: [...(now.trouble ?? []), trouble] });
};

/** Each of a list once, as it first comes. */
const distinct =
    <T>(same: (one: T, other: T) => boolean) =>
    (list: T[]) =>
        list.filter(
            (one, at) => list.findIndex((each) => same(each, one)) === at,
        );

/** Each part or pin broken once. */
export const distinctBreaks = distinct<Break>(
    (one, other) => one.item === other.item && one.what === other.what,
);

/** Each fix to each warning once. */
export const distinctFixes = distinct<Fix>(
    (one, other) => one.problem === other.problem && one.fix === other.fix,
);
