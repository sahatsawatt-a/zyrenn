// Fonts of one's own on a board (#211): font files kept in the Drive of the
// space the board is in, said to the page by the board's own page (and by
// the renderer's, with links it may follow), and each fetched the first time
// words in it are drawn. Words in one are written `font:<ref_id>`.
import { reactive } from 'vue';

/** A font file a board can write in: its Drive file, name and address. */
export type OwnFontFile = { ref_id: string; name: string; url: string };

const files = reactive(new Map<string, OwnFontFile>());

/** The fonts this page may use, as the server lists them. */
export const registerOwnFonts = (list: OwnFontFile[] | null | undefined) =>
    (list ?? []).forEach((file) => files.set(file.ref_id, file));

/** Every font of one's own known here, in name order, for the font picker. */
export const ownFonts = (): OwnFontFile[] =>
    [...files.values()].sort((a, b) => a.name.localeCompare(b.name));

/** The file behind `font:<ref_id>`; its Drive address when none was said. */
export const ownFontFile = (ref: string): OwnFontFile =>
    files.get(ref) ?? { ref_id: ref, name: 'Font', url: `/drive/files/${ref}` };

/** A font file's name for people: "Montserrat-Bold.ttf" as "Montserrat Bold". */
export const fontNameOf = (fileName: string) =>
    fileName
        .replace(/\.(ttf|otf|woff2?)$/i, '')
        .replace(/[-_]+/g, ' ')
        .replace(/([a-z])([A-Z])/g, '$1 $2')
        .trim() || 'Font';

/** The kinds of font file the Drive can keep for a board. */
export const FONT_FILE = /\.(ttf|otf|woff2?)$/i;
