import { shallowReactive } from 'vue';
import { driveRefOf } from '@/lib/drive';

// A note's Drive pictures, as its page shows them: from a small copy rather
// than the photo a phone took, each in the room the server says it needs.

/** Drive pictures' sizes in pixels, by ref_id, as the server tells them (PictureSizes). */
export type PictureSizes = Record<string, [number, number]>;

// Told by the note's page, and by each synced block's words as they come
const sizes = shallowReactive(new Map<string, [number, number]>());

export const knowPictures = (told?: PictureSizes | null): void => {
    for (const [ref, size] of Object.entries(told ?? {})) {
        sizes.set(ref, size);
    }
};

// Through a note's public link, its files are at the link's own address
// (Note::sharedContent)
const refOf = (src: string): string | null =>
    driveRefOf(src) ??
    src.match(
        /^\/shared\/notes\/[^/]+\/files\/([A-Za-z0-9]+)(?:[?#]|$)/,
    )?.[1] ??
    null;

/** How large a picture is, when it is a Drive one whose size is known. */
export const pictureSize = (src: string): [number, number] | null =>
    sizes.get(refOf(src) ?? '') ?? null;

/**
 * Where a note's page gets a picture: a Drive one's small copy (?as=page,
 * Thumbnails::PAGE), or the picture itself while that is made. Any other is
 * as it is. Opened full size, edited or printed, it is the original.
 */
export const pageSource = (src: string): string => {
    // Only the file's own address: not /drive/files/x/original
    if (
        !refOf(src) ||
        !/\/files\/[A-Za-z0-9]+(?:\?|$)/.test(src) ||
        src.includes('#')
    ) {
        return src;
    }

    return `${src}${src.includes('?') ? '&' : '?'}as=page`;
};
