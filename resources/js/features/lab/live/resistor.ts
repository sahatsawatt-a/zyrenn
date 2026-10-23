/**
 * Reading a resistor's colour bands from a line drawn along it in a picture:
 * the colours along the line, the body and its bands among them, each band's
 * colour, and the reading those colours make -- both ways round, the likelier
 * first. Nothing here touches the page, so the tests give it strips sampled
 * from real photos.
 */

export type Rgb = [number, number, number];
export type Point = { x: number; y: number };

/** Pixels, or a piece of a picture that starts at left, top. */
export type Pixels = {
    data: Uint8ClampedArray | number[];
    width: number;
    height: number;
    left?: number;
    top?: number;
};

export const COLOURS = [
    'black',
    'brown',
    'red',
    'orange',
    'yellow',
    'green',
    'blue',
    'violet',
    'gray',
    'white',
    'gold',
    'silver',
] as const;

export type Colour = (typeof COLOURS)[number];

/** What each colour looks like on a resistor in an ordinary photo, not the paint as mixed. */
const LOOKS: Record<Colour, Rgb[]> = {
    black: [
        [35, 35, 35],
        [60, 58, 58],
    ],
    // Brown in a dim picture is barely more than a warm black
    brown: [
        [120, 65, 40],
        [140, 80, 60],
        [100, 55, 45],
        [60, 38, 28],
    ],
    red: [
        [200, 40, 45],
        [205, 70, 60],
    ],
    orange: [
        [230, 110, 50],
        [215, 115, 85],
    ],
    yellow: [
        [235, 200, 40],
        [225, 195, 80],
    ],
    green: [
        [40, 130, 70],
        [60, 140, 90],
    ],
    blue: [
        [40, 90, 190],
        [60, 110, 200],
        [60, 110, 150],
    ],
    violet: [
        [150, 100, 180],
        [160, 110, 170],
    ],
    gray: [[130, 128, 125]],
    white: [
        [230, 230, 228],
        [205, 215, 220],
    ],
    gold: [
        [170, 140, 80],
        [130, 105, 65],
    ],
    silver: [[180, 180, 185]],
};

/** What a carbon-film body usually looks like: beige. Metal-film bodies come in too many blues and greens to go by. */
const BEIGE: Rgb = [215, 195, 160];

// ---- colour arithmetic --------------------------------------------------

const linear = (c: number): number => {
    const v = c / 255;

    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};

const labF = (t: number): number =>
    t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 / 116) * t + 16 / 116;

/** CIE L*a*b* (D65) of an sRGB colour. */
export const lab = ([r, g, b]: Rgb): Rgb => {
    const [lr, lg, lb] = [linear(r), linear(g), linear(b)];
    const x = (0.4124 * lr + 0.3576 * lg + 0.1805 * lb) / 0.95047;
    const y = 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
    const z = (0.0193 * lr + 0.1192 * lg + 0.9505 * lb) / 1.08883;
    const [fx, fy, fz] = [labF(x), labF(y), labF(z)];

    return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
};

/** How far apart two colours look, with lightness counting half: light changes it most. */
export const apart = (one: Rgb, other: Rgb): number =>
    Math.hypot((one[0] - other[0]) / 2, one[1] - other[1], one[2] - other[2]);

const median = (values: number[]): number => {
    const sorted = [...values].sort((a, b) => a - b);

    return sorted[Math.floor(sorted.length / 2)];
};

const middleOf = (colours: Rgb[]): Rgb => [
    median(colours.map((c) => c[0])),
    median(colours.map((c) => c[1])),
    median(colours.map((c) => c[2])),
];

const brightness = ([r, g, b]: Rgb): number =>
    0.299 * r + 0.587 * g + 0.114 * b;

/** The colours less the brightest third: the light shining off the paint. */
const withoutGlints = (colours: Rgb[]): Rgb[] =>
    [...colours]
        .sort((x, y) => brightness(x) - brightness(y))
        .slice(0, Math.max(1, Math.ceil((colours.length * 2) / 3)));

const meanOf = (colours: Rgb[]): Rgb => {
    const sum = colours.reduce<Rgb>(
        (all, c) => [all[0] + c[0], all[1] + c[1], all[2] + c[2]],
        [0, 0, 0],
    );

    return [
        sum[0] / colours.length,
        sum[1] / colours.length,
        sum[2] / colours.length,
    ];
};

export const hex = ([r, g, b]: Rgb): string =>
    '#' +
    [r, g, b]
        .map((c) =>
            Math.round(Math.max(0, Math.min(255, c)))
                .toString(16)
                .padStart(2, '0'),
        )
        .join('');

export const fromHex = (value: string): Rgb => {
    const n = parseInt(value.replace('#', ''), 16);

    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

// ---- the line ------------------------------------------------------------

/**
 * The colours along a line from a to b: count points end to end, each the
 * middle colour of a few points across the line, leaving out the brightest
 * third, so a glint on the paint or a speck doesn't count. Across reaches a twelfth of the line each way: about the
 * middle half of a resistor's body when the line runs end to end along it.
 */
export const alongLine = (
    pixels: Pixels,
    a: Point,
    b: Point,
    count = 240,
    across = 9,
): Rgb[] => {
    const { data, width, height, left = 0, top = 0 } = pixels;
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    const length = Math.hypot(dx, dy) || 1;
    const [px, py] = [-dy / length, dx / length];
    const half = length / 12;
    const colours: Rgb[] = [];

    for (let i = 0; i < count; i++) {
        const t = (i + 0.5) / count;
        const [cx, cy] = [a.x + dx * t, a.y + dy * t];
        const seen: Rgb[] = [];

        for (let j = 0; j < across; j++) {
            const off = -half + (2 * half * j) / (across - 1);
            const x = Math.min(
                width - 1,
                Math.max(0, Math.round(cx + px * off) - left),
            );
            const y = Math.min(
                height - 1,
                Math.max(0, Math.round(cy + py * off) - top),
            );
            const at = (y * width + x) * 4;

            seen.push([data[at], data[at + 1], data[at + 2]]);
        }

        colours.push(middleOf(withoutGlints(seen)));
    }

    return colours;
};

/** The average colour of a picture, for evening out the light by the whole of it. */
export const averageOf = (pixels: Pixels): Rgb => {
    const sum: Rgb = [0, 0, 0];
    const count = pixels.width * pixels.height;

    for (let i = 0; i < count; i++) {
        sum[0] += pixels.data[i * 4];
        sum[1] += pixels.data[i * 4 + 1];
        sum[2] += pixels.data[i * 4 + 2];
    }

    return [sum[0] / count, sum[1] / count, sum[2] / count];
};

// ---- evening out the light ----------------------------------------------

/** How the light's colour is taken out: by the body, by the whole picture, or not at all. */
export type Balance = 'body' | 'picture' | 'off';

const scaled = (colour: Rgb, gains: Rgb): Rgb => [
    Math.min(255, colour[0] * gains[0]),
    Math.min(255, colour[1] * gains[1]),
    Math.min(255, colour[2] * gains[2]),
];

/**
 * What to multiply each channel by. By the body: it is taken to be the
 * usual body it looks most like, if it looks like one at all. By the
 * picture: its average is taken to be gray.
 */
const gainsFor = (balance: Balance, body: Rgb, average?: Rgb): Rgb => {
    if (balance === 'picture' && average) {
        const grey = (average[0] + average[1] + average[2]) / 3;

        return [
            grey / Math.max(1, average[0]),
            grey / Math.max(1, average[1]),
            grey / Math.max(1, average[2]),
        ];
    }

    if (balance === 'body') {
        // Only its hue is matched: how bright the body is stays the light's
        const [bodyLab, beigeLab] = [lab(body), lab(BEIGE)];
        const far = Math.hypot(
            beigeLab[1] - bodyLab[1],
            beigeLab[2] - bodyLab[2],
        );

        if (far < 15) {
            const shade =
                (body[0] + body[1] + body[2]) /
                (BEIGE[0] + BEIGE[1] + BEIGE[2]);

            return [
                (BEIGE[0] * shade) / Math.max(1, body[0]),
                (BEIGE[1] * shade) / Math.max(1, body[1]),
                (BEIGE[2] * shade) / Math.max(1, body[2]),
            ];
        }
    }

    return [1, 1, 1];
};

// ---- the body and its bands -----------------------------------------------

export type Band = {
    // Where it is along the line, 0 to 1
    from: number;
    to: number;
    // Its colour as seen, and with the light evened out
    seen: Rgb;
    colour: Rgb;
};

export type Found = {
    body: Rgb;
    // Where the body starts and ends along the line, 0 to 1
    start: number;
    end: number;
    bands: Band[];
};

// How far from the body's colour a column must be to be a band, and near it to be body:
// white on beige is only about 12 apart where the light falls
const BAND_APART = 10;
const BODY_NEAR = 12;

/**
 * The body is the colour most of the middle of the line is near; it runs
 * from the first to the last place that colour is, and the bands are the
 * stretches in between that are some other colour.
 */
export const findBands = (
    colours: Rgb[],
    balance: Balance = 'body',
    average?: Rgb,
): Found | null => {
    const count = colours.length;
    const labs = colours.map(lab);

    if (count < 20) {
        return null;
    }

    // The body: of the middle three fifths, the column the most others are near
    let best = -1;
    let bestNear: number[] = [];

    for (let i = Math.floor(count * 0.2); i < Math.ceil(count * 0.8); i++) {
        const near: number[] = [];

        for (let j = 0; j < count; j++) {
            if (apart(labs[i], labs[j]) < BODY_NEAR / 1.5) {
                near.push(j);
            }
        }

        if (near.length > bestNear.length) {
            best = i;
            bestNear = near;
        }
    }

    if (best < 0 || bestNear.length < count * 0.15) {
        return null;
    }

    const body = meanOf(bestNear.map((j) => colours[j]));
    const bodyLab = lab(body);
    const isBody = labs.map((one) => apart(one, bodyLab) < BODY_NEAR);
    // From the first to the last place two in a row are the body's colour
    const first = isBody.findIndex((yes, i) => yes && isBody[i + 1]);
    const last = isBody.findLastIndex((yes, i) => yes && isBody[i - 1]);

    if (first < 0 || last - first < count * 0.15) {
        return null;
    }

    const isBand = labs.map(
        (one, i) => i >= first && i <= last && apart(one, bodyLab) > BAND_APART,
    );
    const shortest = Math.max(2, (last - first) * 0.012);
    const runs: [number, number][] = [];

    for (let i = first; i <= last; i++) {
        if (!isBand[i]) {
            continue;
        }

        const previous = runs.at(-1);

        // A single column of body between two pieces of band is still the one band
        if (previous && i - previous[1] <= 2) {
            previous[1] = i;
        } else {
            runs.push([i, i]);
        }
    }

    const gains = gainsFor(balance, body, average);

    const bands = runs
        // Not where the body meets its lead: the cap's edge and the light on it
        .filter(([from, to]) => from > first + 1 && to < last - 1)
        .filter(([from, to]) => to - from + 1 >= shortest)
        .flatMap(([from, to]) => split(labs, from, to, shortest))
        .map(([from, to]): Band => {
            // The middle of the band, away from its blurred edges
            const width = to - from + 1;
            const inside = colours.slice(
                from + Math.floor(width * 0.2),
                to + 1 - Math.floor(width * 0.2),
            );
            const seen = middleOf(inside.length ? inside : [colours[from]]);

            return {
                from: from / count,
                to: (to + 1) / count,
                seen,
                colour: scaled(seen, gains),
            };
        });

    return {
        body: scaled(body, gains),
        start: first / count,
        end: (last + 1) / count,
        bands,
    };
};

/**
 * Two bands with no body between them are one stretch: cut it where the
 * colour jumps, if each side is a band's width -- not the blurred edge of one.
 */
const split = (
    labs: Rgb[],
    from: number,
    to: number,
    shortest: number,
): [number, number][] => {
    const window = 3;
    const piece = Math.max(shortest * 2, (to - from + 1) * 0.3);
    let cut = -1;
    let jump = 25;

    for (let i = Math.ceil(from + piece); i <= to - piece + 1; i++) {
        const before = middleOf(labs.slice(Math.max(from, i - window), i));
        const after = middleOf(labs.slice(i, Math.min(to + 1, i + window)));
        const far = apart(before, after);

        if (far > jump) {
            jump = far;
            cut = i;
        }
    }

    return cut < 0
        ? [[from, to]]
        : [
              ...split(labs, from, cut - 1, shortest),
              ...split(labs, cut, to, shortest),
          ];
};

// ---- naming colours ------------------------------------------------------------

/** A colour someone said a band was, in that light. */
export type Taught = { colour: Colour; rgb: Rgb };

export type Guess = { colour: Colour; far: number; chance: number };

// How quickly a colour stops being likely the further it is from what that colour looks like
const SPREAD = 12;

/** Which colour a band likely is, the likeliest first, each with its chance. */
export const nameColour = (colour: Rgb, taught: Taught[] = []): Guess[] => {
    const seen = lab(colour);
    const looks = [
        ...COLOURS.flatMap((name) =>
            LOOKS[name].map((rgb) => ({ name, at: lab(rgb) })),
        ),
        ...taught.map((one) => ({ name: one.colour, at: lab(one.rgb) })),
    ];
    const nearest = COLOURS.map((name) => ({
        colour: name,
        far: Math.min(
            ...looks
                .filter((one) => one.name === name)
                .map((one) => apart(seen, one.at)),
        ),
    }));
    const weights = nearest.map((one) =>
        Math.exp(-(one.far ** 2) / (2 * SPREAD ** 2)),
    );
    const total = weights.reduce((sum, w) => sum + w, 0) || 1;

    return nearest
        .map((one, i) => ({
            ...one,
            chance: total > 1e-300 ? weights[i] / total : 0,
        }))
        .sort((x, y) => x.far - y.far);
};

// ---- reading the colours ----------------------------------------------------------

const DIGIT: Partial<Record<Colour, number>> = {
    black: 0,
    brown: 1,
    red: 2,
    orange: 3,
    yellow: 4,
    green: 5,
    blue: 6,
    violet: 7,
    gray: 8,
    white: 9,
};

const TIMES: Partial<Record<Colour, number>> = {
    black: 1,
    brown: 10,
    red: 100,
    orange: 1e3,
    yellow: 1e4,
    green: 1e5,
    blue: 1e6,
    violet: 1e7,
    gold: 0.1,
    silver: 0.01,
};

/** Within how many percent of its value: the tolerance band. */
const WITHIN: Partial<Record<Colour, number>> = {
    brown: 1,
    red: 2,
    green: 0.5,
    blue: 0.25,
    violet: 0.1,
    gray: 0.05,
    gold: 5,
    silver: 10,
};

/** How much it changes with heat, in ppm/°C: a six-band resistor's last band. */
const DRIFT: Partial<Record<Colour, number>> = {
    black: 250,
    brown: 100,
    red: 50,
    orange: 15,
    yellow: 25,
    blue: 10,
    violet: 5,
};

// The values resistors are made in: E24's two figures, and E192's three (E96's among them)
const E24 = [
    10, 11, 12, 13, 15, 16, 18, 20, 22, 24, 27, 30, 33, 36, 39, 43, 47, 51, 56,
    62, 68, 75, 82, 91,
];
const E192 = Array.from({ length: 192 }, (_, i) => {
    const value = Math.round(100 * 10 ** (i / 192));

    // The one value the series rounds its own way
    return value === 919 ? 920 : value;
});

/** Whether figures like these are among the values resistors are made in. */
const made = (figures: number[]): boolean =>
    figures.length === 2
        ? E24.includes(figures[0] * 10 + figures[1])
        : E192.includes(figures[0] * 100 + figures[1] * 10 + figures[2]) ||
          (figures[2] === 0 && E24.includes(figures[0] * 10 + figures[1]));

export type Reading = {
    // The bands in the order they are read
    colours: Colour[];
    ohms: number;
    // Within how many percent; 20 when there is no tolerance band
    within: number;
    drift: number | null;
    // Whether it is read from the other end of the line
    reversed: boolean;
    // Whether resistors are made in that value
    made: boolean;
    score: number;
};

/** How bands are laid out, by how many there are: figures, then the multiplier, then the rest. */
const LAYOUTS: Record<
    number,
    { figures: number; within: boolean; drift: boolean }
> = {
    3: { figures: 2, within: false, drift: false },
    4: { figures: 2, within: true, drift: false },
    5: { figures: 3, within: true, drift: false },
    6: { figures: 3, within: true, drift: true },
};

/** What these colours, in this order, read as -- or null if they can't be a resistor. */
export const readColours = (
    colours: Colour[],
): Omit<Reading, 'reversed' | 'score'> | null => {
    const layout = LAYOUTS[colours.length];

    if (!layout) {
        return null;
    }

    const figures = colours.slice(0, layout.figures).map((c) => DIGIT[c]);
    const times = TIMES[colours[layout.figures]];
    const within = layout.within ? WITHIN[colours[layout.figures + 1]] : 20;
    const drift = layout.drift ? DRIFT[colours[layout.figures + 2]] : null;

    if (
        figures.some((f) => f === undefined) ||
        times === undefined ||
        within === undefined ||
        drift === undefined
    ) {
        return null;
    }

    const digits = figures as number[];
    const ohms = Number(digits.reduce((all, f) => all * 10 + f, 0) * times);

    return {
        colours,
        ohms: Number(ohms.toPrecision(6)),
        within,
        drift: drift ?? null,
        made: digits[0] !== 0 && made(digits),
    };
};

// How much the reading's sense counts beside how sure each colour is
const MADE = 2;
const NOT_MADE = -2;
const LEADING_ZERO = -4;
const GAP = 1.5;
const MARGIN = 4;

/**
 * Every reading the bands could be, both ways round, the likeliest first.
 * Each band's colour may be any of its three likeliest; a reading gains for
 * a value resistors are made in, and for the way round the bands are laid
 * out: the tolerance band set apart at the end, the first band nearer its end.
 */
export const readBands = (found: Found, taught: Taught[] = []): Reading[] => {
    const { bands, start, end } = found;

    if (!LAYOUTS[bands.length]) {
        return [];
    }

    const guesses = bands.map((band) =>
        nameColour(band.colour, taught).slice(0, 3),
    );
    const centres = bands.map((band) => (band.from + band.to) / 2);
    const gaps = centres.slice(1).map((c, i) => c - centres[i]);
    const length = Math.max(0.01, end - start);
    // Positive when the line's own order looks right: the last gap wider, the first band nearer its end
    const lean =
        GAP * Math.log(Math.max(1e-3, gaps.at(-1)!) / Math.max(1e-3, gaps[0])) +
        (MARGIN * (end - centres.at(-1)! - (centres[0] - start))) / length;
    const readings: Reading[] = [];

    for (const reversed of [false, true]) {
        const order = reversed ? [...guesses].reverse() : guesses;

        const walk = (at: number, chosen: Colour[], sure: number) => {
            if (at === order.length) {
                const reading = readColours(chosen);

                if (reading) {
                    readings.push({
                        ...reading,
                        reversed,
                        score:
                            sure +
                            (reading.made ? MADE : NOT_MADE) +
                            (DIGIT[chosen[0]] === 0 ? LEADING_ZERO : 0) +
                            (reversed ? -lean : lean),
                    });
                }

                return;
            }

            for (const guess of order[at]) {
                walk(
                    at + 1,
                    [...chosen, guess.colour],
                    sure + Math.log(Math.max(1e-6, guess.chance)),
                );
            }
        };

        walk(0, [], 0);
    }

    return readings.sort((x, y) => y.score - x.score);
};

// ---- holding a reading steady ------------------------------------------------

/**
 * The reading most of the last few frames agree on. A frame that found
 * nothing counts too, so the reading goes once the resistor does.
 */
export class Steady {
    private seen: (string | null)[] = [];

    constructor(
        private readonly frames = 12,
        private readonly agree = 7,
    ) {}

    /** Adds a frame's reading; says which is held, and whether enough frames agree. */
    add(key: string | null): { key: string | null; steady: boolean } {
        this.seen = [...this.seen, key].slice(-this.frames);

        const counts = new Map<string | null, number>();

        this.seen.forEach((one) => counts.set(one, (counts.get(one) ?? 0) + 1));

        const [held, times] = [...counts.entries()].sort(
            (x, y) => y[1] - x[1],
        )[0];

        return { key: held, steady: times >= this.agree };
    }

    clear(): void {
        this.seen = [];
    }
}
