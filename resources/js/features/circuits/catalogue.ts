// Every electronic part as one record, a folder each in resources/parts:
// what it is in part.json -- its pins and size, the values it comes in, the
// schematic symbol it is drawn as, what it is for, its ratings and the
// limits the bench holds it to -- its drawing in art.svg and its 3D design
// in model.design. What its value changes is written in them as words,
// {{band_1}} or {{said}}, and in a design as the parts it colours by name
// (circuits/edits.ts), so one drawing and one design serve every value.
//
// The server reads the same records from parts.json, kept in step with
// these (breadboard.test.ts writes it with WRITE_PARTS=1).
import type { Motion } from './motion';
import type { SymbolDef } from '@/features/boards/circuit/symbols';
import { edited } from '@/features/designs/system/edited';
import { FILLS, filledArt, painted } from './edits';
import {
    markedAs,
    markingWords,
    readAmount,
    seriesBetween,
    shortOf,
    writtenOf,
} from './markings';
import type { Marked, Marking } from './markings';

/** A line of what a part is rated for, as a person reads it. */
export type Rating = { label: string; value: string };

/**
 * What a part is held to: amps through it, watts it turns to heat, volts
 * across it -- as it is rated to run (limits), and the most it survives
 * for a moment (peaks), written as on a datasheet: "20mA", "0.25W".
 */
export type Limits = { current?: string; power?: string; voltage?: string };

export type PartRecord = Omit<SymbolDef, 'art'> & {
    // Where it comes in the palette
    order: number;
    // Rated as another part is: the Uno's design as the Uno
    ratingsOf?: string;
    // A mechanical part (#150): a servo, a bolt, a bearing -- and its group
    // in a design's Parts library (designs/system/library.ts)
    kind?: 'mechanical';
    group?: string;
    // The values it comes in, as a series: E12 from 10 to 1M (in place of a list)
    values?: { series: string; from: string; to: string };
    // How its value is marked on it: bands, a code, print, its colour
    marking?: Marking;
    // One of a family shown once, its type chosen: Battery, 9 V (PP3)
    family?: { id: string; name: string; type: string };
    // What a value makes different, by the word in it: an LED's colour,
    // the volts it drops, its own lines of ratings
    variants?: Record<
        string,
        {
            colour?: string;
            drop?: string;
            // An inductor's: the resistance of the wire it is wound of
            dcr?: string;
            ratings?: Rating[];
            limits?: Limits;
        }
    >;
    // What it is for, and how this one differs from the others of its kind
    use?: string;
    option?: string;
    // The schematic symbol it is drawn as (boards/circuit/symbols.json)
    schematic?: string;
    ratings?: Rating[];
    limits?: Limits;
    peaks?: Limits;
    // The least it runs on: a servo's 4.8 V
    needs?: Limits;
    // A battery's own resistance, which its volts sag across ("0.3Ω"), and
    // how much it holds ("2500mAh")
    inside?: string;
    capacity?: string;
    // A motor: how many times its running current it draws as it starts
    start?: number;
    // A sensor module's own pull-up on its output, on the board ("10k")
    pullUp?: string;
    // How near its value it is made: "5%" (a resistor's gold band)
    tolerance?: string;
    // What moves in its 3D, and what sets it on a circuit (motion.ts)
    motion?: Motion[];
};

const folder = (path: string) => /\/parts\/([^/]+)\//.exec(path)![1];
const byPart = <T>(files: Record<string, T>): Record<string, T> =>
    Object.fromEntries(
        Object.entries(files).map(([path, file]) => [folder(path), file]),
    );

const RECORDS = byPart(
    import.meta.glob<PartRecord>('../../../parts/*/part.json', {
        eager: true,
        import: 'default',
    }),
);
const ART = byPart(
    import.meta.glob<string>('../../../parts/*/art.svg', {
        eager: true,
        query: '?raw',
        import: 'default',
    }),
);
const MODELS = byPart(
    import.meta.glob<string>('../../../parts/*/model.design', {
        eager: true,
        query: '?raw',
        import: 'default',
    }),
);

/**
 * What each part is, by id: the breadboard's parts in the palette's order,
 * then the system's 3D parts (designs/system), "system:<name>", which have
 * no drawing -- what an Uno or a holder is built from.
 */
export const RECORDS_BY_ID: Record<string, PartRecord> = Object.fromEntries(
    Object.values(RECORDS)
        .sort((a, b) => (a.order ?? 1e9) - (b.order ?? 1e9))
        .map((record) => [record.id, record]),
);

/** The breadboard's parts, by id, in the palette's order. */
export const PARTS: Record<string, PartRecord> = Object.fromEntries(
    Object.entries(RECORDS_BY_ID).filter(([, record]) => record.real),
);

/** The fields of a record an admin may change on the Parts page. */
export const EDITABLE = [
    'use',
    'option',
    'ratings',
    'limits',
    'peaks',
    'variants',
] as const;

/**
 * A part's record as it is now: as kept with it, and over it each field an
 * admin changed (PartData), whole -- read when asked, so a change that comes
 * in is had at once.
 */
export const recordOf = (id: string): PartRecord | undefined => {
    const kept = RECORDS_BY_ID[id];
    const changed = edited.value.data?.[id];

    if (!kept || !changed) {
        return kept;
    }

    return {
        ...kept,
        ...Object.fromEntries(
            EDITABLE.filter((field) => field in changed).map((field) => [
                field,
                changed[field],
            ]),
        ),
    };
};

/** The variant a value is, by the word in it: "led blue" is blue. */
export const variantOf = (id: string, value: string) => {
    const variants = recordOf(id)?.variants ?? {};
    const word = Object.keys(variants).find((name) =>
        value.toLowerCase().includes(name.toLowerCase()),
    );

    return word ? variants[word] : undefined;
};

/**
 * What a part is rated for: its own lines, or another's it is the same as;
 * for a value of a variant, that variant's lines in place of its own.
 */
export const ratingsOf = (id: string, value = ''): Rating[] => {
    const record = recordOf(id);
    const own =
        (record?.ratingsOf
            ? recordOf(record.ratingsOf)?.ratings
            : record?.ratings) ?? [];
    const varied = variantOf(id, value)?.ratings ?? [];

    return own.map(
        (row) => varied.find((each) => each.label === row.label) ?? row,
    );
};

/** The others of a part's family, itself among them, by id with their types. */
export const familyOf = (id: string): { id: string; type: string }[] => {
    const family = PARTS[id]?.family;

    return family
        ? Object.values(PARTS)
              .filter((record) => record.family?.id === family.id)
              .map((record) => ({ id: record.id, type: record.family!.type }))
        : [];
};

/** Whether a part stands for its family where one of each is shown: the first of it. */
export const headsFamily = (id: string): boolean => {
    const family = familyOf(id);

    return !family.length || family[0].id === id;
};

/** The values a part comes in: its series written short ("4.7k"), or its list. */
export const choicesOf = (record: PartRecord): string[] | undefined => {
    const from = record.values ? readAmount(record.values.from) : null;
    const to = record.values ? readAmount(record.values.to) : null;

    return record.values && from !== null && to !== null
        ? seriesBetween(record.values.series, from, to).map(shortOf)
        : record.choices;
};

/** What a part's value is said as in words: "4.7 kΩ" for a resistor's "4.7k". */
const saidOf = (id: string, value: string): string => {
    const given = value || (PARTS[id]?.value ?? '');
    const unit = PARTS[id]?.unit;
    const amount = unit ? readAmount(given) : null;

    return amount !== null && unit ? writtenOf(amount, unit) : given;
};

/** A drawing or design's words filled from a part's value, and how it is marked. */
const filled = (template: string, id: string, value: string) => {
    const record = PARTS[id];
    const given = value || (record?.value ?? '');

    return filledArt(
        template.trim(),
        id,
        value,
        markingWords(record?.marking, record?.unit, given),
    ).replace(/\{\{\s*said\s*\}\}/g, saidOf(id, value));
};

/** The parts drawn as they look, as symbols on a board. */
export const BREADBOARD_PARTS: SymbolDef[] = Object.values(PARTS).map(
    (record) => ({
        ...record,
        choices: choicesOf(record),
        art: (value: string) => filled(ART[record.id] ?? '', record.id, value),
    }),
);

/** A part's 3D design as kept with it, for its value; none for one without. */
export const partModel = (id: string, value: string): string | null => {
    const template = MODELS[id];

    if (!template) {
        return null;
    }

    const source = filled(template, id, value);
    const colours = FILLS[id]?.(value);

    return colours ? painted(source, colours) : source;
};

const SCALE: Record<string, number> = {
    '': 1,
    m: 1e-3,
    u: 1e-6,
    µ: 1e-6,
    k: 1e3,
};

/**
 * What a part is rated to run at for its value: its record's limits, and
 * what the value says of itself -- "220 1W", "1/2W", "led red 30mA".
 */
export const limitsFor = (id: string, value: string): Limits | undefined => {
    const own = recordOf(id)?.limits;
    const varied = variantOf(id, value)?.limits;
    const limits = own || varied ? { ...own, ...varied } : undefined;
    const fraction = /(\d+)\s*\/\s*(\d+)\s*W\b/.exec(value);
    const watts = /(\d+(?:\.\d+)?\s*m?W)\b/.exec(value);
    const amps = /(\d+(?:\.\d+)?\s*[mµu]?A)\b/.exec(value);
    const said: Limits = {
        ...(fraction
            ? { power: `${Number(fraction[1]) / Number(fraction[2])}W` }
            : watts
              ? { power: watts[1].replace(/\s/g, '') }
              : {}),
        ...(amps ? { current: amps[1].replace(/\s/g, '') } : {}),
    };

    return limits || Object.keys(said).length
        ? { ...limits, ...said }
        : undefined;
};

/** A limit as a number, in amps, watts or volts: "20mA" is 0.02. */
export const amountOf = (written?: string): number | null => {
    const read = /^\s*(\d+(?:\.\d+)?)\s*([mµuk]?)[AWV]\s*$/.exec(written ?? '');

    return read ? Number(read[1]) * SCALE[read[2]] : null;
};

/** What an ordinary part of a schematic's kind is rated for: the first part drawn as it. */
export const ordinaryLimits = (kind: string): Limits | undefined => {
    const id = Object.values(PARTS).find(
        (record) => record.schematic === kind,
    )?.id;

    return id ? recordOf(id)?.limits : undefined;
};

/** The breadboard's parts that have a 3D design. */
export const MODELLED = Object.keys(PARTS).filter((id) => id in MODELS);

/**
 * How near its value a part is made, as a share: as its value says ("220
 * 1%"), else as its record does -- a resistor ±5%. Null for one not held to it.
 */
export const toleranceOf = (id: string, value: string): number | null => {
    const said = /(\d+(?:\.\d+)?)\s*%/.exec(value);
    const kept = /(\d+(?:\.\d+)?)\s*%/.exec(recordOf(id)?.tolerance ?? '');
    const share = said ?? kept;

    return share ? Number(share[1]) / 100 : null;
};

/** Whether a resistor is a close one, ±1% or nearer: five bands, a blue body. */
export const precise = (id: string, value: string): boolean =>
    (toleranceOf(id, value) ?? 1) <= 0.01;

/** A value of a part as it is marked on it -- its bands, code or print -- and how that reads. */
export const markedOf = (id: string, value: string): Marked | null => {
    const record = recordOf(id);

    if (!record?.marking) {
        return null;
    }

    const given = value || (record.value ?? '');
    const amount = record.unit ? readAmount(given) : null;

    return markedAs(
        record.marking.kind === 'bands' && precise(id, given)
            ? { ...record.marking, bands: 5 }
            : record.marking,
        given,
        record.unit ?? '',
        amount !== null && record.unit ? writtenOf(amount, record.unit) : given,
    );
};
