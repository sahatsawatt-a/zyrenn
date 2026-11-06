// The expert tone and colour put into the pixels: white balance and exposure
// as gains in linear light, then highlights, shadows, whites and blacks, then
// levels and curves, then colour by hue. Everything between reading a pixel's
// bytes and writing them back is floating point, so only the last step rounds
// to 8 bits; the picture still arrives in 8 bits (a canvas's), and the simple
// sliders run after this and round once more.
//
// Shortcuts, plainly:
// - White balance is a gain on each of sRGB's own channels, not a chromatic
//   adaptation through cone space (Bradford), so colours far from neutral
//   move a little differently from a raw converter's.
// - Highlights, shadows, whites and blacks are one curve on each pixel's own
//   lightness, not a mask blurred from its neighbours: no halos and it costs
//   little, but dark detail flattens sooner than with a local tool.
// - Colour by hue is in HSL, not OKLCH: fast, and greys are exact, but equal
//   numbers look stronger in some hues than in others.

import { channelTables, TABLE_STEPS } from './curves';
import type { HueShift, PhotoExpert } from './expert';
import { HUE_BANDS } from './expert';

/** The sRGB transfer function: a stored value, 0 to 1, as light. */
export const srgbToLinear = (value: number) =>
    value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;

/** Its inverse: light as the value stored. */
export const linearToSrgb = (value: number) =>
    value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055;

const TO_LINEAR = Float32Array.from({ length: 256 }, (_, byte) =>
    srgbToLinear(byte / 255),
);

// linearToSrgb a pixel at a time is too slow for a preview. A table cut evenly
// over the square root of the light is close to even in what is seen, and with
// interpolation stays within a hundredth of a level of the true function.
const ENCODE_STEPS = 4096;
const ENCODE = Float32Array.from({ length: ENCODE_STEPS + 1 }, (_, i) =>
    linearToSrgb((i / ENCODE_STEPS) ** 2),
);

const encode = (light: number) => {
    if (light <= 0) {
        return 0;
    }

    if (light >= 1) {
        return 1;
    }

    const at = Math.sqrt(light) * ENCODE_STEPS;
    const step = at | 0;

    return ENCODE[step] + (ENCODE[step + 1] - ENCODE[step]) * (at - step);
};

/** The gains on red, green and blue in linear light, or null for none. */
export const lightGains = (expert: PhotoExpert) => {
    const { exposure = 0, temperature = 0, tint = 0 } = expert;

    if (!exposure && !temperature && !tint) {
        return null;
    }

    // +100 is a stop more red and a stop less blue; tint half a stop of green.
    // Divided so a neutral's luminance holds: white balance tints a grey, it
    // does not brighten it.
    const red = 2 ** (temperature / 100);
    const green = 2 ** (-tint / 200);
    const blue = 2 ** (-temperature / 100);
    const hold = 0.2126 * red + 0.7152 * green + 0.0722 * blue;
    const gain = 2 ** exposure / hold;

    return [red * gain, green * gain, blue * gain];
};

const ramp = (from: number, to: number, value: number) => {
    const t = Math.min(1, Math.max(0, (value - from) / (to - from)));

    return t * t * (3 - 2 * t);
};

/**
 * Highlights, shadows, whites and blacks, -1 to 1, as what a lightness (the
 * stored value of a luminance, past 1 when exposure pushed it there) becomes.
 * Shadows leave pure black where it is; highlights keep a share of their pull
 * right up to white, because a burnt-out sky is what they are for. Past white
 * the line only ever falls: negative highlights or whites bring back some of
 * what exposure pushed out.
 */
const toneAt = (
    lightness: number,
    highlights: number,
    shadows: number,
    whites: number,
    blacks: number,
) => {
    const within = Math.min(1, Math.max(0, lightness));
    const toned =
        within +
        highlights *
            0.2 *
            ramp(0.35, 0.85, within) *
            (1 - 0.6 * ramp(0.85, 1, within)) +
        // Less going down than up: lowered as far, the dark would all go black
        shadows *
            (shadows > 0 ? 0.2 : 0.13) *
            (1 - ramp(0.15, 0.65, within)) *
            ramp(0, 0.15, within) +
        whites * 0.25 * within ** 3 +
        blacks * 0.2 * (1 - within) ** 3;

    if (lightness <= 1) {
        return toned;
    }

    const past = Math.max(
        0.1,
        1 + 0.75 * Math.min(0, highlights) + 0.75 * Math.min(0, whites),
    );

    return toned + (lightness - 1) * past;
};

/** Up to 5 stops above white and a warm white balance on top: sqrt(40) is about 6.3. */
const TONE_REACH = 6.4;
const TONE_STEPS = 2048;

/**
 * The tone controls as a table of what luminance becomes, cut evenly over the
 * square root of the luminance, or null when they are all at 0. It never
 * falls, so no mix of sliders can turn part of the picture negative.
 */
export const toneTable = (expert: PhotoExpert) => {
    const highlights = (expert.highlights ?? 0) / 100;
    const shadows = (expert.shadows ?? 0) / 100;
    const whites = (expert.whites ?? 0) / 100;
    const blacks = (expert.blacks ?? 0) / 100;

    if (!highlights && !shadows && !whites && !blacks) {
        return null;
    }

    const table = new Float32Array(TONE_STEPS + 1);
    let highest = 0;

    for (let i = 0; i <= TONE_STEPS; i++) {
        const luminance = ((i / TONE_STEPS) * TONE_REACH) ** 2;
        highest = Math.max(
            highest,
            toneAt(
                linearToSrgb(luminance),
                highlights,
                shadows,
                whites,
                blacks,
            ),
        );
        table[i] = srgbToLinear(highest);
    }

    return table;
};

/**
 * What a hue does to itself, a degree at a time: how many degrees it turns, by
 * what share saturation changes, and how far lightness moves. Between two
 * bands' centres each hue takes a share of both, the shares easing over on a
 * cosine and always adding to one, so no edge appears in a smooth run of hues
 * and a band reaches no further than the centres either side of it. Null when
 * every band is at 0.
 */
export const hueTables = (hsl: PhotoExpert['hsl']) => {
    const bands = HUE_BANDS.map(({ id, centre }) => ({
        centre,
        shift: (hsl?.[id] ?? {}) as Partial<HueShift>,
    }));

    if (
        !bands.some(
            ({ shift }) => shift.hue || shift.saturation || shift.luminance,
        )
    ) {
        return null;
    }

    const turn = new Float32Array(361);
    const saturation = new Float32Array(361);
    const luminance = new Float32Array(361);
    let at = 0;

    for (let degree = 0; degree <= 360; degree++) {
        const hue = degree % 360;

        while (at < bands.length - 1 && hue >= bands[at + 1].centre) {
            at++;
        }

        if (hue === 0) {
            at = 0;
        }

        const from = bands[at];
        const to = bands[(at + 1) % bands.length];
        const end = to.centre === 0 ? 360 : to.centre;
        const near =
            0.5 +
            0.5 *
                Math.cos((Math.PI * (hue - from.centre)) / (end - from.centre));
        const mixed = (key: keyof HueShift) =>
            (from.shift[key] ?? 0) * near + (to.shift[key] ?? 0) * (1 - near);

        // 100 is 30 degrees of hue, all of a colour's saturation, or its
        // share of the way to white or black
        turn[degree] = (mixed('hue') / 100) * 30;
        saturation[degree] = mixed('saturation') / 100;
        luminance[degree] = mixed('luminance') / 100;
    }

    return { turn, saturation, luminance };
};

/**
 * How far a colour is from grey is its largest channel less its smallest, 0 to
 * 1. At or below the first of these (about 5 levels of 255) a band does nothing
 * to it, and it takes the band's whole change only from the second. The hue of
 * an almost-grey pixel is noise: following it would mottle a grey wall.
 */
const GREY_UP_TO = 0.02;
const COLOUR_FROM = 0.15;

/**
 * Tone, levels, curves and colour by hue, into the pixels. Alpha is left alone.
 * With nothing set it returns at once, without touching a pixel. A neutral
 * stays neutral through tone, levels and the RGB curve: tone multiplies all
 * three channels by one number, and the same table meets all three.
 */
export const gradePixels = <
    P extends { data: Uint8ClampedArray; width: number; height: number },
>(
    pixels: P,
    expert: PhotoExpert,
) => {
    const gains = lightGains(expert);
    const tone = toneTable(expert);
    const tables = channelTables(expert);
    const hues = hueTables(expert.hsl);

    if (!gains && !tone && !tables && !hues) {
        return pixels;
    }

    const { data } = pixels;
    const linear = !!gains || !!tone;
    const [gainR, gainG, gainB] = gains ?? [1, 1, 1];
    const steps = (tone ? TONE_STEPS : 0) / TONE_REACH;
    const tableR = tables?.r;
    const tableG = tables?.g;
    const tableB = tables?.b;
    const turns = hues?.turn;
    const sats = hues?.saturation;
    const lums = hues?.luminance;

    for (let i = 0; i < data.length; i += 4) {
        let r: number;
        let g: number;
        let b: number;

        if (linear) {
            r = TO_LINEAR[data[i]] * gainR;
            g = TO_LINEAR[data[i + 1]] * gainG;
            b = TO_LINEAR[data[i + 2]] * gainB;

            if (tone) {
                const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
                const at = Math.sqrt(luminance) * steps;
                const step = at < TONE_STEPS ? at | 0 : TONE_STEPS - 1;
                const toned =
                    tone[step] + (tone[step + 1] - tone[step]) * (at - step);

                // One number on all three, so neither hue nor a neutral moves.
                // Pure black has no ratio to keep: it can only rise as a grey.
                if (luminance > 1e-6) {
                    const by = toned / luminance;
                    r *= by;
                    g *= by;
                    b *= by;
                } else {
                    r = g = b = toned;
                }
            }

            r = encode(r);
            g = encode(g);
            b = encode(b);
        } else {
            r = data[i] / 255;
            g = data[i + 1] / 255;
            b = data[i + 2] / 255;
        }

        if (tableR && tableG && tableB) {
            let at = r * TABLE_STEPS;
            let step = at < TABLE_STEPS ? at | 0 : TABLE_STEPS - 1;
            r = tableR[step] + (tableR[step + 1] - tableR[step]) * (at - step);
            at = g * TABLE_STEPS;
            step = at < TABLE_STEPS ? at | 0 : TABLE_STEPS - 1;
            g = tableG[step] + (tableG[step + 1] - tableG[step]) * (at - step);
            at = b * TABLE_STEPS;
            step = at < TABLE_STEPS ? at | 0 : TABLE_STEPS - 1;
            b = tableB[step] + (tableB[step + 1] - tableB[step]) * (at - step);
        }

        if (turns && sats && lums) {
            const most = r > g ? (r > b ? r : b) : g > b ? g : b;
            const least = r < g ? (r < b ? r : b) : g < b ? g : b;
            const chroma = most - least;

            if (chroma > GREY_UP_TO) {
                let sector =
                    most === r
                        ? (g - b) / chroma
                        : most === g
                          ? (b - r) / chroma + 2
                          : (r - g) / chroma + 4;

                if (sector < 0) {
                    sector += 6;
                }

                const hue = sector * 60;
                const degree = hue < 360 ? hue | 0 : 359;
                const part = hue - degree;
                const turn =
                    turns[degree] + (turns[degree + 1] - turns[degree]) * part;
                const more =
                    sats[degree] + (sats[degree + 1] - sats[degree]) * part;
                const lighter =
                    lums[degree] + (lums[degree + 1] - lums[degree]) * part;

                if (turn || more || lighter) {
                    const share = ramp(GREY_UP_TO, COLOUR_FROM, chroma);
                    const lightness = (most + least) / 2;
                    const held =
                        chroma /
                        Math.max(1e-6, 1 - Math.abs(2 * lightness - 1));
                    const newLight =
                        lightness +
                        lighter *
                            share *
                            0.6 *
                            (lighter > 0 ? 1 - lightness : lightness);
                    const newHeld = Math.min(
                        1,
                        Math.max(0, held * (1 + more * share)),
                    );
                    const newHue = ((hue + turn * share + 360) % 360) / 60;
                    const c = (1 - Math.abs(2 * newLight - 1)) * newHeld;
                    const x = c * (1 - Math.abs((newHue % 2) - 1));
                    const m = newLight - c / 2;
                    const side = newHue | 0;

                    r =
                        m +
                        (side === 0 || side === 5
                            ? c
                            : side === 1 || side === 4
                              ? x
                              : 0);
                    g =
                        m +
                        (side === 1 || side === 2
                            ? c
                            : side === 0 || side === 3
                              ? x
                              : 0);
                    b =
                        m +
                        (side === 3 || side === 4
                            ? c
                            : side === 2 || side === 5
                              ? x
                              : 0);
                }
            }
        }

        data[i] = r * 255;
        data[i + 1] = g * 255;
        data[i + 2] = b * 255;
    }

    return pixels;
};
