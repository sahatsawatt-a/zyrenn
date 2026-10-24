// The typefaces served with the app rather than from a font CDN (all under
// the SIL Open Font Licence): the handwritten ones -- Caveat and Permanent
// Marker for the Latin letters, Mali and Sriracha for the Thai ones they
// lack -- and those a deck is set in: Inter with Noto Sans Thai, Prompt
// (Latin and Thai of its own), Playfair Display with Noto Serif Thai.
//
// A canvas measures and draws with whatever font it has at the moment, and
// one that is still on its way is drawn in a stand-in -- wrapped wrongly,
// and never measured again. So a label in one of them waits until its
// family has come, fetched the first time one is drawn, and every board is
// drawn again once it has.
import caveatLatin400 from '@fontsource/caveat/files/caveat-latin-400-normal.woff2?url';
import caveatLatin700 from '@fontsource/caveat/files/caveat-latin-700-normal.woff2?url';
import caveatExt400 from '@fontsource/caveat/files/caveat-latin-ext-400-normal.woff2?url';
import caveatExt700 from '@fontsource/caveat/files/caveat-latin-ext-700-normal.woff2?url';
import interLatin400 from '@fontsource/inter/files/inter-latin-400-normal.woff2?url';
import interLatin600 from '@fontsource/inter/files/inter-latin-600-normal.woff2?url';
import interLatin700 from '@fontsource/inter/files/inter-latin-700-normal.woff2?url';
import maliThai400 from '@fontsource/mali/files/mali-thai-400-normal.woff2?url';
import maliThai700 from '@fontsource/mali/files/mali-thai-700-normal.woff2?url';
import notoSansThai400 from '@fontsource/noto-sans-thai/files/noto-sans-thai-thai-400-normal.woff2?url';
import notoSansThai700 from '@fontsource/noto-sans-thai/files/noto-sans-thai-thai-700-normal.woff2?url';
import notoSerifThai400 from '@fontsource/noto-serif-thai/files/noto-serif-thai-thai-400-normal.woff2?url';
import notoSerifThai700 from '@fontsource/noto-serif-thai/files/noto-serif-thai-thai-700-normal.woff2?url';
import markerLatin from '@fontsource/permanent-marker/files/permanent-marker-latin-400-normal.woff2?url';
import playfairLatin400 from '@fontsource/playfair-display/files/playfair-display-latin-400-normal.woff2?url';
import playfairLatin700 from '@fontsource/playfair-display/files/playfair-display-latin-700-normal.woff2?url';
import promptLatin400 from '@fontsource/prompt/files/prompt-latin-400-normal.woff2?url';
import promptLatin600 from '@fontsource/prompt/files/prompt-latin-600-normal.woff2?url';
import promptLatin700 from '@fontsource/prompt/files/prompt-latin-700-normal.woff2?url';
import promptThai400 from '@fontsource/prompt/files/prompt-thai-400-normal.woff2?url';
import promptThai600 from '@fontsource/prompt/files/prompt-thai-600-normal.woff2?url';
import promptThai700 from '@fontsource/prompt/files/prompt-thai-700-normal.woff2?url';
import srirachaThai from '@fontsource/sriracha/files/sriracha-thai-400-normal.woff2?url';
import Konva from 'konva';
import { reactive } from 'vue';
import { holdPrint } from '@/lib/printReady';
import type { FontFamily } from '../model/items';
import { HAND_FONTS, SERVED_FONTS } from '../model/items';
import { forgetLayouts } from './labels';

// The letters each file covers, as Fontsource splits them
const LATIN =
    'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';
const LATIN_EXT =
    'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF';
const THAI = 'U+02D7,U+0303,U+0331,U+0E01-0E5B,U+200C-200D,U+25CC';

/**
 * Where a font file is, on the page's own origin. The dev server writes the
 * files it serves as at its own address (http://0.0.0.0:5173/node_modules/...),
 * which only a browser on this machine reaches; the same path on the page's
 * origin is passed to it (docker/nginx/app.conf) for everyone else -- a phone,
 * and the browser that prints boards. A built app's are there already.
 */
const here = (url: string) => url.replace(/^https?:\/\/[^/]+(?=\/)/, '');

// For each typeface the app serves: family, weight, file, the letters it covers
const FILES: Partial<Record<FontFamily, [string, string, string, string][]>> = {
    hand: [
        ['Caveat', '400', caveatLatin400, LATIN],
        ['Caveat', '700', caveatLatin700, LATIN],
        ['Caveat', '400', caveatExt400, LATIN_EXT],
        ['Caveat', '700', caveatExt700, LATIN_EXT],
        ['Mali', '400', maliThai400, THAI],
        ['Mali', '700', maliThai700, THAI],
    ],
    marker: [
        ['Permanent Marker', '400', markerLatin, LATIN],
        ['Sriracha', '400', srirachaThai, THAI],
    ],
    modern: [
        ['Inter', '400', interLatin400, LATIN],
        ['Inter', '600', interLatin600, LATIN],
        ['Inter', '700', interLatin700, LATIN],
        ['Noto Sans Thai', '400', notoSansThai400, THAI],
        ['Noto Sans Thai', '700', notoSansThai700, THAI],
    ],
    display: [
        ['Prompt', '400', promptLatin400, LATIN],
        ['Prompt', '600', promptLatin600, LATIN],
        ['Prompt', '700', promptLatin700, LATIN],
        ['Prompt', '400', promptThai400, THAI],
        ['Prompt', '600', promptThai600, THAI],
        ['Prompt', '700', promptThai700, THAI],
    ],
    elegant: [
        ['Playfair Display', '400', playfairLatin400, LATIN],
        ['Playfair Display', '700', playfairLatin700, LATIN],
        ['Noto Serif Thai', '400', notoSerifThai400, THAI],
        ['Noto Serif Thai', '700', notoSerifThai700, THAI],
    ],
};

const canLoad = typeof document !== 'undefined' && 'fonts' in document;

// Said to the page once, so the label editor's own text box has them too
const faces = new Map<FontFamily, FontFace[]>(
    canLoad
        ? Object.entries(FILES).map(([family, files]) => [
              family as FontFamily,
              files.map(([name, weight, url, unicodeRange]) => {
                  const face = new FontFace(name, `url(${here(url)})`, {
                      weight,
                      unicodeRange,
                      display: 'swap',
                  });

                  document.fonts.add(face);

                  return face;
              }),
          ])
        : [],
);

/** The served typefaces that are here, so labels in them can be drawn. */
// (Asked of the browser each time a page starts: they are cached by then
// after the first, and come back at once)
const ready = reactive(new Set<FontFamily>(canLoad ? [] : SERVED_FONTS));
const loading = new Map<FontFamily, Promise<void>>();

/**
 * Fetch one served typeface, once: when it is in, laid-out labels are
 * forgotten and every board drawn again. A PDF or a picture of the board
 * waits for it.
 */
export const loadFont = (family: FontFamily): Promise<void> => {
    if (!SERVED_FONTS.includes(family) || ready.has(family)) {
        return Promise.resolve();
    }

    if (!loading.has(family)) {
        loading.set(
            family,
            (async () => {
                const release = holdPrint();

                try {
                    // (the Latin extras only come when a label has such letters)
                    await Promise.all(
                        (faces.get(family) ?? [])
                            .filter(
                                (_, at) => FILES[family]?.[at][3] !== LATIN_EXT,
                            )
                            .map((face) => face.load().catch(() => face)),
                    );
                } finally {
                    forgetLayouts();
                    ready.add(family);
                    Konva.stages.forEach((stage) => stage.batchDraw());
                    release();
                }
            })(),
        );
    }

    return loading.get(family)!;
};

/** The handwritten typefaces, both: for a board put in the hand-drawn look. */
export const loadHandFonts = (): Promise<void> =>
    Promise.all(HAND_FONTS.map(loadFont)).then(() => undefined);

/**
 * Whether words in this font can be drawn yet: at once in a font every
 * system has; in one the app serves once it has come -- asking for it if it
 * has not.
 */
export const fontReady = (family: FontFamily): boolean => {
    if (!SERVED_FONTS.includes(family) || ready.has(family)) {
        return true;
    }

    void loadFont(family);

    return false;
};
