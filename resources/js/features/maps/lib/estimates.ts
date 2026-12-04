import type { Weekday } from '@/lib/maps';

// What our routers leave out of a time, put in. Checked against real journeys
// in Shanghai on 3 December 2026: walks (4.6 km/h with the crossings) and
// metro rides were right as they come; a car's time was that of an ordinary
// hour, whenever one left.

/** Getting a taxi, or the car out and parked, min. */
export const GET_A_CAR = 5;

/** A way by car as the router has it. */
export type Drive = { minutes: number; km: number };

/**
 * How much longer a road takes in the rush. City streets most: main roads in
 * the middle of Shanghai go at 17 km/h then (the city's report on 2025), where
 * the router has 20 to 30. A way that is mostly motorway the router is slow on
 * already -- 62 minutes to Disneyland, where 39 are said for a clear road.
 */
const STREETS = { kmh: 30, longer: 1.4 };
const MOTORWAYS = { kmh: 50, longer: 1.1 };

const inTheRush = ({ minutes, km }: Drive) => {
    const kmh = minutes > 0 ? (km / minutes) * 60 : 0;
    const along = Math.min(
        1,
        Math.max(0, (kmh - STREETS.kmh) / (MOTORWAYS.kmh - STREETS.kmh)),
    );

    return STREETS.longer + along * (MOTORWAYS.longer - STREETS.longer);
};

/** The rush, on a working day: from and until, in minutes after midnight. */
const RUSH_HOURS = [
    [7 * 60, 9.5 * 60],
    [17 * 60, 19.5 * 60],
];

const isWeekend = (day: Weekday | null) =>
    day === 'saturday' || day === 'sunday';

/** The part of a drive that falls in the rush goes slower, and only that. */
function onTheRoad(routed: Drive, leaves: number, day: Weekday | null) {
    if (isWeekend(day)) {
        return routed.minutes;
    }

    const longer = inTheRush(routed);
    let left = routed.minutes;
    let now = leaves;

    for (const [from, until] of RUSH_HOURS) {
        // Up to the rush, as the router has it
        const before = Math.max(0, Math.min(left, from - now));
        left -= before;
        now += before;

        if (left > 0 && now < until) {
            const through = Math.min(left * longer, until - now);
            left -= through / longer;
            now += through;
        }
    }

    return now - leaves + left;
}

/**
 * How long a way by car takes, door to door: the router's minutes, longer in
 * the rush it is driven in, and the car to get first. `leaves` is in minutes
 * after the day's midnight.
 */
export const byCar = (routed: Drive, leaves: number, day: Weekday | null) =>
    GET_A_CAR + onTheRoad(routed, leaves + GET_A_CAR, day);

/** The latest to leave and be there by `due`, by a way whose time hangs on when one leaves. */
export function latestFor(due: number, takes: (leaves: number) => number) {
    let leaves = Math.floor(due);

    while (leaves >= 0 && leaves + takes(leaves) > due + 0.5) {
        leaves--;
    }

    return leaves;
}

/** Before most cities' first trains, and after their last, in minutes after midnight. */
const FIRST_TRAIN = 6 * 60;
const LAST_TRAIN = 23 * 60;

/** What to look up before counting on the metro at that hour; null in the day. */
export const trainHours = (leaves: number, takes: number): string | null =>
    leaves % 1440 < FIRST_TRAIN
        ? 'Check the first train'
        : (leaves % 1440) + takes > LAST_TRAIN
          ? 'Check the last train'
          : null;
