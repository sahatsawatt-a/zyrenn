// Words as outlines (#210): what a board's words look like, read from the
// font files themselves with opentype.js, so they can become shapes or go
// into an SVG that needs no font. Each served typeface's WOFF files (WOFF2 it
// can't read) for Latin and Thai, at the weights the board writes in; Arial,
// Times New Roman and Courier New -- the computer's own, with no file to
// read -- through Arimo, Tinos and Cousine, drawn to the same measure. Only
// fetched when words are outlined.
import { onThisPage } from '@/lib/onThisPage';
import type { Segment } from '../pen/pathData';
import { mapPoints, pathString, transformPath } from '../pen/pathData';
import { parseTransform } from '../pen/svgShapes';
import { ownFontFile } from './ownFonts';

type Command =
    | { type: 'M' | 'L'; x: number; y: number }
    | { type: 'Q'; x1: number; y1: number; x: number; y: number }
    | {
          type: 'C';
          x1: number;
          y1: number;
          x2: number;
          y2: number;
          x: number;
          y: number;
      }
    | { type: 'Z' };

type Font = {
    unitsPerEm: number;
    ascender: number;
    descender: number;
    charToGlyphIndex: (char: string) => number;
    getPath: (
        text: string,
        x: number,
        y: number,
        size: number,
    ) => { commands: Command[] };
    getAdvanceWidth: (text: string, size: number) => number;
};

// Every file there is to read, by its path; each fetched when first wanted
const FILES = import.meta.glob<string>(
    '/node_modules/@fontsource/{arimo,tinos,cousine,caveat,mali,permanent-marker,sriracha,inter,noto-sans-thai,prompt,playfair-display,noto-serif-thai}/files/*-{latin,thai}-{400,600,700}-{normal,italic}.woff',
    { query: '?url', import: 'default' },
);

/** A family as the board names it, and the package whose files draw it. */
const PACKAGES: Record<string, string> = {
    arial: 'arimo',
    'sans-serif': 'arimo',
    'times new roman': 'tinos',
    serif: 'tinos',
    'courier new': 'cousine',
    monospace: 'cousine',
    caveat: 'caveat',
    mali: 'mali',
    'permanent marker': 'permanent-marker',
    sriracha: 'sriracha',
    inter: 'inter',
    'noto sans thai': 'noto-sans-thai',
    prompt: 'prompt',
    'playfair display': 'playfair-display',
    'noto serif thai': 'noto-serif-thai',
};

const THAI = /[฀-๿]/;

/**
 * Families the computer draws in italic letters of their own; the served
 * ones are only ever upright on the page, so their italic is the upright
 * letters leant, as the browser leans them -- and so are their outlines.
 */
const OWN_ITALIC = new Set(['arimo', 'tinos', 'cousine']);

/** How far a browser leans upright letters for italic: a quarter across per height. */
const LEAN = 0.25;

const fonts = new Map<string, Promise<Font | null>>();

/** A font file read, once: a served one by its path, or one at an address. */
const read = (
    key: string,
    address: () => Promise<string>,
): Promise<Font | null> => {
    let font = fonts.get(key);

    if (!font) {
        font = (async () => {
            const [{ parse }, url] = await Promise.all([
                import('opentype.js') as Promise<{
                    parse: (bytes: ArrayBuffer) => Font;
                }>,
                address(),
            ]);
            const response = await fetch(onThisPage(url));

            return response.ok ? parse(await response.arrayBuffer()) : null;
        })().catch(() => null);
        fonts.set(key, font);
    }

    return font;
};

/** The weights the files come in, nearest first to the one asked for. */
const weightsNear = (weight: number) =>
    [400, 600, 700].sort((a, b) => Math.abs(a - weight) - Math.abs(b - weight));

type Face = { font: Font; leans: boolean };

/**
 * The font a letter is drawn in: the first family in the list with a file
 * for its script, at the nearest weight, italic when asked and there is one
 * (else upright, leant by hand). Null when none has it.
 */
async function faceFor(
    families: string[],
    letter: string,
    weight: number,
    italic: boolean,
): Promise<Face | null> {
    const script = THAI.test(letter) ? 'thai' : 'latin';

    for (const family of families) {
        // A font of one's own (#211), at its Drive address; one opentype.js
        // can't read (WOFF2) has nothing to give. Upright, leant as the
        // browser leans it.
        if (family.startsWith('zf-')) {
            const file = ownFontFile(family.slice(3));
            const font = await read(file.url, async () => file.url);

            if (font && font.charToGlyphIndex(letter) > 0) {
                return { font, leans: italic };
            }

            continue;
        }

        const pack = PACKAGES[family.toLowerCase()];

        if (!pack) {
            continue;
        }

        for (const near of weightsNear(weight)) {
            const styles =
                italic && OWN_ITALIC.has(pack)
                    ? ['italic', 'normal']
                    : ['normal'];

            for (const style of styles) {
                const path = `/node_modules/@fontsource/${pack}/files/${pack}-${script}-${near}-${style}.woff`;

                if (!FILES[path]) {
                    continue;
                }

                const font = await read(path, FILES[path]);

                if (font && font.charToGlyphIndex(letter) > 0) {
                    return { font, leans: italic && style === 'normal' };
                }
            }
        }
    }

    return null;
}

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

export type Wording = {
    /** Families in order, as CSS writes a list. */
    families: string[];
    size: number;
    weight: number;
    italic: boolean;
    /** Room after each letter. */
    spacing: number;
};

/** A CSS font-family list as names. */
export const familiesOf = (list: string): string[] =>
    list
        .split(',')
        .map((name) => name.trim().replace(/^["']|["']$/g, ''))
        .filter(Boolean);

/**
 * Words' outlines on a baseline at 0, starting at 0, and how far they run:
 * letters in a run of one font shaped together (kerned, Thai marks placed),
 * a run broken where the font changes or letters are spaced apart.
 */
export async function outlineWords(
    text: string,
    wording: Wording,
): Promise<{ segments: Segment[]; advance: number; em: Font | null }> {
    const letters = Array.from(graphemes.segment(text), (part) => part.segment);
    const faces = await Promise.all(
        letters.map((letter) =>
            /\s/.test(letter)
                ? Promise.resolve(null)
                : faceFor(
                      wording.families,
                      letter,
                      wording.weight,
                      wording.italic,
                  ),
        ),
    );
    // A space is drawn in the font about it
    const fallback = faces.find(Boolean) ?? null;
    const segments: Segment[] = [];
    let x = 0;
    let at = 0;

    while (at < letters.length) {
        const face = faces[at] ?? fallback;
        let run = letters[at];
        let next = at + 1;

        // Together while the font is the same and nothing is spaced apart
        while (
            !wording.spacing &&
            next < letters.length &&
            (faces[next] ?? fallback) === face
        ) {
            run += letters[next];
            next++;
        }

        if (face) {
            const drawn = face.font
                .getPath(run, 0, 0, wording.size)
                .commands.map((command) => command as Segment);
            // Leant by hand where the letters are upright
            const placed = mapPoints(drawn, (px, py) => ({
                x: px + x - (face.leans ? py * LEAN : 0),
                y: py,
            }));

            segments.push(...placed);
            x += face.font.getAdvanceWidth(run, wording.size);
        } else {
            x += wording.size * 0.5 * (next - at);
        }

        x += wording.spacing * (next - at);
        at = next;
    }

    return { segments, advance: x, em: fallback?.font ?? null };
}

/**
 * How far below the y a canvas writes words at their baseline is, for the
 * baseline it was told: the middle of the em square, its top, its foot.
 */
const baselineShift = (font: Font | null, size: number, baseline: string) => {
    if (!font) {
        return 0;
    }

    const span = font.ascender - font.descender || font.unitsPerEm;
    const above = (font.ascender / span) * size;
    const below = (-font.descender / span) * size;

    switch (baseline) {
        case 'central':
        case 'middle':
            return (above - below) / 2;
        case 'hanging':
        case 'text-before-edge':
            return above;
        case 'text-after-edge':
            return -below;
        default:
            return 0;
    }
};

const SVG = 'http://www.w3.org/2000/svg';

/** What a <text> keeps when it becomes a <path>. */
const KEPT = [
    'fill',
    'fill-opacity',
    'stroke',
    'stroke-opacity',
    'stroke-width',
    'opacity',
    'filter',
    'style',
    'clip-path',
];

/**
 * Every <text> in an SVG made a <path> of its letters' outlines, where it
 * was and as it was coloured; a fade on it is given its transform, since
 * the path's points are written already moved. Answers how many.
 */
export async function textsToPaths(svg: Element): Promise<number> {
    const texts = [...svg.getElementsByTagNameNS(SVG, 'text')];
    const defs = svg.getElementsByTagNameNS(SVG, 'defs')[0] ?? null;
    let made = 0;

    for (const text of texts) {
        const words = text.textContent ?? '';
        const size = parseFloat(text.getAttribute('font-size') ?? '16') || 16;
        const weightSaid = text.getAttribute('font-weight') ?? '400';
        const weight =
            weightSaid === 'bold' ? 700 : parseInt(weightSaid, 10) || 400;
        const { segments, advance, em } = await outlineWords(words, {
            families: familiesOf(text.getAttribute('font-family') ?? 'Arial'),
            size,
            weight,
            italic: /italic|oblique/.test(
                text.getAttribute('font-style') ?? '',
            ),
            spacing:
                parseFloat(text.getAttribute('letter-spacing') ?? '0') || 0,
        });

        if (!segments.length) {
            text.remove();
            continue;
        }

        const anchor = text.getAttribute('text-anchor');
        const x =
            parseFloat(text.getAttribute('x') ?? '0') -
            (anchor === 'middle'
                ? advance / 2
                : anchor === 'end'
                  ? advance
                  : 0);
        const y =
            parseFloat(text.getAttribute('y') ?? '0') +
            baselineShift(
                em,
                size,
                text.getAttribute('dominant-baseline') ?? 'alphabetic',
            );
        const place = parseTransform(text.getAttribute('transform'));
        const placed = transformPath(
            mapPoints(segments, (px, py) => ({ x: px + x, y: py + y })),
            place,
        );
        const path = svg.ownerDocument.createElementNS(SVG, 'path');

        path.setAttribute('d', pathString(placed));
        // Said to be words, for whoever takes them as shapes
        path.setAttribute('data-words', '');

        for (const name of KEPT) {
            const value = text.getAttribute(name);

            if (value !== null) {
                path.setAttribute(name, value);
            }
        }

        // A fade was in the words' own units; the path's are the page's
        const fade = /^url\(#(.+)\)$/.exec(
            path.getAttribute('fill') ?? '',
        )?.[1];
        const found =
            fade && defs ? defs.querySelector(`[id="${fade}"]`) : null;

        if (found && text.hasAttribute('transform')) {
            const copy = found.cloneNode(true) as Element;
            const id = `${fade}-placed-${made}`;

            copy.setAttribute('id', id);
            copy.setAttribute(
                'gradientTransform',
                `${text.getAttribute('transform')} ${found.getAttribute('gradientTransform') ?? ''}`.trim(),
            );
            defs!.appendChild(copy);
            path.setAttribute('fill', `url(#${id})`);
        }

        text.replaceWith(path);
        made++;
    }

    return made;
}
