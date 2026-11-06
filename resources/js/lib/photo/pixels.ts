// What is put into a photo's pixels: the areas hidden -- blurred,
// pixelated or blacked out, in their shapes -- and the light and colour.

import { reduceNoise, sharpenPixels } from './detail';
import type { Hidden, Light, PhotoEdit, Rect, Shape } from './edit';
import { gradePixels } from './grade';

/** A rounded hidden area's corners, as a share of its shorter side. */
export const HIDDEN_ROUNDING = 0.25;

/**
 * Whether the middle of a pixel is inside a shape drawn in a box -- an oval
 * for a circle, corners cut round for rounded.
 */
export const inShape = (
    shape: Shape,
    box: Rect,
    x: number,
    y: number,
    rounding = HIDDEN_ROUNDING,
) => {
    const across = x + 0.5 - (box.x + box.width / 2);
    const down = y + 0.5 - (box.y + box.height / 2);

    if (shape === 'circle') {
        return (
            (across / (box.width / 2)) ** 2 + (down / (box.height / 2)) ** 2 <=
            1
        );
    }

    if (shape === 'rounded') {
        const radius = Math.min(box.width, box.height) * rounding;
        const pastX = Math.abs(across) - (box.width / 2 - radius);
        const pastY = Math.abs(down) - (box.height / 2 - radius);

        return (
            pastX <= 0 || pastY <= 0 || pastX ** 2 + pastY ** 2 <= radius ** 2
        );
    }

    return true;
};

/** The darkness a black box is filled with. */
const INK = 24;

/**
 * The hidden areas put into the pixels. How coarse the pixels and how wide
 * the blur go by the picture's own size (a 40th of its shorter side), not
 * the area's, so the preview and the saved picture look alike -- and only
 * what is inside an area is used, so nothing of it leaks back from around it.
 */
export const hidePixels = <
    P extends { data: Uint8ClampedArray; width: number; height: number },
>(
    pixels: P,
    hidden: Hidden[],
    frame: Rect = { x: 0, y: 0, width: pixels.width, height: pixels.height },
) => {
    const { data, width, height } = pixels;
    const block = Math.max(
        3,
        Math.round(Math.min(frame.width, frame.height) / 40),
    );

    for (const area of hidden) {
        const left = Math.max(0, Math.floor(frame.x + area.x * frame.width));
        const top = Math.max(0, Math.floor(frame.y + area.y * frame.height));
        const right = Math.min(
            width,
            Math.ceil(frame.x + (area.x + area.width) * frame.width),
        );
        const bottom = Math.min(
            height,
            Math.ceil(frame.y + (area.y + area.height) * frame.height),
        );

        if (right <= left || bottom <= top) {
            continue;
        }

        // A shape keeps what is outside it: kept now, put back after
        const box = {
            x: frame.x + area.x * frame.width,
            y: frame.y + area.y * frame.height,
            width: area.width * frame.width,
            height: area.height * frame.height,
        };
        const kept =
            area.shape === 'rect'
                ? null
                : Array.from({ length: bottom - top }, (_, row) =>
                      data.slice(
                          ((top + row) * width + left) * 4,
                          ((top + row) * width + right) * 4,
                      ),
                  );

        if (area.style === 'fill') {
            for (let y = top; y < bottom; y++) {
                for (let x = left; x < right; x++) {
                    const i = (y * width + x) * 4;
                    data[i] = data[i + 1] = data[i + 2] = INK;
                    data[i + 3] = 255;
                }
            }
        } else if (area.style === 'pixelate') {
            pixelate(data, width, left, top, right, bottom, block);
        } else {
            blur(data, width, left, top, right, bottom, block);
        }

        if (kept) {
            for (let y = top; y < bottom; y++) {
                for (let x = left; x < right; x++) {
                    if (!inShape(area.shape, box, x, y)) {
                        const from = (x - left) * 4;
                        data.set(
                            kept[y - top].subarray(from, from + 4),
                            (y * width + x) * 4,
                        );
                    }
                }
            }
        }
    }

    return pixels;
};

/** Each square of the area, from its top-left corner, made its average. */
const pixelate = (
    data: Uint8ClampedArray,
    width: number,
    left: number,
    top: number,
    right: number,
    bottom: number,
    block: number,
) => {
    for (let y0 = top; y0 < bottom; y0 += block) {
        for (let x0 = left; x0 < right; x0 += block) {
            const y1 = Math.min(bottom, y0 + block);
            const x1 = Math.min(right, x0 + block);
            const sum = [0, 0, 0, 0];

            for (let y = y0; y < y1; y++) {
                for (let x = x0; x < x1; x++) {
                    const i = (y * width + x) * 4;
                    sum[0] += data[i];
                    sum[1] += data[i + 1];
                    sum[2] += data[i + 2];
                    sum[3] += data[i + 3];
                }
            }

            const count = (y1 - y0) * (x1 - x0);

            for (let y = y0; y < y1; y++) {
                for (let x = x0; x < x1; x++) {
                    const i = (y * width + x) * 4;
                    data[i] = sum[0] / count;
                    data[i + 1] = sum[1] / count;
                    data[i + 2] = sum[2] / count;
                    data[i + 3] = sum[3] / count;
                }
            }
        }
    }
};

/**
 * A box blur, three times over each way -- near enough a Gaussian -- kept to
 * the area: at its edges it reaches only as far as the area does.
 */
const blur = (
    data: Uint8ClampedArray,
    width: number,
    left: number,
    top: number,
    right: number,
    bottom: number,
    radius: number,
) => {
    const across = right - left;
    const down = bottom - top;
    const area = new Float32Array(across * down * 4);

    for (let y = 0; y < down; y++) {
        for (let x = 0; x < across; x++) {
            const from = ((top + y) * width + left + x) * 4;
            area.set(data.subarray(from, from + 4), (y * across + x) * 4);
        }
    }

    // One run along a line of `length` pixels, `step` apart in `area`
    const line = new Float32Array(Math.max(across, down) * 4);
    const pass = (start: number, step: number, length: number) => {
        for (let k = 0; k < length; k++) {
            line.set(
                area.subarray(start + k * step, start + k * step + 4),
                k * 4,
            );
        }

        for (let channel = 0; channel < 4; channel++) {
            let sum = 0;
            let count = 0;

            for (let k = 0; k < Math.min(radius, length); k++) {
                sum += line[k * 4 + channel];
                count++;
            }

            for (let k = 0; k < length; k++) {
                const enter = k + radius;
                const leave = k - radius - 1;

                if (enter < length) {
                    sum += line[enter * 4 + channel];
                    count++;
                }

                if (leave >= 0) {
                    sum -= line[leave * 4 + channel];
                    count--;
                }

                area[start + k * step + channel] = sum / count;
            }
        }
    };

    for (let round = 0; round < 3; round++) {
        for (let y = 0; y < down; y++) {
            pass(y * across * 4, 4, across);
        }

        for (let x = 0; x < across; x++) {
            pass(x * 4, across * 4, down);
        }
    }

    for (let y = 0; y < down; y++) {
        for (let x = 0; x < across; x++) {
            const to = ((top + y) * width + left + x) * 4;
            const from = (y * across + x) * 4;
            data.set(area.subarray(from, from + 4), to);
        }
    }
};

/**
 * Everything that is light and colour, put into the pixels, the same way for
 * the preview and the saved picture. Any expert settings come round the simple
 * sliders: noise first, while it is still as the camera made it; then tone,
 * curves and colour by hue; then the sliders; and sharpening last, so it works
 * on the finished picture.
 *
 * `frame` is the part of the pixels that is the picture as cropped (all of
 * them, unless said). `scale` is how many of these pixels make one of the saved
 * picture's, for what reaches across pixels. `quick` leaves out noise and
 * sharpening, the slow parts, while a slider is moving; they come back once it
 * rests.
 */
export const adjustPixels = <
    P extends { data: Uint8ClampedArray; width: number; height: number },
>(
    pixels: P,
    light: Light & Pick<PhotoEdit, 'expert'>,
    frame: Rect = { x: 0, y: 0, width: pixels.width, height: pixels.height },
    { scale = 1, quick = false }: { scale?: number; quick?: boolean } = {},
) => {
    const { expert } = light;

    if (expert && !quick) {
        reduceNoise(pixels, expert.noise, scale);
    }

    if (expert) {
        gradePixels(pixels, expert);
    }

    putLight(pixels, light, frame);

    if (expert && !quick) {
        sharpenPixels(pixels, expert.sharpen, scale);
    }

    return pixels;
};

/**
 * The simple sliders: brightness, then contrast, then saturation (as CSS
 * filters work them), then warmth, then the vignette -- darkening towards the
 * corners of `frame`.
 */
const putLight = <
    P extends { data: Uint8ClampedArray; width: number; height: number },
>(
    pixels: P,
    light: Light,
    frame: Rect,
) => {
    const { data, width } = pixels;
    const b = light.brightness / 100;
    const c = light.contrast / 100;
    const s = light.saturation / 100;
    const warm = light.warmth * 0.35;
    const vignette = light.vignette / 100;

    if (b === 1 && c === 1 && s === 1 && !warm && !vignette) {
        return pixels;
    }

    // One table for brightness and contrast, which treat each channel alike
    const tone = new Uint8ClampedArray(256);

    for (let value = 0; value < 256; value++) {
        const bright = Math.min(255, value * b);
        tone[value] = (bright - 127.5) * c + 127.5;
    }

    const middleX = frame.x + frame.width / 2;
    const middleY = frame.y + frame.height / 2;

    for (let i = 0; i < data.length; i += 4) {
        let r = tone[data[i]];
        let g = tone[data[i + 1]];
        let bl = tone[data[i + 2]];

        if (s !== 1) {
            [r, g, bl] = [
                (0.213 + 0.787 * s) * r +
                    (0.715 - 0.715 * s) * g +
                    (0.072 - 0.072 * s) * bl,
                (0.213 - 0.213 * s) * r +
                    (0.715 + 0.285 * s) * g +
                    (0.072 - 0.072 * s) * bl,
                (0.213 - 0.213 * s) * r +
                    (0.715 - 0.715 * s) * g +
                    (0.072 + 0.928 * s) * bl,
            ];
        }

        r += warm;
        bl -= warm;

        if (vignette) {
            // 0 in the middle, 1 in the corners, darkening from halfway out
            const pixel = i / 4;
            const across =
                ((pixel % width) + 0.5 - middleX) / (frame.width / 2);
            const down =
                (Math.floor(pixel / width) + 0.5 - middleY) /
                (frame.height / 2);
            const out = Math.min(1, Math.hypot(across, down) / Math.SQRT2);
            const fall = Math.max(0, (out - 0.35) / 0.65);
            const keep = 1 - vignette * 0.8 * fall * fall * (3 - 2 * fall);
            r *= keep;
            g *= keep;
            bl *= keep;
        }

        data[i] = r;
        data[i + 1] = g;
        data[i + 2] = bl;
    }

    return pixels;
};
