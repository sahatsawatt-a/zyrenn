// Where the sun is over a house (#140): how high and from which way, at its
// place on Earth, on a day, at an hour on the clocks there -- NOAA's
// simplified solar position (its "General Solar Position Calculations"),
// good to a fraction of a degree, more than enough for shadows. The clocks
// are taken to keep the time of the nearest whole hour of longitude
// (Bangkok's UTC+7) unless a zone is given.

/** The sun as seen from a place: degrees clockwise from north, and above the horizon. */
export type SunPosition = { azimuth: number; elevation: number };

const RAD = Math.PI / 180;

/** The day of the year, 1 on 1 January. */
const dayOfYear = (date: Date): number => {
    const start = Date.UTC(date.getFullYear(), 0, 0);
    const today = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());

    return Math.round((today - start) / 86_400_000);
};

/**
 * The sun at `hour` (clock time there, 13.5 is half past one) on `date`'s
 * day at `lat`, `lng` (degrees, north and east positive). `zone`: the
 * clocks' hours ahead of UTC.
 */
export function sunPosition(
    lat: number,
    lng: number,
    date: Date,
    hour: number,
    zone: number = Math.round(lng / 15),
): SunPosition {
    const days = isLeap(date.getFullYear()) ? 366 : 365;
    // The year as an angle
    const g = ((2 * Math.PI) / days) * (dayOfYear(date) - 1 + (hour - 12) / 24);
    // How far sundials run ahead of clocks over the year, minutes
    const equation =
        229.18 *
        (0.000075 +
            0.001868 * Math.cos(g) -
            0.032077 * Math.sin(g) -
            0.014615 * Math.cos(2 * g) -
            0.040849 * Math.sin(2 * g));
    // How far north of the equator the sun stands, radians
    const declination =
        0.006918 -
        0.399912 * Math.cos(g) +
        0.070257 * Math.sin(g) -
        0.006758 * Math.cos(2 * g) +
        0.000907 * Math.sin(2 * g) -
        0.002697 * Math.cos(3 * g) +
        0.00148 * Math.sin(3 * g);
    // The sun's own time there, minutes past midnight
    const solar = hour * 60 + equation + 4 * lng - 60 * zone;
    // Its hour angle: 0 at noon, growing westward
    const angle = (solar / 4 - 180) * RAD;
    const phi = lat * RAD;
    const height = Math.asin(
        Math.sin(phi) * Math.sin(declination) +
            Math.cos(phi) * Math.cos(declination) * Math.cos(angle),
    );
    const azimuth =
        (Math.atan2(
            Math.sin(angle),
            Math.cos(angle) * Math.sin(phi) -
                Math.tan(declination) * Math.cos(phi),
        ) /
            RAD +
            180) %
        360;

    return { azimuth, elevation: height / RAD };
}

const isLeap = (year: number) =>
    (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

/**
 * Which way the sun is from the house in the 3D's own terms (y up; the plan's
 * up is -z), as a unit vector towards it: `north` is the plan's north,
 * degrees clockwise from straight up the plan.
 */
export function sunDirection(
    sun: SunPosition,
    north: number,
): { x: number; y: number; z: number } {
    // Clockwise from the plan's up, as seen from above
    const turn = (north + sun.azimuth) * RAD;
    const level = Math.cos(sun.elevation * RAD);

    return {
        x: Math.sin(turn) * level,
        y: Math.sin(sun.elevation * RAD),
        z: -Math.cos(turn) * level,
    };
}
