// What an expert can set beyond the simple sliders: tone, curves and levels,
// colour by hue, sharpening, noise and how the file is written. All of it sits
// in one optional `expert` on an edit, holding only what differs from the
// defaults: no `expert` means the picture is left as it is and nothing extra
// runs. An edit saved before these existed has none, and a page built before
// them carries the object along without reading it.

export type CurveChannel = 'rgb' | 'r' | 'g' | 'b';

/** A point on a curve: what goes in and what comes out, each from 0 to 1. */
export interface CurvePoint {
    x: number;
    y: number;
}

export interface Levels {
    /** 0 to 255: what goes in at or below this comes out black. */
    inBlack: number;
    /** Above 1 lightens the middle, below 1 darkens it. */
    gamma: number;
    /** 0 to 255: what goes in at or above this comes out white. */
    inWhite: number;
    /** 0 to 255: the darkest and lightest that come out. */
    outBlack: number;
    outWhite: number;
}

export type HueBand =
    | 'red'
    | 'orange'
    | 'yellow'
    | 'green'
    | 'aqua'
    | 'blue'
    | 'purple'
    | 'magenta';

/** One band's changes, each from -100 to 100. */
export interface HueShift {
    hue: number;
    saturation: number;
    luminance: number;
}

export interface Sharpen {
    /** How strong, as a percentage: 0 to 300. */
    amount: number;
    /** How wide, in pixels of the saved picture: 0.3 to 5. */
    radius: number;
    /** How many levels (of 255) of contrast it leaves alone: 0 to 64. */
    threshold: number;
}

export interface NoiseReduction {
    /** Graininess in the light and dark, from 0 to 100. */
    luminance: number;
    /** Coloured speckle, from 0 to 100. */
    colour: number;
}

export type ExportFormat = 'original' | 'jpeg' | 'png' | 'webp';

export interface PhotoExpert {
    /** Stops, -5 to 5. */
    exposure?: number;
    /** -100 to 100, as are the rest of the tone. */
    highlights?: number;
    shadows?: number;
    whites?: number;
    blacks?: number;
    /** Cooler below 0, warmer above. */
    temperature?: number;
    /** Greener below 0, more magenta above. */
    tint?: number;
    curves?: Partial<Record<CurveChannel, CurvePoint[]>>;
    levels?: Partial<Levels>;
    hsl?: Partial<Record<HueBand, Partial<HueShift>>>;
    sharpen?: Partial<Sharpen>;
    noise?: Partial<NoiseReduction>;
    /** The file it is written as; 'original' keeps the type it came in. */
    format?: ExportFormat;
    /** JPEG and WebP quality, 1 to 100. */
    quality?: number;
}

export type ToneKey =
    | 'exposure'
    | 'highlights'
    | 'shadows'
    | 'whites'
    | 'blacks'
    | 'temperature'
    | 'tint';

export const TONE_KEYS: ToneKey[] = [
    'exposure',
    'highlights',
    'shadows',
    'whites',
    'blacks',
    'temperature',
    'tint',
];

export const CURVE_CHANNELS: CurveChannel[] = ['rgb', 'r', 'g', 'b'];

/** The bands, and the hue in degrees each is centred on. */
export const HUE_BANDS: { id: HueBand; label: string; centre: number }[] = [
    { id: 'red', label: 'Red', centre: 0 },
    { id: 'orange', label: 'Orange', centre: 30 },
    { id: 'yellow', label: 'Yellow', centre: 60 },
    { id: 'green', label: 'Green', centre: 120 },
    { id: 'aqua', label: 'Aqua', centre: 180 },
    { id: 'blue', label: 'Blue', centre: 240 },
    { id: 'purple', label: 'Purple', centre: 270 },
    { id: 'magenta', label: 'Magenta', centre: 300 },
];

/** A curve that changes nothing. */
export const STRAIGHT_CURVE: CurvePoint[] = [
    { x: 0, y: 0 },
    { x: 1, y: 1 },
];

/** The most points a curve can have. */
export const CURVE_MOST_POINTS = 16;

export const PLAIN_LEVELS: Levels = {
    inBlack: 0,
    gamma: 1,
    inWhite: 255,
    outBlack: 0,
    outWhite: 255,
};

export const PLAIN_SHARPEN: Sharpen = { amount: 0, radius: 1, threshold: 0 };

export const PLAIN_NOISE: NoiseReduction = { luminance: 0, colour: 0 };

/** The quality a file is written at unless another is chosen, as it always was. */
export const PLAIN_QUALITY = 92;

const NEAR = 1e-6;

/** The curve is the straight line from corner to corner, however many points it has. */
export const isStraightCurve = (points: CurvePoint[] | undefined) => {
    if (!points || points.length < 2) {
        return true;
    }

    const first = points[0];
    const last = points[points.length - 1];

    return (
        Math.abs(first.x) < NEAR &&
        Math.abs(first.y) < NEAR &&
        Math.abs(last.x - 1) < NEAR &&
        Math.abs(last.y - 1) < NEAR &&
        points.every((point) => Math.abs(point.x - point.y) < NEAR)
    );
};

/** Only what differs from a set of defaults; undefined when nothing does. */
const differing = <T extends object>(
    values: Partial<T> | undefined,
    plain: T,
): Partial<T> | undefined => {
    const kept = Object.fromEntries(
        Object.entries(values ?? {}).filter(
            ([key, value]) =>
                value !== undefined &&
                value !== null &&
                value !== plain[key as keyof T],
        ),
    ) as Partial<T>;

    return Object.keys(kept).length ? kept : undefined;
};

/**
 * An expert setting reduced to what it changes: undefined when it changes
 * nothing. An edit never holds `expert: undefined`, since a form would send
 * that as a word; see withExpert.
 */
export const cleanExpert = (
    expert: PhotoExpert | null | undefined,
): PhotoExpert | undefined => {
    if (!expert) {
        return undefined;
    }

    const kept: PhotoExpert = {};

    for (const key of TONE_KEYS) {
        const value = expert[key];

        if (typeof value === 'number' && value !== 0) {
            kept[key] = value;
        }
    }

    const curves = Object.fromEntries(
        CURVE_CHANNELS.filter((channel) => {
            const points = expert.curves?.[channel];

            return Array.isArray(points) && !isStraightCurve(points);
        }).map((channel) => [channel, expert.curves![channel]]),
    );

    if (Object.keys(curves).length) {
        kept.curves = curves;
    }

    const levels = differing(expert.levels, PLAIN_LEVELS);

    if (levels) {
        kept.levels = levels;
    }

    const hsl = Object.fromEntries(
        HUE_BANDS.flatMap(({ id }) => {
            const shift = differing(expert.hsl?.[id], {
                hue: 0,
                saturation: 0,
                luminance: 0,
            });

            return shift ? [[id, shift]] : [];
        }),
    );

    if (Object.keys(hsl).length) {
        kept.hsl = hsl;
    }

    const sharpen = differing(expert.sharpen, PLAIN_SHARPEN);

    if (sharpen) {
        kept.sharpen = sharpen;
    }

    const noise = differing(expert.noise, PLAIN_NOISE);

    if (noise) {
        kept.noise = noise;
    }

    if (expert.format && expert.format !== 'original') {
        kept.format = expert.format;
    }

    if (expert.quality !== undefined && expert.quality !== PLAIN_QUALITY) {
        kept.quality = expert.quality;
    }

    return Object.keys(kept).length ? kept : undefined;
};

/** An edit with its expert settings changed: the key gone when nothing is left. */
export const withExpert = <E extends { expert?: PhotoExpert }>(
    edit: E,
    change: Partial<PhotoExpert>,
): E => {
    const rest = { ...edit };
    delete rest.expert;
    const expert = cleanExpert({ ...edit.expert, ...change });

    return expert ? { ...rest, expert } : rest;
};
