// The breadboard parts as the app's admins changed them (#107; SystemParts
// .php): a part's 3D model or its drawing, kept in place of the one built
// here. What a part's value makes of it is put in by name, so what an admin
// keeps is a plain design or a plain picture: a model's parts called band_1
// to band_4 (a resistor), or chip, rim and body (an LED), take its colours;
// a drawing's {{band_1}} to {{band_4}}, {{colour}} and {{value}} are filled.
import type { SymbolDef } from '@/features/boards/circuit/symbols';
import { edited } from '@/features/designs/system/edited';
import { bandsOf, ohmsOf } from './bands';
import { markingWords } from './markings';
import type { Marking } from './markings';
import { ledColour } from './parts';

/** What a part's value makes of it, by name. */
export const FILLS: Record<string, (value: string) => Record<string, string>> =
    {
        bb_resistor: (value) =>
            Object.fromEntries(
                bandsOf(ohmsOf(value || '220')).map((colour, at) => [
                    `band_${at + 1}`,
                    colour,
                ]),
            ),
        bb_led: (value) => {
            const colour = ledColour(value || 'red');

            // Its epoxy is the colour, see-through
            return {
                colour,
                chip: colour,
                rim: `${colour}a6`,
                body: `${colour}a6`,
            };
        },
    };

/** The names a part's value fills, for whoever changes it. */
export const filledNames = (symbol: string): string[] =>
    Object.keys(FILLS[symbol]?.('') ?? {});

const COLOUR = /\bcolor\s+#[0-9a-fA-F]{3,8}\b/;

/**
 * A design's text with its named parts in the colours given: the colour a
 * line has is changed, or one is put on a line without.
 */
export const painted = (
    source: string,
    colours: Record<string, string>,
): string =>
    source
        .split('\n')
        .map((line) => {
            const name = /^\s*([A-Za-z_]\w*)\s*:/.exec(line)?.[1];
            const colour = name ? colours[name] : undefined;

            if (!colour) {
                return line;
            }

            return COLOUR.test(line)
                ? line.replace(COLOUR, `color ${colour}`)
                : `${line} color ${colour}`;
        })
        .join('\n');

/** A part's own model as an admin changed it, for its value; null if unchanged. */
export const editedModel = (
    symbol: string,
    value: string,
    // As built, for its first line: a value's words ("A 220 Ω resistor")
    built: string | null,
): string | null => {
    const own = edited.value.designs[`model:${symbol}`];
    const fill = FILLS[symbol];

    if (!own) {
        return null;
    }

    if (!fill) {
        return own.source;
    }

    const lines = painted(own.source, fill(value)).split('\n');
    const said = built?.split('\n')[0];

    // What it is, said for its value as the built one says it
    if (said?.startsWith('//') && lines[0]?.trim().startsWith('//')) {
        lines[0] = said;
    }

    return lines.join('\n');
};

/** A drawing's words filled from a part's value (and how it is marked, `more`). */
export const filledArt = (
    svg: string,
    symbol: string,
    value: string,
    more: Record<string, string> = {},
) => {
    const words: Record<string, string> = {
        value,
        ...more,
        ...FILLS[symbol]?.(value),
    };

    return svg.replace(/\{\{\s*([a-z_0-9]+)\s*\}\}/g, (whole, name: string) =>
        name in words
            ? words[name].replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)
            : whole,
    );
};

/** A part's drawing for its value: as an admin changed it, else as built. */
export const artOf = (symbol: SymbolDef, value: string): string => {
    const own = edited.value.art[symbol.id];

    // A part's own record says how its value is marked: its code, its print
    const marked = symbol as SymbolDef & { marking?: Marking };

    return own
        ? filledArt(
              own,
              symbol.id,
              value,
              markingWords(
                  marked.marking,
                  symbol.unit,
                  value || (symbol.value ?? ''),
              ),
          )
        : (symbol.art?.(value) ?? '');
};

// A value each part is drawn at to find where its value shows: one whose
// colours are all different, and none of them anywhere else in the drawing
const SAMPLE: Record<string, string> = { bb_resistor: '4.7k', bb_led: 'red' };

/**
 * A part's drawing as built, with what its value fills written as words --
 * {{band_1}}, {{colour}} -- for an admin to start from: filled again with
 * any value, it is the drawing as built for that value.
 */
export const templateArt = (symbol: SymbolDef): string => {
    const value = SAMPLE[symbol.id] ?? symbol.value ?? '';
    let svg = symbol.art?.(value) ?? '';

    for (const [name, colour] of Object.entries(
        FILLS[symbol.id]?.(value) ?? {},
    )) {
        svg = svg.replaceAll(`"${colour}"`, `"{{${name}}}"`);
    }

    return svg;
};

/** The words a part's drawing, as built, has filled from its value. */
export const artWords = (symbol: SymbolDef): string[] => [
    'value',
    ...[...templateArt(symbol).matchAll(/\{\{([a-z_0-9]+)\}\}/g)]
        .map((match) => match[1])
        .filter((name, at, all) => all.indexOf(name) === at),
];
