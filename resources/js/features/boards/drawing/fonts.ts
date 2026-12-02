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
import Konva from 'konva';
import { reactive } from 'vue';
import { holdPrint } from '@/lib/printReady';
import type { Typeface } from '../model/items';
import { HAND_FONTS, SERVED_FONTS, isOwnFont, ownFamily } from '../model/items';
import { forgetLayouts } from './labels';
import { ownFontFile } from './ownFonts';
import { loadServedFont } from '@/lib/servedFonts';
import type { ServedFont } from '@/lib/servedFonts';

/** The served typefaces that are here, so labels in them can be drawn. */
// (Asked of the browser each time a page starts: they are cached by then
// after the first, and come back at once)
const canLoad = typeof document !== 'undefined' && 'fonts' in document;
const ready = reactive(new Set<Typeface>(canLoad ? [] : SERVED_FONTS));
const loading = new Map<Typeface, Promise<void>>();

/** Whether words in it wait for it to come: a served font, or one's own. */
const fetched = (family: Typeface) =>
    isOwnFont(family) ? canLoad : SERVED_FONTS.includes(family);

/** One's own font (#211), said to the page and fetched; none if it can't be had. */
const loadOwn = async (family: Typeface & `font:${string}`) => {
    const file = ownFontFile(family.slice(5));
    // Said to cover every weight, so words asked for in 600 (a text
    // item's) are drawn as the file draws them, not made bolder still
    const face = new FontFace(ownFamily(family), `url(${file.url})`, {
        display: 'swap',
        weight: '100 900',
    });

    document.fonts.add(face);
    await face.load().catch(() => face);
};

/**
 * Fetch one served typeface, once: when it is in, laid-out labels are
 * forgotten and every board drawn again. A PDF or a picture of the board
 * waits for it.
 */
export const loadFont = (family: Typeface): Promise<void> => {
    if (!fetched(family) || ready.has(family)) {
        return Promise.resolve();
    }

    if (!loading.has(family)) {
        loading.set(
            family,
            (async () => {
                const release = holdPrint();

                try {
                    await (isOwnFont(family)
                        ? loadOwn(family)
                        : loadServedFont(family as ServedFont));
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
export const fontReady = (family: Typeface): boolean => {
    if (!fetched(family) || ready.has(family)) {
        return true;
    }

    void loadFont(family);

    return false;
};
