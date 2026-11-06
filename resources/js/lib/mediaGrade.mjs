/**
 * A piece's colour, as numbers: the one place it is worked out. The video
 * service (render.mjs) draws it with ffmpeg's lutrgb and eq; the media editor's
 * preview (MediaPreview.vue) with an SVG filter on the video, so what is seen is
 * what is made. Two copies of one file: docker/media/grade.mjs for the service,
 * resources/js/lib/mediaGrade.mjs for the browser (nginx serves nothing under
 * docker/). Change both at once: mediaGrade.test.ts fails if they differ.
 *
 * Each channel, on values from 0 to 1 as they are stored (not linear light):
 *
 *   out = gain * (in + lift * (1 - in)) ^ (1 / gamma)
 *
 * with exposure, temperature and tint folded into the gains, then contrast
 * about the middle, then clipped. Saturation comes after, on the three together.
 */

/**
 * @typedef {[number, number, number]} Rgb
 * @typedef {{exposure?: number, contrast?: number, saturation?: number, temperature?: number, tint?: number, lift?: Rgb, gamma?: Rgb, gain?: Rgb}} Grade
 */

/** What changes nothing. */
export const NEUTRAL = Object.freeze({
    exposure: 0,
    contrast: 1,
    saturation: 1,
    temperature: 0,
    tint: 0,
    lift: Object.freeze([0, 0, 0]),
    gamma: Object.freeze([1, 1, 1]),
    gain: Object.freeze([1, 1, 1]),
});

// How far temperature and tint at their ends (-1, 1) move a channel, in stops
const TEMPERATURE_STOPS = 0.5;
const TINT_STOPS = 0.5;

// The luma weights of BT.709, by which eq's saturation works on HD video
const LUMA = [0.2126, 0.7152, 0.0722];

const same = (a, b) => Math.abs(a - b) < 1e-6;

/**
 * Whether a grade changes nothing: a piece with one gets no filter at all.
 *
 * @param {Grade|null|undefined} grade
 * @returns {boolean}
 */
export function isNeutral(grade) {
    if (!grade) {
        return true;
    }

    return Object.entries(NEUTRAL).every(([key, neutral]) => {
        const value = grade[key] ?? neutral;

        return Array.isArray(neutral)
            ? neutral.every((one, at) => same(value[at] ?? one, one))
            : same(value, neutral);
    });
}

/**
 * The channel gains with exposure, temperature and tint folded in: warmer lifts
 * red and lowers blue, a positive tint leans to magenta (less green).
 *
 * @param {Grade} grade
 * @returns {Rgb}
 */
export function gains(grade) {
    const stops = grade.exposure ?? 0;
    const warm = (grade.temperature ?? 0) * TEMPERATURE_STOPS;
    const tint = (grade.tint ?? 0) * TINT_STOPS;
    const gain = grade.gain ?? NEUTRAL.gain;

    return [
        gain[0] * 2 ** (stops + warm + tint / 2),
        gain[1] * 2 ** (stops - tint),
        gain[2] * 2 ** (stops - warm + tint / 2),
    ];
}

/**
 * One channel's value out for a value in, both 0 to 1.
 *
 * @param {Grade} grade
 * @param {0|1|2} channel  red, green, blue
 * @param {number} value
 * @returns {number}
 */
export function curve(grade, channel, value) {
    const lift = (grade.lift ?? NEUTRAL.lift)[channel];
    const gamma = (grade.gamma ?? NEUTRAL.gamma)[channel];
    const contrast = grade.contrast ?? 1;
    const lifted = Math.max(0, value + lift * (1 - value));
    const out = gains(grade)[channel] * lifted ** (1 / gamma);

    return Math.min(1, Math.max(0, (out - 0.5) * contrast + 0.5));
}

/**
 * The grade as a table for each channel, a value (0 to 1) for each of the
 * 8-bit values coming in.
 *
 * @param {Grade} grade
 * @param {number} [size]
 * @returns {[number[], number[], number[]]}
 */
export function tables(grade, size = 256) {
    const table = (channel) =>
        Array.from({ length: size }, (_, at) =>
            curve(grade, channel, at / (size - 1)),
        );

    return [table(0), table(1), table(2)];
}

/**
 * The saturation as a colour matrix of 20 numbers (feColorMatrix's), the way
 * eq does it: each channel moved from the picture's brightness by `amount`.
 *
 * @param {number} amount
 * @returns {number[]}
 */
export function saturationMatrix(amount) {
    const row = (channel) => [
        ...LUMA.map(
            (weight, at) =>
                weight * (1 - amount) + (at === channel ? amount : 0),
        ),
        0,
        0,
    ];

    return [...row(0), ...row(1), ...row(2), 0, 0, 0, 1, 0];
}

/**
 * ffmpeg's lutrgb filter drawing the grade: curve() in ffmpeg's own expressions,
 * which it works out once for each of the 256 values (a table of them would not
 * fit: the whole graph goes as one argument, and fifty pieces may share it).
 * grade.test.mjs holds these to tables(), value by value, and rounds as they do.
 *
 * @param {Grade} grade
 * @returns {string}
 */
export function lutFilter(grade) {
    const n = (value) => Number(value).toFixed(6);
    const contrast = grade.contrast ?? 1;
    const gain = gains(grade);
    const channel = (at) => {
        const lift = (grade.lift ?? NEUTRAL.lift)[at];
        const gamma = (grade.gamma ?? NEUTRAL.gamma)[at];
        const lifted = `max(0,val/255+${n(lift)}*(1-val/255))`;
        const out = `${n(gain[at])}*pow(${lifted},${n(1 / gamma)})`;

        return `clip((${out}-0.5)*${n(contrast)}+0.5,0,1)*255+0.5`;
    };

    return `lutrgb=r='${channel(0)}':g='${channel(1)}':b='${channel(2)}'`;
}
