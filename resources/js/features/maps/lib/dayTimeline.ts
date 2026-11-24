import type { Candidate, Route, Weekday } from '@/lib/maps';
import { timeOf, visitProblem } from '@/features/maps/lib/hours';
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

        const travelTo = (kind: string, place: Candidate) => {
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
                rows.push({
                    kind: 'leg',
                    from: previous.place,
                    to: place,
                    leg,
                    transfer,
                    key,
                    manual,
                });

                // A leg typed in takes its own time, and isn't the day's walking
                if (manual) {
                    seconds += (Number(manual.minutes) || 0) * 60;
                    fares += Number(manual.cost) || 0;
                } else {
                    seconds += leg?.seconds ?? 0;

                    if (transfer) {
                        transfers += leg?.seconds ?? 0;
                    } else {
                        travel += leg?.seconds ?? 0;
                    }
                }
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
                    hotelRow(entry.kind, entry.stay, date, start, seconds),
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
                travelTo('fly', entry.place);
                flying = true;
                const leaves = timeIn(entry.departure.at);
                const by = timeOf(
                    minutesOfDay(leaves) - entry.departure.earlyMinutes,
                );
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
                });
            } else {
                const stop = entry.kind === 'pause' ? entry.stop : entry.place;

                if (entry.kind === 'stop') {
                    travelTo('stop', stop);
                }

                // Set for a time: the day waits for it, or it says it is late
                let arrive = seconds;
                let waits = 0;
                let late: string | null = null;

                if (stop.at && !stop.rest) {
                    const fixed =
                        (minutesOfDay(stop.at) - minutesOfDay(start)) * 60;

                    if (fixed >= arrive) {
                        waits = Math.round((fixed - arrive) / 60);
                        arrive = fixed;
                    } else {
                        late = `you'd get there at ${clock(start, arrive)}, after the ${stop.at} it's set for`;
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
                    fixed: stop.at && !stop.rest ? stop.at : undefined,
                    waits,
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
