// How many of a picture's pixels are at each level, channel by channel. Read
// from the pixels after the light and colour, before the marks, and only over
// what the crop and its shape keep, so it is of the picture that is saved.

import type { Rect, Shape } from './edit';
import { inShape } from './pixels';

export interface Histogram {
    r: Uint32Array;
    g: Uint32Array;
    b: Uint32Array;
    /** The pixels counted. */
    total: number;
}

/** Past this many pixels every so many are read: the shape of it holds. */
const ENOUGH = 250_000;

export const histogramOf = (
    pixels: { data: Uint8ClampedArray; width: number; height: number },
    frame: Rect = { x: 0, y: 0, width: pixels.width, height: pixels.height },
    shape: Shape = 'rect',
    rounding = 0,
): Histogram => {
    const { data, width, height } = pixels;
    const r = new Uint32Array(256);
    const g = new Uint32Array(256);
    const b = new Uint32Array(256);
    const left = Math.max(0, Math.floor(frame.x));
    const top = Math.max(0, Math.floor(frame.y));
    const right = Math.min(width, Math.ceil(frame.x + frame.width));
    const bottom = Math.min(height, Math.ceil(frame.y + frame.height));
    const step = Math.max(
        1,
        Math.floor(Math.sqrt(((right - left) * (bottom - top)) / ENOUGH)),
    );
    let total = 0;

    for (let y = top; y < bottom; y += step) {
        for (let x = left; x < right; x += step) {
            const i = (y * width + x) * 4;

            if (
                !data[i + 3] ||
                (shape !== 'rect' && !inShape(shape, frame, x, y, rounding))
            ) {
                continue;
            }

            r[data[i]]++;
            g[data[i + 1]]++;
            b[data[i + 2]]++;
            total++;
        }
    }

    return { r, g, b, total };
};
