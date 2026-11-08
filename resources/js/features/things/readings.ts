// A thing's readings as it says them (#167): every number in its messages,
// found by its JSON path -- sensors.knob, joints.a, relay -- kept for the
// last two minutes to draw, each its own graph unless pinned to another.

/** How far back a graph shows, at the most... */
export const WINDOW = 120_000;
/** ...and at the least, while it is new: it grows to the whole of it. */
export const SHORTEST = 20_000;
/** A reading not heard for this long at the least is greyed out. */
export const STALE_AFTER = 5000;

const MOST_POINTS = 3000;
const MOST_SERIES = 40;
const MOST_DEPTH = 5;
const MOST_ITEMS = 8;

export type Point = { at: number; value: number };

export type Series = {
    path: string;
    // Its last part, as it is shown big: "knob" of sensors.knob
    name: string;
    points: Point[];
    // A true or false ever said, or a 0 and a 1 and nothing else: on or off
    onOff: boolean;
    sawBoolean: boolean;
    sawZero: boolean;
    sawOne: boolean;
    sawOther: boolean;
    last: Point;
    // As the board said it, before its part's calibration made it real (#172)
    raw: number;
};

/** Every number in a message by its path, true and false as 1 and 0. */
export const numbersOf = (
    message: unknown,
    prefix = '',
    depth = 0,
): { path: string; value: number; boolean: boolean }[] => {
    if (typeof message === 'number') {
        return prefix && Number.isFinite(message)
            ? [{ path: prefix, value: message, boolean: false }]
            : [];
    }

    if (typeof message === 'boolean') {
        return prefix
            ? [{ path: prefix, value: message ? 1 : 0, boolean: true }]
            : [];
    }

    if (!message || typeof message !== 'object' || depth >= MOST_DEPTH) {
        return [];
    }

    const entries = Array.isArray(message)
        ? message.slice(0, MOST_ITEMS).map((each, at) => [String(at), each])
        : Object.entries(message);

    return entries.flatMap(([key, each]) =>
        numbersOf(each, prefix ? `${prefix}.${key}` : key, depth + 1),
    );
};

/** A value as it is shown: as said, to two places at the most. */
export const shown = (value: number) =>
    Number.isInteger(value) ? String(value) : String(Number(value.toFixed(2)));

/** Each reading a thing has said in the last two minutes. */
export class Readings {
    series = new Map<string, Series>();
    /** A raw reading made real, by its path: its part's calibration (#172). */
    real: ((path: string, raw: number) => number) | null = null;

    add(message: unknown, at: number) {
        for (const { path, value: raw, boolean } of numbersOf(message)) {
            const value = this.real && !boolean ? this.real(path, raw) : raw;
            let series = this.series.get(path);

            if (!series) {
                if (this.series.size >= MOST_SERIES) {
                    continue;
                }

                series = {
                    path,
                    name: path.split('.').at(-1) ?? path,
                    points: [],
                    onOff: false,
                    sawBoolean: false,
                    sawZero: false,
                    sawOne: false,
                    sawOther: false,
                    last: { at, value },
                    raw,
                };
                this.series.set(path, series);
            }

            series.sawBoolean ||= boolean;
            series.sawZero ||= value === 0;
            series.sawOne ||= value === 1;
            series.sawOther ||= value !== 0 && value !== 1;
            // Until both have been seen, a 0 is only a number
            series.onOff =
                series.sawBoolean ||
                (series.sawZero && series.sawOne && !series.sawOther);
            series.last = { at, value };
            series.raw = raw;
            series.points.push(series.last);

            if (series.points.length > MOST_POINTS) {
                series.points.splice(0, series.points.length - MOST_POINTS);
            }
        }
    }

    /** Older than the window let go, but the one before it: the line comes in from the left. */
    trim(now: number) {
        for (const series of this.series.values()) {
            const first = series.points.findIndex(
                (point) => point.at >= now - WINDOW,
            );

            if (first > 1) {
                series.points.splice(0, first - 1);
            } else if (first === -1 && series.points.length > 1) {
                series.points.splice(0, series.points.length - 1);
            }
        }
    }

    clear() {
        this.series.clear();
    }
}

const kept = new Map<string, Readings>();

/** A thing's readings for as long as this page is open. */
export const readingsFor = (ref: string) => {
    let readings = kept.get(ref);

    if (!readings) {
        readings = new Readings();
        kept.set(ref, readings);
    }

    return readings;
};

/**
 * Whether a reading has stopped coming in: not heard for three of its usual
 * gaps, and five seconds at the least.
 */
export const stale = (series: Series, now: number) => {
    const { points } = series;
    const recent = points.slice(-6);
    const gaps = recent
        .slice(1)
        .map((point, at) => point.at - recent[at].at)
        .sort((a, b) => a - b);
    const usual = gaps.length ? gaps[Math.floor(gaps.length / 2)] : 0;

    return now - series.last.at > Math.max(STALE_AFTER, usual * 3);
};

/** How far back the graphs show: as long as they have been heard, 20 s to 2 min. */
export const spanOf = (series: Iterable<Series>, now: number) => {
    let first = now;

    for (const each of series) {
        first = Math.min(first, each.points[0]?.at ?? now);
    }

    return Math.min(WINDOW, Math.max(SHORTEST, now - first));
};

/** A span in words: "45 s", "2 min". */
export const spanWords = (span: number) =>
    span >= 60_000
        ? `${Number((span / 60_000).toFixed(1))} min`
        : `${Math.round(span / 1000)} s`;

/** The range a graph's scale fits: what is shown, with a little room. */
export const rangeOf = (points: Point[]): [number, number] => {
    if (!points.length) {
        return [0, 1];
    }

    let low = Infinity;
    let high = -Infinity;

    for (const { value } of points) {
        low = Math.min(low, value);
        high = Math.max(high, value);
    }

    if (high - low < 1e-9) {
        const room = Math.abs(high) * 0.1 || 1;

        return [low - room, high + room];
    }

    const room = (high - low) * 0.08;

    return [low - room, high + room];
};

/**
 * The line of a reading over the window ending now, for an SVG path in a
 * box `width` by `height`: steps for one that is on or off.
 */
export const lineOf = (
    points: Point[],
    now: number,
    width: number,
    height: number,
    [low, high]: [number, number],
    steps = false,
    window = WINDOW,
) => {
    const x = (at: number) => width - ((now - at) / window) * width;
    const y = (value: number) =>
        height - ((value - low) / (high - low || 1)) * height;
    const parts: string[] = [];

    points.forEach((point, at) => {
        const [px, py] = [x(point.at).toFixed(1), y(point.value).toFixed(1)];

        if (at === 0) {
            parts.push(`M${px},${py}`);
        } else if (steps) {
            parts.push(`H${px}`, `V${py}`);
        } else {
            parts.push(`L${px},${py}`);
        }
    });

    // One point alone, a dash
    if (points.length === 1) {
        parts.push(`H${Math.min(width, x(points[0].at) + 4).toFixed(1)}`);
    }

    // On to now, flat, while it is still said
    if (points.length && steps) {
        parts.push(`H${x(now).toFixed(1)}`);
    }

    return parts.join(' ');
};

// ------------------------------------------- What is hidden and pinned
export type Choices = { hidden: string[]; pins: [string, string][] };

const keyOf = (ref: string) => `things.graphs.${ref}`;

/** A thing's choices, as kept in this browser. */
export const choicesFor = (ref: string): Choices => {
    try {
        const kept = JSON.parse(localStorage.getItem(keyOf(ref)) ?? 'null');

        return {
            hidden: Array.isArray(kept?.hidden) ? kept.hidden.map(String) : [],
            pins: Array.isArray(kept?.pins)
                ? kept.pins
                      .filter(
                          (pin: unknown) =>
                              Array.isArray(pin) && pin.length === 2,
                      )
                      .map((pin: unknown[]) => [String(pin[0]), String(pin[1])])
                : [],
        };
    } catch {
        return { hidden: [], pins: [] };
    }
};

export const keepChoices = (ref: string, choices: Choices) => {
    try {
        localStorage.setItem(keyOf(ref), JSON.stringify(choices));
    } catch {
        // Kept for this visit only
    }
};

/** Pinned with each other: this one to that, either taken off what it was pinned to before. */
export const pinned = (
    choices: Choices,
    one: string,
    other: string,
): Choices => ({
    ...choices,
    pins: [
        ...choices.pins.filter(
            (pin) => !pin.includes(one) && !pin.includes(other),
        ),
        [one, other],
    ],
});

export const unpinned = (choices: Choices, one: string): Choices => ({
    ...choices,
    pins: choices.pins.filter((pin) => !pin.includes(one)),
});

/**
 * The graphs to draw, in the order the readings were first said: one for
 * each reading not hidden, two pinned together on one.
 */
export const graphsOf = (paths: string[], choices: Choices): string[][] => {
    const shownPaths = paths.filter((path) => !choices.hidden.includes(path));
    const done = new Set<string>();
    const graphs: string[][] = [];

    for (const path of shownPaths) {
        if (done.has(path)) {
            continue;
        }

        const pin = choices.pins.find((each) => each.includes(path));
        const other = pin?.find((each) => each !== path);
        const together =
            other && shownPaths.includes(other) && !done.has(other)
                ? [path, other]
                : [path];

        together.forEach((each) => done.add(each));
        graphs.push(together);
    }

    return graphs;
};
