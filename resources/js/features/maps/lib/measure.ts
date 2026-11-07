/**
 * Distances over the earth's surface between points clicked on a map, as a
 * measuring line reads them: each leg, and the whole, in metres and words.
 */
export type LngLat = [lng: number, lat: number];

/** The earth's mean radius, in metres. */
const EARTH = 6_371_008.8;

const radians = (degrees: number) => (degrees * Math.PI) / 180;

/** The great-circle distance between two points, in metres (haversine). */
export function distance(a: LngLat, b: LngLat): number {
    const dLat = radians(b[1] - a[1]);
    const dLng = radians(b[0] - a[0]);
    const h =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(radians(a[1])) *
            Math.cos(radians(b[1])) *
            Math.sin(dLng / 2) ** 2;

    return 2 * EARTH * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Each leg's length, in order, in metres. */
export function legs(points: LngLat[]): number[] {
    return points.slice(1).map((point, at) => distance(points[at], point));
}

/** The whole line's length, in metres. */
export const lengthOf = (points: LngLat[]) =>
    legs(points).reduce((sum, leg) => sum + leg, 0);

/** A length as it is read: 850 m, 3.42 km, 42.5 km, 1,234 km. */
export function said(metres: number): string {
    if (metres < 1000) {
        return `${Math.round(metres)} m`;
    }

    const km = metres / 1000;
    const places = km < 10 ? 2 : km < 100 ? 1 : 0;

    return `${km.toLocaleString('en-US', { minimumFractionDigits: places, maximumFractionDigits: places })} km`;
}
