import { latestFor } from './estimates';
import { formatDuration } from './format';
import { clock } from './trip';

// The gap between when you'd get somewhere and the time you must be there: a
// booking, a hotel's check-in, a flight. Times are minutes after the day's
// midnight, as the day is laid out (dayTimeline).

/** A time to be somewhere. */
export type Due = {
    kind: 'booking' | 'check-in' | 'airport';
    /** From when -- or, for a flight, by when. */
    from: number;
    /** Until when one can come, for a booking that is a while. */
    until?: number;
};

export type Gap = Due & {
    /** When you'd get there; null while the way there is being worked out. */
    there: number | null;
    /** Before it, in good time for it, or after it. */
    state: 'early' | 'in' | 'late' | 'unknown';
    /** How early, how late, or how long is left of it. */
    minutes: number;
    /** The latest to set off and be there in time, when the way is known. */
    leaveBy: number | null;
};

/** Early by this much or less is only being on time, min. */
export const ON_TIME = 15;

/** How long a way takes: always the same or, by car, as when one leaves. */
export type Takes = number | ((leaves: number) => number);

export const takesAt = (takes: Takes, leaves: number) =>
    typeof takes === 'function' ? takes(leaves) : takes;

/** Less time than this before a flight isn't free: it is time in hand, min. */
const BEFORE_FLYING = 60;

/**
 * When to set off for somewhere one could go at `since`: then -- or, with a
 * time to be there hours on, when that asks for it. What is between is free.
 */
export function setOff(
    since: number,
    takes: Takes,
    due?: Due,
): { leaves: number; takes: number; free: number } {
    // A hotel's check-in is no reason to wait: the bags can go there first
    if (due && due.kind !== 'check-in') {
        const leaves = latestFor(due.from, (now) => takesAt(takes, now));
        const free = Math.floor(leaves - since);

        if (free > (due.kind === 'airport' ? BEFORE_FLYING : ON_TIME)) {
            return { leaves, takes: takesAt(takes, leaves), free };
        }
    }

    return { leaves: since, takes: takesAt(takes, since), free: 0 };
}

/**
 * The gap for a time to be there, getting there at `there` by a way that takes
 * `takes` -- by car, that hangs on when one leaves.
 */
export function gapOf(
    due: Due,
    there: number | null,
    takes: Takes | null,
): Gap {
    const leaves =
        takes === null
            ? null
            : latestFor(due.from, (now) => takesAt(takes, now));
    const gap = {
        ...due,
        there,
        leaveBy: leaves !== null && leaves >= 0 ? leaves : null,
    };

    if (there === null) {
        return { ...gap, state: 'unknown', minutes: 0 };
    }

    // To the minute, as it is shown: 17:59:40 is 18:00
    const at = Math.round(there);
    const last = due.until ?? due.from;

    if (at < due.from) {
        return { ...gap, state: 'early', minutes: due.from - at };
    }

    return at <= last
        ? { ...gap, state: 'in', minutes: last - at }
        : { ...gap, state: 'late', minutes: at - last };
}

export const timeAt = (minutes: number) => clock('00:00', minutes * 60);

const lasting = (minutes: number) => formatDuration(minutes * 60);

export type GapWords = {
    tone: 'wait' | 'ok' | 'late';
    /** What it is: "Booked 18:00–21:30". */
    due: string;
    /** The gap itself: "8 h 13 min early". Empty while it isn't known. */
    gap: string;
    /** When you'd get there. */
    there: string;
    /** When to set off, where that helps. */
    leave: string;
};

/** A gap in words, the gap itself first to be read. */
export function gapWords(gap: Gap): GapWords {
    const from = timeAt(gap.from);
    const due = {
        booking: gap.until
            ? `Booked ${from}–${timeAt(gap.until)}`
            : `Booked for ${from}`,
        'check-in': `Check-in from ${from}`,
        airport: `Be there by ${from}`,
    }[gap.kind];
    const there = gap.there === null ? '' : `There at ${timeAt(gap.there)}`;

    if (gap.state === 'unknown') {
        return { tone: 'ok', due, gap: '', there, leave: '' };
    }

    const leaveBy =
        gap.leaveBy === null ? '' : `Leave by ${timeAt(gap.leaveBy)}`;

    if (gap.state === 'late') {
        return {
            tone: 'late',
            due,
            gap: `${lasting(gap.minutes)} late`,
            there,
            leave: leaveBy && `${leaveBy} to be on time`,
        };
    }

    if (gap.kind === 'airport') {
        return {
            tone: 'ok',
            due,
            gap: gap.minutes ? `${lasting(gap.minutes)} to spare` : 'On time',
            there,
            leave: leaveBy && `${leaveBy} at the latest`,
        };
    }

    if (gap.state === 'in') {
        return {
            tone: 'ok',
            due,
            gap:
                gap.until && Math.round(gap.there ?? 0) > gap.from
                    ? `In time, ${lasting(gap.minutes)} left`
                    : 'On time',
            there,
            leave: '',
        };
    }

    const wait = gap.minutes > ON_TIME;

    return {
        tone: wait ? 'wait' : 'ok',
        due,
        gap: `${lasting(gap.minutes)} early`,
        there,
        leave: !wait
            ? ''
            : gap.kind === 'check-in'
              ? 'Ask to leave your bags till then'
              : leaveBy && `${leaveBy} to be there at ${from}`,
    };
}
