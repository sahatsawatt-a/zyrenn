// Filters on the photo and on picture and paint layers in the photo editor:
// kept as settings beside the layer (`filters`, and the photo's
// `photoFilters`), drawn again each time it is drawn -- on the stage, saved,
// in the layered file -- so one can be changed, hidden or taken off later.
// Sizes are in the photo's own pixels: a filter drawn on fewer pixels (the
// stage's preview, a picture laid over it smaller than it is) is given how
// many of its pixels make one of the photo's (`scale`).
//
// Pixels here are plain arrays, tested without a browser.

import { blurPixels, hexToRgba } from './paint';
import type { Pixels } from './selection';

export type FilterKind =
    | 'blur'
    | 'motion'
    | 'sharpen'
    | 'noise'
    | 'pixelate'
    | 'emboss'
    | 'vignette'
    | 'posterize'
    | 'duotone';

export interface Filter {
    id: string;
    kind: FilterKind;
    /** How much: each kind says in what (FILTERS). */
    amount: number;
    /** How large, in the photo's pixels (or, for a vignette, how far in, 0 to 100). */
    size: number;
    /** Which way, in degrees: a motion blur's. */
    angle: number;
    /** A duotone's two colours: what the dark and the light become. */
    dark: string;
    light: string;
    /** Kept, but not drawn. */
    hidden?: boolean;
}

interface Control {
    min: number;
    max: number;
    label: string;
    unit?: string;
}

/** Each filter as the editor lists it: what it is called and what it lets be set. */
export const FILTERS: {
    kind: FilterKind;
    label: string;
    amount?: Control;
    size?: Control;
    angle?: boolean;
    colours?: boolean;
    defaults: Partial<Filter>;
}[] = [
    {
        kind: 'blur',
        label: 'Blur',
        size: { min: 1, max: 200, label: 'Radius', unit: ' px' },
        defaults: { size: 6 },
    },
    {
        kind: 'motion',
        label: 'Motion blur',
        size: { min: 2, max: 400, label: 'Distance', unit: ' px' },
        angle: true,
        defaults: { size: 30, angle: 0 },
    },
    {
        kind: 'sharpen',
        label: 'Sharpen',
        amount: { min: 1, max: 300, label: 'Amount', unit: '%' },
        size: { min: 1, max: 20, label: 'Radius', unit: ' px' },
        defaults: { amount: 80, size: 2 },
    },
    {
        kind: 'noise',
        label: 'Noise',
        amount: { min: 1, max: 100, label: 'Amount', unit: '%' },
        defaults: { amount: 20 },
    },
    {
        kind: 'pixelate',
        label: 'Pixelate',
        size: { min: 2, max: 200, label: 'Block', unit: ' px' },
        defaults: { size: 16 },
    },
    {
        kind: 'emboss',
        label: 'Emboss',
        amount: { min: 1, max: 100, label: 'Strength', unit: '%' },
        size: { min: 1, max: 10, label: 'Depth', unit: ' px' },
        defaults: { amount: 60, size: 2 },
    },
    {
        kind: 'vignette',
        label: 'Vignette',
        amount: { min: -100, max: 100, label: 'Darker or lighter' },
        size: { min: 0, max: 100, label: 'From the middle', unit: '%' },
        defaults: { amount: -50, size: 50 },
    },
    {
        kind: 'posterize',
        label: 'Posterize',
        amount: { min: 2, max: 32, label: 'Levels' },
        defaults: { amount: 5 },
    },
    {
        kind: 'duotone',
        label: 'Duotone',
        amount: { min: 1, max: 100, label: 'Strength', unit: '%' },
        colours: true,
        defaults: { amount: 100, dark: '#1e1b4b', light: '#fbcfe8' },
    },
];

export const FILTER_KINDS = FILTERS.map((each) => each.kind);

/** Most filters on one layer. */
export const MOST_FILTERS = 10;

const newId = () => Math.random().toString(36).slice(2, 10);

/** A filter of a kind, set as it starts. */
export const newFilter = (
    kind: FilterKind,
    settings: Partial<Filter> = {},
): Filter => ({
    id: newId(),
    kind,
    amount: 50,
    size: 10,
    angle: 0,
    dark: '#000000',
    light: '#ffffff',
    ...FILTERS.find((each) => each.kind === kind)?.defaults,
    ...settings,
});

// ---- see-through counted: blurring a picture with see-through parts by
// its colours alone darkens its edges, so its colours are first weighed by
// how solid each pixel is

const premultiplied = (pixels: Pixels): Pixels => {
    const data = new Uint8ClampedArray(pixels.data);

    for (let at = 0; at < data.length; at += 4) {
        const alpha = data[at + 3] / 255;
        data[at] *= alpha;
        data[at + 1] *= alpha;
        data[at + 2] *= alpha;
    }

    return { ...pixels, data };
};

const unpremultiplied = (pixels: Pixels): Pixels => {
    const data = pixels.data;

    for (let at = 0; at < data.length; at += 4) {
        const alpha = data[at + 3];

        if (alpha > 0 && alpha < 255) {
            data[at] = (data[at] * 255) / alpha;
            data[at + 1] = (data[at + 1] * 255) / alpha;
            data[at + 2] = (data[at + 2] * 255) / alpha;
        }
    }

    return pixels;
};

const blurred = (pixels: Pixels, radius: number) =>
    unpremultiplied(blurPixels(premultiplied(pixels), radius / 2));

/** A picture moved by whole pixels; what comes in from past its edge is its edge. */
const shiftedAdd = (
    into: Float32Array,
    from: Float32Array,
    width: number,
    height: number,
    dx: number,
    dy: number,
) => {
    for (let y = 0; y < height; y++) {
        const sy = Math.min(height - 1, Math.max(0, y + dy));

        for (let x = 0; x < width; x++) {
            const sx = Math.min(width - 1, Math.max(0, x + dx));
            const to = (y * width + x) * 4;
            const at = (sy * width + sx) * 4;
            into[to] = (from[to] + from[at]) / 2;
            into[to + 1] = (from[to + 1] + from[at + 1]) / 2;
            into[to + 2] = (from[to + 2] + from[at + 2]) / 2;
            into[to + 3] = (from[to + 3] + from[at + 3]) / 2;
        }
    }
};

/**
 * A motion blur: the picture averaged with itself moved along a line, the
 * line halved again and again -- a few passes however long it is.
 */
const motion = (pixels: Pixels, distance: number, angle: number): Pixels => {
    const { width, height } = pixels;
    let from = new Float32Array(premultiplied(pixels).data);
    let to = new Float32Array(from.length);
    const radians = (angle * Math.PI) / 180;
    // Centred: first moved back half the way, so it smears both ways
    let step = distance / 2;

    while (step >= 0.75) {
        shiftedAdd(
            to,
            from,
            width,
            height,
            Math.round(Math.cos(radians) * step),
            Math.round(Math.sin(radians) * step),
        );
        [from, to] = [to, from];
        shiftedAdd(
            to,
            from,
            width,
            height,
            -Math.round(Math.cos(radians) * step),
            -Math.round(Math.sin(radians) * step),
        );
        [from, to] = [to, from];
        step /= 2;
    }

    return unpremultiplied({
        width,
        height,
        data: new Uint8ClampedArray(from),
    });
};

/** The same pseudo-random number for the same pixel, every time it is drawn. */
const grainAt = (x: number, y: number, channel: number) => {
    let h = (x * 374761393 + y * 668265263 + channel * 2147483647) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;

    return (h >>> 0) / 4294967295;
};

const lightness = (data: Uint8ClampedArray, at: number) =>
    (0.299 * data[at] + 0.587 * data[at + 1] + 0.114 * data[at + 2]) / 255;

/** One filter on a picture's pixels, `scale` of them to each of the photo's. */
export const applyFilter = (
    pixels: Pixels,
    filter: Filter,
    scale = 1,
): Pixels => {
    const { width, height } = pixels;

    switch (filter.kind) {
        case 'blur':
            return blurred(pixels, Math.max(0.5, filter.size * scale));
        case 'motion':
            return motion(pixels, filter.size * scale, filter.angle);
        case 'sharpen': {
            const soft = blurred(pixels, Math.max(1, filter.size * scale));
            const data = new Uint8ClampedArray(pixels.data);
            const amount = filter.amount / 100;

            for (let at = 0; at < data.length; at += 4) {
                for (let channel = 0; channel < 3; channel++) {
                    data[at + channel] +=
                        (pixels.data[at + channel] - soft.data[at + channel]) *
                        amount;
                }
            }

            return { width, height, data };
        }
        case 'noise': {
            const data = new Uint8ClampedArray(pixels.data);
            const amount = (filter.amount / 100) * 160;

            for (let y = 0; y < height; y++) {
                for (let x = 0; x < width; x++) {
                    const at = (y * width + x) * 4;
                    // Grain the same in each colour: grey, as film's
                    const grain = (grainAt(x, y, 0) - 0.5) * amount;
                    data[at] += grain;
                    data[at + 1] += grain;
                    data[at + 2] += grain;
                }
            }

            return { width, height, data };
        }
        case 'pixelate': {
            const block = Math.max(1, Math.round(filter.size * scale));
            const data = new Uint8ClampedArray(pixels.data.length);

            for (let by = 0; by < height; by += block) {
                for (let bx = 0; bx < width; bx += block) {
                    const sum = [0, 0, 0, 0];
                    let count = 0;
                    const ey = Math.min(height, by + block);
                    const ex = Math.min(width, bx + block);

                    for (let y = by; y < ey; y++) {
                        for (let x = bx; x < ex; x++) {
                            const at = (y * width + x) * 4;
                            const alpha = pixels.data[at + 3];
                            sum[0] += pixels.data[at] * alpha;
                            sum[1] += pixels.data[at + 1] * alpha;
                            sum[2] += pixels.data[at + 2] * alpha;
                            sum[3] += alpha;
                            count++;
                        }
                    }

                    const solid = sum[3] || 1;

                    for (let y = by; y < ey; y++) {
                        for (let x = bx; x < ex; x++) {
                            data.set(
                                [
                                    sum[0] / solid,
                                    sum[1] / solid,
                                    sum[2] / solid,
                                    sum[3] / count,
                                ],
                                (y * width + x) * 4,
                            );
                        }
                    }
                }
            }

            return { width, height, data };
        }
        case 'emboss': {
            const depth = Math.max(1, Math.round(filter.size * scale));
            const amount = filter.amount / 100;
            const data = new Uint8ClampedArray(pixels.data);

            for (let y = 0; y < height; y++) {
                for (let x = 0; x < width; x++) {
                    const at = (y * width + x) * 4;
                    const before =
                        (Math.max(0, y - depth) * width +
                            Math.max(0, x - depth)) *
                        4;
                    const after =
                        (Math.min(height - 1, y + depth) * width +
                            Math.min(width - 1, x + depth)) *
                        4;
                    // Lit from the top left: grey, lighter where it rises
                    const relief =
                        128 +
                        (lightness(pixels.data, after) -
                            lightness(pixels.data, before)) *
                            255 *
                            2;

                    for (let channel = 0; channel < 3; channel++) {
                        data[at + channel] =
                            pixels.data[at + channel] * (1 - amount) +
                            relief * amount;
                    }
                }
            }

            return { width, height, data };
        }
        case 'vignette': {
            const data = new Uint8ClampedArray(pixels.data);
            const from = Math.min(0.99, filter.size / 100);
            const amount = filter.amount / 100;

            for (let y = 0; y < height; y++) {
                for (let x = 0; x < width; x++) {
                    // 0 in the middle, 1 at a corner: an ellipse the picture's shape
                    const dx = (x + 0.5) / width - 0.5;
                    const dy = (y + 0.5) / height - 0.5;
                    const far = Math.min(1, Math.hypot(dx, dy) / Math.SQRT1_2);
                    const t = Math.max(0, (far - from) / (1 - from));
                    const k = t * t * (3 - 2 * t) * Math.abs(amount);
                    const at = (y * width + x) * 4;

                    for (let channel = 0; channel < 3; channel++) {
                        const value = pixels.data[at + channel];
                        data[at + channel] =
                            amount < 0
                                ? value * (1 - k)
                                : value + (255 - value) * k;
                    }
                }
            }

            return { width, height, data };
        }
        case 'posterize': {
            const levels = Math.max(2, Math.round(filter.amount));
            const data = new Uint8ClampedArray(pixels.data);
            const step = 255 / (levels - 1);

            for (let at = 0; at < data.length; at += 4) {
                for (let channel = 0; channel < 3; channel++) {
                    data[at + channel] =
                        Math.round(data[at + channel] / step) * step;
                }
            }

            return { width, height, data };
        }
        case 'duotone': {
            const dark = hexToRgba(filter.dark);
            const light = hexToRgba(filter.light);
            const amount = filter.amount / 100;
            const data = new Uint8ClampedArray(pixels.data);

            for (let at = 0; at < data.length; at += 4) {
                const t = lightness(pixels.data, at);

                for (let channel = 0; channel < 3; channel++) {
                    const toned =
                        dark[channel] + (light[channel] - dark[channel]) * t;
                    data[at + channel] =
                        pixels.data[at + channel] * (1 - amount) +
                        toned * amount;
                }
            }

            return { width, height, data };
        }
        default:
            return pixels;
    }
};

/** Every filter shown, in order. */
export const applyFilters = (
    pixels: Pixels,
    filters: Filter[] | undefined,
    scale = 1,
): Pixels =>
    (filters ?? []).reduce(
        (made, filter) =>
            filter.hidden ? made : applyFilter(made, filter, scale),
        pixels,
    );

/** Whether any filter would change what is drawn. */
export const hasFilters = (filters: Filter[] | undefined) =>
    !!filters?.some((filter) => !filter.hidden);

const COLOUR = /^#[0-9a-fA-F]{6}$/;

const number = (value: unknown, fallback: number, min: number, max: number) => {
    const read = Number(value);

    return Number.isFinite(read)
        ? Math.min(max, Math.max(min, read))
        : fallback;
};

/** Filters as they were kept, sent as a form, made whole again; any that isn't one left out. */
export const cleanFilters = (kept: unknown): Filter[] | undefined => {
    const list = Array.isArray(kept)
        ? kept
        : kept && typeof kept === 'object'
          ? Object.values(kept)
          : [];
    const made = list
        .filter(
            (each): each is Record<string, unknown> =>
                !!each &&
                typeof each === 'object' &&
                FILTER_KINDS.includes((each as { kind?: FilterKind }).kind!),
        )
        .slice(0, MOST_FILTERS)
        .map((each) => {
            const start = newFilter(each.kind as FilterKind);

            return {
                ...start,
                id: typeof each.id === 'string' && each.id ? each.id : start.id,
                amount: number(each.amount, start.amount, -100, 300),
                size: number(each.size, start.size, 0, 400),
                angle: number(each.angle, start.angle, -360, 360),
                dark:
                    typeof each.dark === 'string' && COLOUR.test(each.dark)
                        ? each.dark.toLowerCase()
                        : start.dark,
                light:
                    typeof each.light === 'string' && COLOUR.test(each.light)
                        ? each.light.toLowerCase()
                        : start.light,
                ...(each.hidden === true ||
                each.hidden === 'true' ||
                each.hidden === '1' ||
                each.hidden === 1
                    ? { hidden: true }
                    : {}),
            };
        });

    return made.length ? made : undefined;
};
