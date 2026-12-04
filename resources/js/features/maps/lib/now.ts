import { formatDuration, legMode } from './format';
import { timeAt } from './gap';
import type { LegMode } from './format';
import type { LegRow, Row } from './trip';
import { minutesOfDay } from './trip';

// Where one is in a day as it was planned, and what comes next: what someone
// on the trip opens it to see.

export type Now =
    | { kind: 'leave'; leg: LegRow; minutes: number }
    | { kind: 'going'; leg: LegRow; there: number }
    | { kind: 'at'; name: string; until: number };

/** "23:40", or "00:40 +1" past midnight, as minutes after the day's. */
const minutesIn = (time: string) => {
    const [clock, days] = time.split(' +');

    return minutesOfDay(clock) + Number(days ?? 0) * 1440;
};

/** At this minute of the day; null when the day is over, or nothing is planned. */
export function nowIn(rows: Row[], minute: number): Now | null {
    for (const row of rows) {
        if (row.kind === 'leg' && row.takes !== null) {
            if (minute < row.leaves) {
                return {
                    kind: 'leave',
                    leg: row,
                    minutes: Math.round(row.leaves - minute),
                };
            }

            if (minute < row.leaves + row.takes) {
                return {
                    kind: 'going',
                    leg: row,
                    there: row.leaves + row.takes,
                };
            }
        }

        if (row.kind === 'stop' && minute < minutesIn(row.leave)) {
            return {
                kind: 'at',
                name: row.stop.name,
                until: minutesIn(row.leave),
            };
        }
    }

    return null;
}

/** The same in words: what to do, then how. */
export function nowWords(
    now: Now,
    modeOf: (leg: LegRow) => LegMode,
): { what: string; how: string } {
    if (now.kind === 'at') {
        return { what: `At ${now.name}`, how: `until ${timeAt(now.until)}` };
    }

    const way = `${legMode(modeOf(now.leg)).label} ${formatDuration((now.leg.takes ?? 0) * 60)}`;

    return now.kind === 'going'
        ? {
              what: `On the way to ${now.leg.to.name}`,
              how: `${way} · there ${timeAt(now.there)}`,
          }
        : {
              what: `Leave ${timeAt(now.leg.leaves)} for ${now.leg.to.name}`,
              how: `${way} · in ${formatDuration(now.minutes * 60)}`,
          };
}
