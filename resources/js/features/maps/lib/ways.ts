import type { TravelMode, Weekday } from '@/lib/maps';
import { byCar } from './estimates';
import type { Due, Takes } from './gap';
import { setOff } from './gap';
import type { LegMode } from './format';
import { linesIn } from './metro';
import type { LegOverride, LegRow, TypedWay } from './trip';

// The ways one could go between two of a trip's places, side by side: what
// was typed in for each, or what our routers make of it. One of them is the
// way the day is laid out with; the others wait to be chosen.

/** What the routers make of a way: a car's is an ordinary hour's (estimates), a metro's no timetable's. */
export type Found = {
    minutes: number;
    km?: number;
    note?: string;
    ferry?: boolean;
    metro?: MetroSaid;
};

/** A metro route in brief, to tell it from another. */
export type MetroSaid = {
    rides: { badge: string; colour: string }[];
    /** Where one gets out, and by which exit. */
    out: string;
    exit: string | null;
    /** On foot in all, minutes. */
    walk: number;
};

/** What is found, by how one goes: by metro there can be several ways. */
export type Answers = Partial<Record<LegMode, Found[]>>;

export type Way = TypedWay & {
    km?: number;
    /** Over water by boat: the wait for one isn't in its time. */
    ferry?: boolean;
    metro?: MetroSaid;
    /** What we make its time, where what was typed in is quite another. */
    reckoned?: number;
    chosen: boolean;
    /** The least time of those known. */
    quickest: boolean;
    /** Typed in or put in, rather than only worked out just now. */
    kept: boolean;
    /** When to set off by it: in time to be somewhere for a time, or as soon as one can. */
    leaves: number;
    /** Whether there is free time before that. */
    waits: boolean;
};

/** A time typed in this far from ours has ours beside it, min. */
const FAR_OFF = 5;

/** Walked further than this, a way isn't offered, min. */
const WALK_MOST = 120;

/** How the day itself goes there, with nothing chosen for the leg. */
export const routedMode = (
    leg: Pick<LegRow, 'transfer'>,
    day: TravelMode,
): LegMode =>
    leg.transfer || day === 'auto'
        ? 'taxi'
        : day === 'bicycle'
          ? 'cycle'
          : 'walk';

const only = ({ mode, minutes, cost, note }: TypedWay): TypedWay => ({
    mode,
    minutes,
    cost,
    note,
});

/** One way, or two of the same kind: by metro, by the lines its note names. */
const nameOf = ({ mode, note = '' }: { mode: LegMode; note?: string }) =>
    mode === 'metro' ? `metro ${linesIn(note).sort().join() || note}` : mode;

/** Each way there is, the least time first. */
export function waysOf(
    leg: Pick<LegRow, 'manual' | 'leg' | 'transfer' | 'since'>,
    day: TravelMode,
    found: Answers,
    weekday: Weekday | null = null,
    due?: Due,
): Way[] {
    const routed = routedMode(leg, day);
    const typed = [
        ...(leg.manual ? [only(leg.manual)] : []),
        ...(leg.manual?.others ?? []).map(only),
    ];
    const known: Answers = {
        ...found,
        // The day's own route, worked out already
        ...(leg.leg
            ? {
                  [routed]: [
                      {
                          minutes: Math.max(
                              1,
                              Math.round(leg.leg.seconds / 60),
                          ),
                          km: leg.leg.km,
                          ferry: leg.leg.ferry,
                      },
                  ],
              }
            : {}),
    };

    /** Set off in time, or at once; by car, it takes as long as it does then. */
    const going = (takes: Takes) => {
        const off = setOff(leg.since, takes, due);

        return {
            minutes: Math.round(off.takes),
            leaves: off.leaves,
            waits: off.free > 0,
        };
    };

    const chosen = leg.manual?.mode ?? routed;
    const all = (Object.entries(known) as [LegMode, Found[]][]).flatMap(
        ([mode, ways]) => ways.map((way) => ({ ...way, mode })),
    );
    const ways: Omit<Way, 'quickest'>[] = typed.map((way, at) => {
        const ours = all.find((one) => nameOf(one) === nameOf(way));

        return {
            ...way,
            ...going(way.minutes),
            km: ours?.km,
            metro: ours?.metro,
            reckoned:
                way.mode === 'metro' &&
                ours &&
                Math.abs(ours.minutes - way.minutes) >= FAR_OFF
                    ? ours.minutes
                    : undefined,
            chosen: !!leg.manual && at === 0,
            kept: true,
        };
    });

    for (const way of all) {
        const { mode } = way;

        if (
            !typed.some((one) => nameOf(one) === nameOf(way)) &&
            (mode !== 'walk' || way.minutes <= WALK_MOST || chosen === 'walk')
        ) {
            ways.push({
                mode,
                ...going(
                    mode === 'taxi'
                        ? (leaves) =>
                              byCar(
                                  { minutes: way.minutes, km: way.km ?? 0 },
                                  leaves,
                                  weekday,
                              )
                        : way.minutes,
                ),
                cost: 0,
                note: way.note ?? '',
                km: way.km,
                ferry: way.ferry,
                metro: way.metro,
                chosen: !leg.manual && mode === chosen,
                kept: false,
            });
        }
    }

    ways.sort((a, b) => a.minutes - b.minutes);

    return ways.map((way, at) => ({
        ...way,
        // ...by our own time for it too, where one was typed in
        quickest:
            at === 0 &&
            ways.length > 1 &&
            ways[1].minutes > Math.max(way.minutes, way.reckoned ?? 0),
    }));
}

/**
 * The leg with a way chosen for it. What was typed in for the others -- a
 * fare, a line to take -- stays with it, to go back to. Null for the day's own
 * way with nothing else to keep: the leg is the router's again.
 */
export function chooseWay(
    now: LegOverride | undefined,
    way: TypedWay,
    routed: LegMode,
): LegOverride | null {
    const others = [...(now ? [now] : []), ...(now?.others ?? [])]
        .map(only)
        .filter(
            (one) =>
                nameOf(one) !== nameOf(way) &&
                (one.cost > 0 || one.note !== ''),
        );

    if (way.mode === routed && !way.cost && !way.note && !others.length) {
        return null;
    }

    return { ...only(way), ...(others.length ? { others } : {}) };
}
