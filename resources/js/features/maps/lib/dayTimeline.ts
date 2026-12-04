import type { Candidate, Route, Weekday } from '@/lib/maps';
import { byCar } from '@/features/maps/lib/estimates';
import { gapOf, setOff, takesAt } from '@/features/maps/lib/gap';
import { timeOf, visitProblem } from '@/features/maps/lib/hours';
import type { Due, Gap, Takes } from '@/features/maps/lib/gap';
import type {
    Entry,
    Row,
    Stay,
    TripContent,
    TripDay,
} from '@/features/maps/lib/trip';
import {
    clock,
    costInTrip,
    legKey,
    minutesOfDay,
    timeIn,
} from '@/features/maps/lib/trip';

// A trip's day laid out in time (useTripPlan's timelineOf): every leg between
// two places with the clock at each, the check-ins, check-outs and flights
// that fall on it, what it costs, and what looks wrong with it.
export function dayTimelines(plan: {
    trip: TripContent;
    // Each day's route as it was worked out, by day id (and "id:in", "id:out")
    routes: Record<
        string,
        { loading: boolean; error: string; route: Route | null }
    >;
    dayOf: (dayId: string) => TripDay | undefined;
    indexOf: (day: TripDay) => number;
    weekdayOf: (index: number) => Weekday | null;
    endsOf: (day: TripDay) => { date: string };
    entriesOf: (day: TripDay) => Entry[];
}) {
    const { trip, routes, dayOf, indexOf, weekdayOf, endsOf, entriesOf } = plan;

    const hotelRow = (
        kind: 'drop' | 'night',
        stay: Stay,
        date: string,
        start: string,
        seconds: number,
        // When the ways so far are known
        takes: Takes | null,
    ): Row => {
        const checkingIn = stay.checkIn.slice(0, 10) === date;
        const from = timeIn(stay.checkIn);
        const arrive = clock(start, seconds);
        const early =
            checkingIn &&
            minutesOfDay(start) + seconds / 60 < minutesOfDay(from);

        return {
            kind: 'point',
            icon: 'hotel',
            place: stay.place,
            label:
                checkingIn || kind === 'drop'
                    ? `Check in at ${stay.place.name}`
                    : `Back at ${stay.place.name}`,
            time: arrive,
            note: checkingIn ? `check-in from ${from}` : '',
            problem: early
                ? `Check-in at ${stay.place.name} is from ${from} -- you get there at ${arrive}; leave the bags?`
                : null,
            // Come after it opens, there is nothing to say of it
            gap:
                early && takes !== null
                    ? gapOf(
                          { kind: 'check-in', from: minutesOfDay(from) },
                          minutesOfDay(start) + seconds / 60,
                          takes,
                      )
                    : undefined,
        };
    };

    /**
     * A day laid out in time: every leg between two places, the clock at
     * each, and the check-ins, check-outs and flights that fall on it.
     */
    const timelineOf = (dayId: string) => {
        const target = dayOf(dayId)!;
        const weekday = weekdayOf(indexOf(target));
        const { date } = endsOf(target);
        const entries = entriesOf(target);
        const legs = routes[dayId]?.route?.legs ?? [];
        const inbound = routes[`${dayId}:in`]?.route?.legs[0];
        const outbound = routes[`${dayId}:out`]?.route?.legs[0];

        // A landing day begins once you are out of the airport
        const landing = entries[0]?.kind === 'land' ? entries[0].arrival : null;
        const start = landing
            ? timeOf(minutesOfDay(timeIn(landing.at)) + landing.clearMinutes)
            : target.start;
        const at = (seconds: number) => minutesOfDay(start) + seconds / 60;

        const rows: Row[] = [];
        let seconds = 0;
        let travel = 0;
        let transfers = 0;
        let fares = 0;
        let legIndex = 0;
        let sights = 0;
        let flying = false;
        let previous: { kind: string; place: Candidate } | null = null;
        // How long the last way takes, and whether every one so far is known:
        // a time reached by one that isn't would be made up
        let takes: number | null = null;
        // By car, it hangs on when one leaves
        let takesFrom: Takes | null = null;
        let known = true;
        const there = () => (known ? at(seconds) : null);

        /** Time with nothing planned in it, before going somewhere for a time. */
        const freeUntil = (until: number, next: string) => {
            const from = seconds;
            seconds = (until - minutesOfDay(start)) * 60;
            rows.push({
                kind: 'free',
                time: clock(start, from),
                until: clock(start, seconds),
                minutes: Math.round((seconds - from) / 60),
                next,
            });

            // One hasn't left the hotel yet
            const before = rows.at(-2);

            if (before?.kind === 'point' && previous?.kind === 'wake') {
                before.label = `Start at ${before.place.name}`;
            }
        };

        const travelTo = (kind: string, place: Candidate, due?: Due) => {
            if (!previous && due) {
                // Nowhere to come from: free until it is
                const { free } = setOff(at(seconds), 0, due);

                if (free) {
                    freeUntil(due.from, place.name);
                }
            }

            if (previous) {
                const transfer = previous.kind === 'land' || kind === 'fly';
                const leg =
                    previous.kind === 'land'
                        ? inbound
                        : kind === 'fly'
                          ? outbound
                          : legs[legIndex++];
                const key = legKey(previous.place, place);
                const manual = target.legs?.[key];
                takesFrom = manual
                    ? Number(manual.minutes) || 0
                    : !leg
                      ? null
                      : transfer || target.mode === 'auto'
                        ? (leaves) =>
                              byCar(
                                  { minutes: leg.seconds / 60, km: leg.km },
                                  leaves,
                                  weekday,
                              )
                        : leg.seconds / 60;
                takes =
                    takesFrom === null ? null : takesAt(takesFrom, at(seconds));
                known &&= takes !== null;

                // Booked for hours on: gone to in time for it, free till then
                const since = at(seconds);
                let onTime = false;

                if (known && takesFrom !== null) {
                    const off = setOff(since, takesFrom, due);

                    if (off.free) {
                        freeUntil(off.leaves, place.name);
                        takes = off.takes;
                        onTime = true;
                    }
                }

                rows.push({
                    kind: 'leg',
                    from: previous.place,
                    to: place,
                    leg,
                    transfer,
                    key,
                    manual,
                    since,
                    leaves: at(seconds),
                    takes,
                });

                // A leg typed in takes its own time, and isn't the day's walking
                if (manual) {
                    fares += Number(manual.cost) || 0;
                } else if (transfer) {
                    transfers += (takes ?? 0) * 60;
                } else {
                    travel += (takes ?? 0) * 60;
                }

                // Set off for a time, one is there then, to the second
                seconds =
                    onTime && due
                        ? (due.from - minutesOfDay(start)) * 60
                        : seconds + (takes ?? 0) * 60;
            }

            previous = { kind, place };
        };

        for (const entry of entries) {
            if (entry.kind === 'land') {
                rows.push({
                    kind: 'point',
                    icon: 'plane',
                    place: entry.place,
                    label: `Land at ${entry.place.name}`,
                    time: timeIn(entry.arrival.at),
                    note: `${entry.arrival.clearMinutes} min for immigration & bags -- out at ${start}`,
                    problem: null,
                });
                previous = { kind: 'land', place: entry.place };
            } else if (entry.kind === 'wake') {
                const out = entry.stay.checkOut.slice(0, 10) === date;
                const by = timeIn(entry.stay.checkOut);
                rows.push({
                    kind: 'point',
                    icon: 'hotel',
                    place: entry.place,
                    label: `Leave ${entry.place.name}`,
                    time: start,
                    note: out ? `check out by ${by}` : '',
                    problem:
                        out && minutesOfDay(start) > minutesOfDay(by)
                            ? `Check-out at ${entry.place.name} is ${by} -- the day starts at ${start}`
                            : null,
                });
                previous = { kind: 'wake', place: entry.place };
            } else if (entry.kind === 'drop' || entry.kind === 'night') {
                travelTo(entry.kind, entry.place);
                rows.push(
                    hotelRow(
                        entry.kind,
                        entry.stay,
                        date,
                        start,
                        seconds,
                        known ? takesFrom : null,
                    ),
                );

                // After the flight, a rest -- once checked in
                if (
                    entry.kind === 'drop' &&
                    landing &&
                    landing.restMinutes > 0
                ) {
                    const from = clock(start, seconds);
                    seconds += landing.restMinutes * 60;
                    rows.push({
                        kind: 'arrival-rest',
                        time: from,
                        until: clock(start, seconds),
                    });
                }
            } else if (entry.kind === 'fly') {
                const leaves = timeIn(entry.departure.at);
                const by = timeOf(
                    minutesOfDay(leaves) - entry.departure.earlyMinutes,
                );
                const due: Due = { kind: 'airport', from: minutesOfDay(by) };
                travelTo('fly', entry.place, due);
                flying = true;
                rows.push({
                    kind: 'point',
                    icon: 'plane',
                    place: entry.place,
                    label: `At ${entry.place.name}`,
                    time: clock(start, seconds),
                    note: `flight ${leaves} -- be there by ${by}`,
                    problem:
                        at(seconds) > minutesOfDay(by)
                            ? `You'd reach ${entry.place.name} at ${clock(start, seconds)} -- be there by ${by} for the ${leaves} flight`
                            : null,
                    gap: gapOf(due, there(), takesFrom),
                });
            } else {
                const stop = entry.kind === 'pause' ? entry.stop : entry.place;

                // Set for a time: gone to for it, or it says it is late
                let due: Due | undefined;

                if (stop.at && !stop.rest) {
                    const from = minutesOfDay(stop.at);
                    const until = stop.until ? minutesOfDay(stop.until) : 0;
                    due = {
                        kind: 'booking',
                        from,
                        // Past midnight, it is the next day's
                        ...(stop.until
                            ? { until: until < from ? until + 1440 : until }
                            : {}),
                    };
                }

                if (entry.kind === 'stop') {
                    travelTo('stop', stop, due);
                }

                let arrive = seconds;
                let late: string | null = null;
                let gap: Gap | undefined;

                if (due) {
                    gap = gapOf(due, there(), takesFrom);
                    arrive = Math.max(
                        arrive,
                        (due.from - minutesOfDay(start)) * 60,
                    );

                    if (gap.state === 'late') {
                        late = `you'd get there at ${clock(start, arrive)}, after the ${stop.until ?? stop.at} it's booked ${stop.until ? 'until' : 'for'}`;
                    }
                }

                seconds = arrive + stop.minutes * 60;
                rows.push({
                    kind: 'stop',
                    stop,
                    index: entry.index,
                    number: stop.rest ? 0 : ++sights,
                    arrive: clock(start, arrive),
                    leave: clock(start, seconds),
                    open:
                        weekday && !stop.rest
                            ? stop.hours?.[weekday]
                            : undefined,
                    gap,
                    problem:
                        late ??
                        (weekday && !stop.rest
                            ? visitProblem(
                                  stop.hours,
                                  weekday,
                                  at(arrive),
                                  at(seconds),
                              )
                            : null),
                });
            }
        }

        const cost =
            fares +
            target.stops.reduce((sum, stop) => sum + costInTrip(trip, stop), 0);
        const warnings: string[] = [];

        for (const row of rows) {
            if (row.kind === 'stop' && row.problem) {
                warnings.push(`${row.stop.name} ${row.problem}.`);
            } else if (row.kind === 'point' && row.problem) {
                // "...leave the bags?" ends itself
                warnings.push(
                    /[.?!]$/.test(row.problem)
                        ? row.problem
                        : `${row.problem}.`,
                );
            }
        }

        // A day that ends on an evening flight is late on purpose
        if (at(seconds) > 22 * 60 && !flying) {
            warnings.push(
                `This day runs late -- it ends at ${clock(start, seconds)}.`,
            );
        }

        if (target.mode === 'pedestrian' && travel > 2.5 * 3600) {
            warnings.push(
                `${Math.round(travel / 360) / 10} h of walking -- the metro or a taxi for the longer legs?`,
            );
        }

        return {
            rows,
            weekday,
            lands: landing ? timeIn(landing.at) : null,
            ends: clock(start, seconds),
            travel,
            transfers,
            km: routes[dayId]?.route?.km ?? 0,
            cost,
            warnings,
        };
    };

    return { timelineOf };
}
