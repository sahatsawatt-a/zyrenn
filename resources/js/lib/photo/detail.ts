// Sharpening and noise reduction: what looks at a pixel's neighbours, and so
// costs far more than what looks at a pixel alone. Radii are in pixels of the
// saved picture; `scale` says how many pixels these are to one of those, so a
// preview at a quarter the size blurs a quarter as far and looks alike.
//
// Shortcuts, plainly:
// - Both work on luma, the weighted sum of the stored sRGB values, not on
//   luminance in linear light. That is what a sharpener usually does, and it
//   sharpens dark and light detail about evenly to the eye.
// - The edge-preserving filter (a bilateral) runs one way and then the other
//   rather than over a whole square. It is nearly the same at this small size
//   and far quicker, but can leave faint streaks at its very strongest.

import type { NoiseReduction, Sharpen } from './expert';
import { PLAIN_SHARPEN } from './expert';

type Pixels = { data: Uint8ClampedArray; width: number; height: number };

/**
 * The see-through pixels along a line take the luma of the nearest one on it
 * that isn't: `clear` marks them 1, and 2 once they have a luma.
 */
const bleedLine = (
    plane: Float32Array,
    clear: Uint8Array,
    start: number,
    step: number,
    length: number,
) => {
    for (const [first, by] of [
        [0, 1],
        [length - 1, -1],
    ]) {
        let seen = -1;

        for (let k = first; k >= 0 && k < length; k += by) {
            const at = start + k * step;

            if (clear[at] !== 1) {
                seen = plane[at];
            } else if (seen >= 0) {
                plane[at] = seen;
                clear[at] = 2;
            }
        }
    }
};

/**
 * Each pixel's luma, 0 to 255. A fully see-through pixel's colour means
 * nothing (a browser gives it as black), so it takes its nearest neighbour's
 * luma: otherwise the edge of a cut-out would grow a dark halo.
 */
const lumaOf = ({ data, width, height }: Pixels) => {
    const plane = new Float32Array(width * height);
    let clear: Uint8Array | null = null;

    for (let p = 0, i = 0; p < plane.length; p++, i += 4) {
        plane[p] =
            0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];

        if (!data[i + 3]) {
            clear ??= new Uint8Array(plane.length);
            clear[p] = 1;
        }
    }

    if (clear) {
        for (let y = 0; y < height; y++) {
            bleedLine(plane, clear, y * width, 1, width);
        }

        for (let x = 0; x < width; x++) {
            bleedLine(plane, clear, x, width, height);
        }
    }

    return plane;
};

/** The normal curve's area below a point, near enough (Abramowitz and Stegun 26.2.17). */
const belowNormal = (z: number) => {
    const t = 1 / (1 + 0.2316419 * Math.abs(z));
    const tail =
        0.3989423 *
        Math.exp((-z * z) / 2) *
        t *
        (0.3193815 +
            t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));

    return z > 0 ? 1 - tail : tail;
};

/**
 * A Gaussian's weights, each the area under it across a whole pixel rather
 * than its height at the middle: at a preview's narrow widths the height
 * alone would all but stop blurring. Half of it, from the middle out.
 */
const gaussianWeights = (sigma: number) => {
    const reach = Math.max(1, Math.ceil(sigma * 3));
    const weights = Array.from(
        { length: reach + 1 },
        (_, k) =>
            belowNormal((k + 0.5) / sigma) - belowNormal((k - 0.5) / sigma),
    );
    const total = weights.reduce(
        (sum, weight, k) => sum + (k ? 2 * weight : weight),
        0,
    );

    return weights.map((weight) => weight / total);
};

/** A plane blurred across and down; beyond its edges it repeats its edge. */
const blurred = (
    plane: Float32Array,
    width: number,
    height: number,
    sigma: number,
) => {
    const weights = gaussianWeights(sigma);
    const reach = weights.length - 1;
    const across = new Float32Array(plane.length);

    for (let y = 0; y < height; y++) {
        const row = y * width;

        for (let x = 0; x < width; x++) {
            let sum = plane[row + x] * weights[0];

            for (let k = 1; k <= reach; k++) {
                sum +=
                    weights[k] *
                    (plane[row + (x - k < 0 ? 0 : x - k)] +
                        plane[row + (x + k >= width ? width - 1 : x + k)]);
            }

            across[row + x] = sum;
        }
    }

    // Down a row at a time, so memory is read in the order it lies
    const down = new Float32Array(plane.length);

    for (let k = -reach; k <= reach; k++) {
        const weight = weights[Math.abs(k)];

        for (let y = 0; y < height; y++) {
            const row = y * width;
            const from = Math.min(height - 1, Math.max(0, y + k)) * width;

            for (let x = 0; x < width; x++) {
                down[row + x] += weight * across[from + x];
            }
        }
    }

    return down;
};

/**
 * An unsharp mask on luma alone: the difference between each pixel's luma and
 * its blurred luma, added alike to red, green and blue, so edges get crisper
 * without taking on a coloured fringe. Contrast at or below the threshold is
 * left alone, and what is just above it eases in.
 */
export const sharpenPixels = <P extends Pixels>(
    pixels: P,
    settings: Partial<Sharpen> | undefined,
    scale = 1,
) => {
    const { amount, radius, threshold } = { ...PLAIN_SHARPEN, ...settings };

    if (!amount) {
        return pixels;
    }

    const { data, width, height } = pixels;
    const luma = lumaOf(pixels);
    const soft = blurred(luma, width, height, Math.max(0.15, radius * scale));
    const strength = amount / 100;
    const ease = Math.max(2, threshold);

    for (let p = 0, i = 0; p < luma.length; p++, i += 4) {
        const difference = luma[p] - soft[p];
        const size = Math.abs(difference);

        if (size <= threshold) {
            continue;
        }

        const add =
            strength *
            difference *
            (threshold ? Math.min(1, (size - threshold) / ease) : 1);

        if (add) {
            data[i] += add;
            data[i + 1] += add;
            data[i + 2] += add;
        }
    }

    return pixels;
};

/**
 * How much a difference counts, by its size in whole levels. Long enough that
 * no difference between two values here can run off its end.
 */
const rangeWeights = (sigma: number) =>
    Float32Array.from({ length: 1024 }, (_, difference) =>
        Math.exp(-(difference * difference) / (2 * sigma * sigma)),
    );

/**
 * One run of the bilateral across a plane or down it: each value made the
 * average of its neighbours that way, those like it counting most, so an edge
 * stays where it is. `guide` is a second thing that should be alike (the luma,
 * for colour, so colour doesn't cross an edge in the light); `open` leaves out
 * see-through pixels, whose colour means nothing. A row at a time whichever
 * way it runs, so memory is read in the order it lies. With a wide reach it
 * reads every other neighbour: colour is smooth, and it halves the time.
 */
const bilateralRun = (
    plane: Float32Array,
    width: number,
    height: number,
    down: boolean,
    reach: number,
    near: Float32Array,
    like: Float32Array,
    guide: { plane: Float32Array; like: Float32Array } | null,
    open: Uint8Array | null,
) => {
    const out = new Float32Array(plane.length);
    const sums = new Float32Array(width);
    const weighs = new Float32Array(width);
    const step = reach >= 4 ? 2 : 1;
    const guiding = guide?.plane;
    const guideLike = guide?.like;

    for (let y = 0; y < height; y++) {
        const row = y * width;

        sums.fill(0);
        weighs.fill(0);

        for (let tap = -reach; tap <= reach; tap += step) {
            const dx = down ? 0 : tap;
            const dy = down ? tap : 0;

            if (y + dy < 0 || y + dy >= height) {
                continue;
            }

            const shift = dy * width + dx;
            const close = near[Math.abs(tap)];
            const first = Math.max(0, -dx);
            const last = Math.min(width, width - dx);

            for (let x = first; x < last; x++) {
                const at = row + x;
                const other = at + shift;

                if (open && !open[other]) {
                    continue;
                }

                const value = plane[other];
                let weight = close * like[Math.abs(value - plane[at]) | 0];

                if (guiding && guideLike) {
                    weight *=
                        guideLike[Math.abs(guiding[other] - guiding[at]) | 0];
                }

                sums[x] += weight * value;
                weighs[x] += weight;
            }
        }

        for (let x = 0; x < width; x++) {
            out[row + x] = weighs[x] > 0 ? sums[x] / weighs[x] : plane[row + x];
        }
    }

    return out;
};

/** Grain in the light and dark smoothed, up to about 25 levels of it. */
const LUMA_MOST = 25;
/** Colour speckle smoothed, up to about 30 levels of it. */
const COLOUR_MOST = 30;
/** Across an edge in the light, colour is left where it is. */
const COLOUR_EDGE = 30;

/**
 * Luminance and colour noise smoothed by a small edge-preserving filter, in
 * pixels of the saved picture (2 for the grain, 4 for colour, whose speckle
 * is wider). The range of what counts as "alike" grows with the amount, so 0
 * changes nothing and more takes in bigger differences while a strong edge
 * still holds.
 */
export const reduceNoise = <P extends Pixels>(
    pixels: P,
    settings: Partial<NoiseReduction> | undefined,
    scale = 1,
) => {
    const luminance = settings?.luminance ?? 0;
    const colour = settings?.colour ?? 0;

    if (!luminance && !colour) {
        return pixels;
    }

    const { data, width, height } = pixels;
    const count = width * height;
    let luma = new Float32Array(count);
    let blueness = new Float32Array(count);
    let redness = new Float32Array(count);
    let open: Uint8Array | null = null;

    for (let p = 0, i = 0; p < count; p++, i += 4) {
        const y =
            0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
        luma[p] = y;
        blueness[p] = (data[i + 2] - y) / 1.8556;
        redness[p] = (data[i] - y) / 1.5748;

        if (!data[i + 3]) {
            open ??= new Uint8Array(count).fill(1);
            open[p] = 0;
        }
    }

    const nearWeights = (reach: number) => {
        const sigma = reach / 1.5 + 0.3;

        return Float32Array.from({ length: reach + 1 }, (_, k) =>
            Math.exp(-(k * k) / (2 * sigma * sigma)),
        );
    };
    const both = (
        plane: Float32Array,
        reach: number,
        near: Float32Array,
        like: Float32Array,
        guide: { plane: Float32Array; like: Float32Array } | null,
    ) =>
        bilateralRun(
            bilateralRun(
                plane,
                width,
                height,
                false,
                reach,
                near,
                like,
                guide,
                open,
            ),
            width,
            height,
            true,
            reach,
            near,
            like,
            guide,
            open,
        );

    if (luminance) {
        const reach = Math.max(1, Math.round(2 * scale));

        luma = both(
            luma,
            reach,
            nearWeights(reach),
            rangeWeights((luminance / 100) * LUMA_MOST),
            null,
        ) as typeof luma;
    }

    if (colour) {
        const reach = Math.max(1, Math.round(4 * scale));
        const near = nearWeights(reach);
        const like = rangeWeights((colour / 100) * COLOUR_MOST);
        const guide = { plane: luma, like: rangeWeights(COLOUR_EDGE) };

        blueness = both(blueness, reach, near, like, guide) as typeof blueness;
        redness = both(redness, reach, near, like, guide) as typeof redness;
    }

    for (let p = 0, i = 0; p < count; p++, i += 4) {
        data[i] = luma[p] + 1.5748 * redness[p];
        data[i + 1] = luma[p] - 0.18732 * blueness[p] - 0.46812 * redness[p];
        data[i + 2] = luma[p] + 1.8556 * blueness[p];
    }

    return pixels;
};
