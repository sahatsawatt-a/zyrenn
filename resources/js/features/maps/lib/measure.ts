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

/** The way round a shape: the line, and back from its last point to its first. */
export const perimeterOf = (points: LngLat[]) =>
    points.length < 3
        ? 0
        : lengthOf(points) + distance(points[points.length - 1], points[0]);

/**
 * The area inside the shape the points go round, closed back to the first,
 * over the earth's curve, in square metres -- the spherical excess, as
 * mapping tools reckon it. Under three points there is no area.
 */
export function areaOf(points: LngLat[]): number {
    if (points.length < 3) {
        return 0;
    }

    let sum = 0;

    for (let at = 0; at < points.length; at += 1) {
        const [lng1, lat1] = points[at];
        const [lng2, lat2] = points[(at + 1) % points.length];

        sum +=
            radians(lng2 - lng1) *
            (2 + Math.sin(radians(lat1)) + Math.sin(radians(lat2)));
    }

    return Math.abs((sum * EARTH * EARTH) / 2);
}

import type { DistanceUnit } from './format';

const MILE = 1609.344;
const FOOT = 0.3048;

/** A number to as many places as its size wants: 3.42, 42.5, 1,234. */
const sized = (amount: number) => {
    const places = amount < 10 ? 2 : amount < 100 ? 1 : 0;

    return amount.toLocaleString('en-US', {
        minimumFractionDigits: places,
        maximumFractionDigits: places,
    });
};

const ACRE = 4046.8564224;

/**
 * An area as it is read: 850 m², 2.35 ha, 3.42 km² -- or, in imperial,
 * square feet below an acre, then acres, then square miles from 640 acres.
 */
export function saidArea(
    squareMetres: number,
    unit: DistanceUnit = 'km',
): string {
    if (unit === 'mi') {
        if (squareMetres < ACRE) {
            return `${Math.round(squareMetres / FOOT ** 2).toLocaleString('en-US')} ft²`;
        }

        return squareMetres < MILE ** 2
            ? `${sized(squareMetres / ACRE)} acres`
            : `${sized(squareMetres / MILE ** 2)} mi²`;
    }

    if (squareMetres < 10_000) {
        return `${Math.round(squareMetres).toLocaleString('en-US')} m²`;
    }

    return squareMetres < 1_000_000
        ? `${sized(squareMetres / 10_000)} ha`
        : `${sized(squareMetres / 1_000_000)} km²`;
}

/**
 * A length as it is read: 850 m, 3.42 km, 1,234 km -- or, in imperial,
 * 500 ft below a tenth of a mile, then 2.13 mi, 26.2 mi.
 */
export function said(metres: number, unit: DistanceUnit = 'km'): string {
    if (unit === 'mi') {
        return metres < MILE / 10
            ? `${Math.round(metres / FOOT).toLocaleString('en-US')} ft`
            : `${sized(metres / MILE)} mi`;
    }

    return metres < 1000
        ? `${Math.round(metres)} m`
        : `${sized(metres / 1000)} km`;
}
