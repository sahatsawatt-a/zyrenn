// Curves and levels as arithmetic: a monotone line through a curve's points,
// and the tables, one a channel, that levels and curves become together. The
// curve drawn on the panel and the one put into the pixels are the same
// function, so what is drawn is what happens.

import type { CurvePoint, Levels, PhotoExpert } from './expert';
import { isStraightCurve, PLAIN_LEVELS, STRAIGHT_CURVE } from './expert';

/**
 * The curve through its points, as a function from 0 to 1 onto 0 to 1:
 * monotone cubic pieces (PCHIP, Fritsch and Carlson's slopes), which never
 * overshoot a point. Left of the first point and right of the last it runs
 * flat.
 */
export const curveThrough = (points: CurvePoint[]) => {
    const sorted = [...points].sort((a, b) => a.x - b.x);
    const count = sorted.length;
    const spans = sorted.slice(1).map((point, i) => point.x - sorted[i].x);
    const rises = sorted
        .slice(1)
        .map((point, i) => (point.y - sorted[i].y) / (spans[i] || 1e-9));

    const slopes = sorted.map((_, i) => {
        if (count === 1) {
            return 0;
        }

        if (count === 2) {
            return rises[0];
        }

        if (i === 0 || i === count - 1) {
            // One-sided, held back so the end cannot overshoot either
            const [near, far, nearRise, farRise] =
                i === 0
                    ? [spans[0], spans[1], rises[0], rises[1]]
                    : [
                          spans[count - 2],
                          spans[count - 3],
                          rises[count - 2],
                          rises[count - 3],
                      ];
            const slope =
                ((2 * near + far) * nearRise - near * farRise) / (near + far);

            if (slope * nearRise <= 0) {
                return 0;
            }

            return nearRise * farRise <= 0 &&
                Math.abs(slope) > 3 * Math.abs(nearRise)
                ? 3 * nearRise
                : slope;
        }

        const before = rises[i - 1];
        const after = rises[i];

        if (before * after <= 0) {
            return 0;
        }

        // Harmonic: a flat side holds the point's slope down
        const a = 2 * spans[i] + spans[i - 1];
        const b = spans[i] + 2 * spans[i - 1];

        return (a + b) / (a / before + b / after);
    });

    return (x: number) => {
        if (!count) {
            return x;
        }

        if (x <= sorted[0].x) {
            return sorted[0].y;
        }

        if (x >= sorted[count - 1].x) {
            return sorted[count - 1].y;
        }

        let at = 0;

        while (x > sorted[at + 1].x) {
            at++;
        }

        const span = spans[at] || 1e-9;
        const t = (x - sorted[at].x) / span;
        const t2 = t * t;
        const t3 = t2 * t;

        return Math.min(
            1,
            Math.max(
                0,
                (2 * t3 - 3 * t2 + 1) * sorted[at].y +
                    (t3 - 2 * t2 + t) * span * slopes[at] +
                    (-2 * t3 + 3 * t2) * sorted[at + 1].y +
                    (t3 - t2) * span * slopes[at + 1],
            ),
        );
    };
};

/** Levels as a function from 0 to 1 onto 0 to 1. */
export const levelsThrough = (levels: Partial<Levels> | undefined) => {
    const { inBlack, gamma, inWhite, outBlack, outWhite } = {
        ...PLAIN_LEVELS,
        ...levels,
    };
    const from = inBlack / 255;
    const span = Math.max(1 / 255, inWhite / 255 - from);
    const power = 1 / Math.max(0.01, gamma);
    const low = outBlack / 255;
    const range = outWhite / 255 - low;

    return (x: number) => {
        const through = Math.min(1, Math.max(0, (x - from) / span));

        return low + range * (power === 1 ? through : through ** power);
    };
};

/** How finely a channel's table is cut: values between are interpolated. */
export const TABLE_STEPS = 1024;

/**
 * What levels, the RGB curve and each channel's own curve do to a channel, as
 * one table a channel. Null when they do nothing, so nothing runs. The tables
 * hold floats, so a strong curve is not cut to 256 values in the middle of
 * the pass.
 */
export const channelTables = (expert: PhotoExpert) => {
    const levels = expert.levels ?? {};
    const plainLevels = (Object.keys(PLAIN_LEVELS) as (keyof Levels)[]).every(
        (key) => (levels[key] ?? PLAIN_LEVELS[key]) === PLAIN_LEVELS[key],
    );
    const curves = expert.curves ?? {};

    if (
        plainLevels &&
        isStraightCurve(curves.rgb) &&
        isStraightCurve(curves.r) &&
        isStraightCurve(curves.g) &&
        isStraightCurve(curves.b)
    ) {
        return null;
    }

    const levelled = levelsThrough(levels);
    const master = curveThrough(curves.rgb ?? STRAIGHT_CURVE);
    const tableOf = (own: CurvePoint[] | undefined) => {
        const channel = curveThrough(own ?? STRAIGHT_CURVE);
        const table = new Float32Array(TABLE_STEPS + 1);

        for (let i = 0; i <= TABLE_STEPS; i++) {
            table[i] = channel(master(levelled(i / TABLE_STEPS)));
        }

        return table;
    };

    return { r: tableOf(curves.r), g: tableOf(curves.g), b: tableOf(curves.b) };
};
