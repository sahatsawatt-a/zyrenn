// How a part's value is marked on the part itself, the way a person reads it
// off one in the hand -- and back again, from what they read:
//
// - bands: coloured rings, figures then how many noughts then how near
//   (a resistor's, an inductor's): 4.7 kΩ is yellow violet red gold;
// - code: three figures, the third how many noughts (a ceramic capacitor's
//   in picofarads, an SMD resistor's in ohms): 104 is 100 nF, 4R7 is 4.7;
// - printed: written out, as on an electrolytic capacitor: "100µF 25V";
// - colour: the part is the colour it gives, as an LED is.
//
// A part's record says which (`marking`), and the values it comes in as a
// series (`values`: E12 from 10 to 1M). The drawing, the 3D model, the
// bench, the Parts page and the Lab's camera all read values this way.
// App\Support\Board\Markings does the same for MCP; both are tested on
// tests/fixtures/markings.json.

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

/** Each colour as a part's drawing paints it. */
export const PAINT: Record<Colour, string> = {
    black: '#111111',
    brown: '#8b4513',
    red: '#dc2626',
    orange: '#f97316',
    yellow: '#facc15',
    green: '#16a34a',
    blue: '#2563eb',
    violet: '#7c3aed',
    gray: '#9ca3af',
    white: '#f8fafc',
    gold: '#c8a74a',
    silver: '#c0c0c0',
};

/** The figure a band stands for. */
export const DIGIT: Partial<Record<Colour, number>> = {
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

/** What the multiplier band multiplies by. */
export const TIMES: Partial<Record<Colour, number>> = {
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
export const WITHIN: Partial<Record<Colour, number>> = {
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
export const DRIFT: Partial<Record<Colour, number>> = {
    black: 250,
    brown: 100,
    red: 50,
    orange: 15,
    yellow: 25,
    blue: 10,
    violet: 5,
};

// ---- the series values are made in ------------------------------------------

/** Each series' figures in a decade: E3 to E24 two figures, E96 three. */
export const SERIES: Record<string, number[]> = {
    E3: [10, 22, 47],
    E6: [10, 15, 22, 33, 47, 68],
    E12: [10, 12, 15, 18, 22, 27, 33, 39, 47, 56, 68, 82],
    E24: [
        10, 11, 12, 13, 15, 16, 18, 20, 22, 24, 27, 30, 33, 36, 39, 43, 47, 51,
        56, 62, 68, 75, 82, 91,
    ],
    E96: Array.from({ length: 96 }, (_, i) => {
        const value = Math.round(100 * 10 ** (i / 96));

        // The one value the series rounds its own way
        return value === 919 ? 920 : value;
    }),
};

const E192 = Array.from({ length: 192 }, (_, i) => {
    const value = Math.round(100 * 10 ** (i / 192));

    return value === 919 ? 920 : value;
});

/** Whether figures like these are among the values resistors are made in. */
export const made = (figures: number[]): boolean =>
    figures.length === 2
        ? SERIES.E24.includes(figures[0] * 10 + figures[1])
        : E192.includes(figures[0] * 100 + figures[1] * 10 + figures[2]) ||
          (figures[2] === 0 &&
              SERIES.E24.includes(figures[0] * 10 + figures[1]));

// ---- amounts as written -----------------------------------------------------

const PREFIX: Record<string, number> = {
    p: 1e-12,
    n: 1e-9,
    u: 1e-6,
    µ: 1e-6,
    m: 1e-3,
    '': 1,
    k: 1e3,
    K: 1e3,
    M: 1e6,
    R: 1,
};

/** An amount from what is written: "4.7k", "4k7", "100n", "10µF", "1M". */
export const readAmount = (written: string): number | null => {
    // What it is rated for and how near it is, written after: "220 1/2W 1%"
    const typed = written
        .replace(
            /\s+(?:\d+(?:\.\d+)?\s*\/\s*\d+|\d+(?:\.\d+)?\s*m?)\s*W\b/gi,
            '',
        )
        .replace(/\s*±?\s*\d+(?:\.\d+)?\s*%/g, '')
        .replace(/\s|Ω|ohms?|F$|H$/gi, '');
    const split = /^(\d+)([pnuµmkKMR])(\d+)$/.exec(typed);

    if (split) {
        return Number(`${split[1]}.${split[3]}`) * PREFIX[split[2]];
    }

    const plain = /^(\d+(?:\.\d+)?)([pnuµmkKM]?)$/.exec(typed);

    return plain ? Number(plain[1]) * PREFIX[plain[2]] : null;
};

/** An amount written short, as a part's value is: 4700 as "4.7k", 1e-7 as "100n". */
export const shortOf = (amount: number): string => {
    const steps: [number, string][] = [
        [1e6, 'M'],
        [1e3, 'k'],
        [1, ''],
        [1e-3, 'm'],
        [1e-6, 'µ'],
        [1e-9, 'n'],
        [1e-12, 'p'],
    ];
    const [size, prefix] =
        steps.find(([each]) => Math.abs(amount) >= each * 0.999) ??
        steps[steps.length - 1];

    return `${Number((amount / size).toPrecision(3))}${prefix}`;
};

/** An amount with its unit, as people write it: 4700 Ω as "4.7 kΩ". */
export const writtenOf = (amount: number, unit: string): string => {
    const short = shortOf(amount);
    const split = /^(-?[\d.]+)(\D*)$/.exec(short);
    const [number, prefix] = split ? [split[1], split[2]] : [short, ''];

    return `${number} ${prefix}${unit}`;
};

/** The values of a series between two amounts, smallest first. */
export const seriesBetween = (
    series: string,
    from: number,
    to: number,
): number[] => {
    const figures = SERIES[series] ?? SERIES.E12;
    const places = figures[0] >= 100 ? 100 : 10;
    const values: number[] = [];

    for (
        let decade = Math.floor(Math.log10(from)) - 1;
        decade <= Math.ceil(Math.log10(to));
        decade++
    ) {
        for (const figure of figures) {
            const value = Number(
                ((figure / places) * 10 ** decade).toPrecision(3),
            );

            if (value >= from * 0.999 && value <= to * 1.001) {
                values.push(value);
            }
        }
    }

    return [...new Set(values)].sort((a, b) => a - b);
};

// ---- bands ------------------------------------------------------------------

/**
 * The bands of so much: its figures, how many noughts follow, how near.
 * Four bands give two figures (±5%, gold); five give three (±1%, brown).
 */
export const bandsFor = (amount: number, count: 4 | 5 = 4): Colour[] => {
    const places = count === 5 ? 3 : 2;
    const tolerance: Colour = count === 5 ? 'brown' : 'gold';

    if (!(amount > 0)) {
        return count === 5
            ? ['brown', 'black', 'black', 'black', tolerance]
            : ['brown', 'black', 'black', tolerance];
    }

    // So many significant figures, and the power of ten after them
    let power = Math.floor(Math.log10(amount)) - (places - 1);
    let figures = Math.round(amount / 10 ** power);

    if (figures >= 10 ** places) {
        figures = Math.round(figures / 10);
        power += 1;
    }

    const digits = String(figures).padStart(places, '0').split('').map(Number);
    const times =
        (Object.entries(TIMES) as [Colour, number][]).find(
            ([, by]) => Math.abs(Math.log10(by) - power) < 1e-9,
        )?.[0] ?? (power > 7 ? 'violet' : 'silver');
    const named = (digit: number) =>
        (Object.entries(DIGIT) as [Colour, number][]).find(
            ([, each]) => each === digit,
        )![0];

    return [...digits.map(named), times, tolerance];
};

/** What these colours, in this order, read as -- or null if they can't be bands. */
export const readColours = (
    colours: Colour[],
): {
    colours: Colour[];
    // The amount: ohms for a resistor
    ohms: number;
    // Within how many percent; 20 when there is no tolerance band
    within: number;
    drift: number | null;
    // Whether it is a value parts are made in
    made: boolean;
} | null => {
    const layout = (
        {
            3: { figures: 2, within: false, drift: false },
            4: { figures: 2, within: true, drift: false },
            5: { figures: 3, within: true, drift: false },
            6: { figures: 3, within: true, drift: true },
        } as Record<
            number,
            { figures: number; within: boolean; drift: boolean }
        >
    )[colours.length];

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

// ---- three-figure codes -----------------------------------------------------

/**
 * The three-figure code of so much, in the code's own unit (picofarads for
 * a capacitor, ohms for a resistor): two figures, then how many noughts --
 * 100 nF is 100000 pF, "104"; under ten, an R stands for the point, "4R7".
 */
export const codeFor = (amount: number): string => {
    if (!(amount > 0)) {
        return '000';
    }

    if (amount < 10) {
        const [whole, part = '0'] = String(Number(amount.toPrecision(2))).split(
            '.',
        );

        return `${whole}R${part}`;
    }

    let power = Math.floor(Math.log10(amount)) - 1;
    let figures = Math.round(amount / 10 ** power);

    if (figures >= 100) {
        figures = Math.round(figures / 10);
        power += 1;
    }

    return `${String(figures).padStart(2, '0')}${power}`;
};

/** What a three-figure code reads as, in its own unit: "104" is 100000. */
export const readCode = (code: string): number | null => {
    const typed = code.trim().toUpperCase();
    const pointed = /^(\d*)R(\d+)$/.exec(typed);

    if (pointed) {
        return Number(`${pointed[1] || 0}.${pointed[2]}`);
    }

    const coded = /^(\d{2,3})(\d)$/.exec(typed);

    return coded ? Number(coded[1]) * 10 ** Number(coded[2]) : null;
};

// ---- a part's marking -------------------------------------------------------

/** How a part's record says its value is marked. */
export type Marking =
    | { kind: 'bands'; bands?: 4 | 5 }
    // The code's unit, as a prefix of the part's: "p" for picofarads
    | { kind: 'code'; in?: string }
    // What is written, {value} the value with its unit: "{value} 25V"
    | { kind: 'printed'; text: string }
    | { kind: 'colour' };

/** A value marked on a part: what is seen, and what it says, in words. */
export type Marked =
    | { kind: 'bands'; colours: Colour[]; said: string }
    | { kind: 'code'; code: string; said: string }
    | { kind: 'printed'; text: string; said: string }
    | { kind: 'colour'; colour: string; said: string };

const percent = (within: number) => `±${within}%`;

/**
 * A value as it is marked on the part: its bands, its code or its print,
 * and in words how it reads -- "yellow 4, violet 7, red ×100, gold ±5%".
 * `unit` is the part's unit ("Ω", "F"); `written` its value with it.
 */
export const markedAs = (
    marking: Marking,
    value: string,
    unit: string,
    written: string,
): Marked | null => {
    const amount = readAmount(value);

    switch (marking.kind) {
        case 'bands': {
            if (amount === null) {
                return null;
            }

            const count = marking.bands ?? 4;
            const colours = bandsFor(amount, count);
            const places = count === 5 ? 3 : 2;
            const times = TIMES[colours[places]]!;
            const parts = [
                ...colours
                    .slice(0, places)
                    .map((colour) => `${colour} ${DIGIT[colour]}`),
                `${colours[places]} ×${times >= 1 ? times.toLocaleString('en') : times}`,
                `${colours[places + 1]} ${percent(WITHIN[colours[places + 1]]!)}`,
            ];

            return {
                kind: 'bands',
                colours,
                said: `${written}: ${parts.join(', ')}`,
            };
        }
        case 'code': {
            if (amount === null) {
                return null;
            }

            const scale = PREFIX[marking.in ?? ''] ?? 1;
            const inCode = Number((amount / scale).toPrecision(6));
            const code = codeFor(inCode);
            const said = code.includes('R')
                ? `${code}: ${code.replace('R', '.')} ${marking.in ?? ''}${unit}`
                : `${code}: ${code.slice(0, -1)} then ${code.slice(-1)} noughts = ${inCode.toLocaleString('en')} ${marking.in ?? ''}${unit} = ${written}`;

            return { kind: 'code', code, said };
        }
        case 'printed': {
            const short = amount === null ? value : shortOf(amount);
            const text = marking.text
                .replace('{value}', written.replace(/\s+/g, ''))
                .replace('{short}', short)
                .replace('{SHORT}', short.toUpperCase());

            return { kind: 'printed', text, said: `Printed on it: ${text}` };
        }
        case 'colour':
            return { kind: 'colour', colour: value, said: `It is ${value}` };
    }
};

/**
 * The words a part's drawing and 3D design fill from its value and how it
 * is marked: {{written}} "100 nF", {{code}} "104", {{printed}} "100µF 25V"
 * (and {{printed_ascii}}, "100uF 25V", for a font with no µ), {{reads}} how
 * it reads in words.
 */
export const markingWords = (
    marking: Marking | undefined,
    unit: string | undefined,
    value: string,
): Record<string, string> => {
    const amount = readAmount(value);
    const written = amount !== null && unit ? writtenOf(amount, unit) : value;
    const marked = marking
        ? markedAs(marking, value, unit ?? '', written)
        : null;
    const printed =
        marked?.kind === 'printed' ? marked.text : written.replace(/\s+/g, '');

    return {
        written,
        code: marked?.kind === 'code' ? marked.code : '',
        printed,
        printed_ascii: printed.replace(/µ/g, 'u').replace(/Ω/g, 'R'),
        reads: marked?.said ?? '',
    };
};
