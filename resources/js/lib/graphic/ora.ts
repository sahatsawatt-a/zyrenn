import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import type { Zippable } from 'fflate';
import { BLENDS } from './layers';
import type { Blend } from './layers';

// The layered file kept beside an edited photo: OpenRaster (.ora), which
// GIMP, Krita and MyPaint open -- a zip of a PNG for each layer, the stack
// that says their order, how solid and how blended each is, and the picture
// they make together. Our own layers go in it too (document.json), so the
// editor opens it again with words still words and shapes still shapes.

export interface OraLayer {
    name: string;
    png: Uint8Array;
    /** Where its top left corner is on the picture. */
    x: number;
    y: number;
    opacity: number;
    hidden: boolean;
    blend: Blend;
}

/** What only this app reads in the file. */
export interface OraDocument {
    app: 'zyrenn';
    version: 1;
    /** The layers as the editor keeps them (lib/graphic/layers.ts). */
    layers: unknown;
}

export interface Ora {
    width: number;
    height: number;
    /** Bottom first. */
    layers: OraLayer[];
    merged: Uint8Array | null;
    document: OraDocument | null;
}

const MIME = 'image/openraster';

const escape = (value: string) =>
    value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

const unescape = (value: string) =>
    value
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&');

const opOf = (blend: Blend) =>
    blend === 'normal' ? 'svg:src-over' : `svg:${blend}`;

const blendOf = (op: string | undefined): Blend => {
    const name = (op ?? '').replace(/^svg:/, '');

    return BLENDS.some((each) => each.id === name) ? (name as Blend) : 'normal';
};

/** The file's bytes, from its layers (bottom first), the picture they make, and a small one. */
export const packOra = (made: {
    width: number;
    height: number;
    layers: OraLayer[];
    merged: Uint8Array;
    thumbnail: Uint8Array;
    document: OraDocument;
}): Uint8Array => {
    const files: Zippable = {
        // First and not squeezed, so a reader knows it from its first bytes
        mimetype: [strToU8(MIME), { level: 0 }],
    };
    // The stack lists the top layer first
    const tags = made.layers
        .map((layer, n) => ({ layer, src: `data/layer${n}.png` }))
        .reverse()
        .map(
            ({ layer, src }) =>
                `    <layer name="${escape(layer.name)}" src="${src}" x="${Math.round(layer.x)}" y="${Math.round(layer.y)}" opacity="${layer.opacity.toFixed(3)}" visibility="${layer.hidden ? 'hidden' : 'visible'}" composite-op="${opOf(layer.blend)}"/>`,
        );

    files['stack.xml'] = strToU8(
        [
            "<?xml version='1.0' encoding='UTF-8'?>",
            `<image version="0.0.5" w="${made.width}" h="${made.height}" xres="72" yres="72">`,
            '  <stack>',
            ...tags,
            '  </stack>',
            '</image>',
            '',
        ].join('\n'),
    );
    // PNGs are squeezed already
    made.layers.forEach((layer, n) => {
        files[`data/layer${n}.png`] = [layer.png, { level: 0 }];
    });
    files['mergedimage.png'] = [made.merged, { level: 0 }];
    files['Thumbnails/thumbnail.png'] = [made.thumbnail, { level: 0 }];
    files['document.json'] = strToU8(JSON.stringify(made.document));

    return zipSync(files);
};

const attributes = (tag: string) => {
    const found: Record<string, string> = {};

    for (const match of tag.matchAll(
        /([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g,
    )) {
        found[match[1]] = unescape(match[2] ?? match[3] ?? '');
    }

    return found;
};

/**
 * An OpenRaster file read: its size, its layers bottom first (those in
 * groups too, in their places), and ours when it was made here. Throws
 * when it isn't one.
 */
export const readOra = (bytes: Uint8Array): Ora => {
    let files: Record<string, Uint8Array>;

    try {
        files = unzipSync(bytes);
    } catch {
        throw new Error('That isn’t a layered picture (.ora).');
    }

    const stack = files['stack.xml'];

    if (!stack) {
        throw new Error('That isn’t a layered picture (.ora).');
    }

    const xml = strFromU8(stack);
    const image = attributes(xml.match(/<image\b[^>]*>/)?.[0] ?? '');
    const layers: OraLayer[] = [];

    for (const tag of xml.match(/<layer\b[^>]*>/g) ?? []) {
        const read = attributes(tag);
        const png = files[read.src ?? ''];

        if (!png) {
            continue;
        }

        const opacity = Number.parseFloat(read.opacity ?? '1');
        layers.push({
            name: read.name ?? 'Layer',
            png,
            x: Number.parseFloat(read.x ?? '0') || 0,
            y: Number.parseFloat(read.y ?? '0') || 0,
            opacity: Number.isFinite(opacity)
                ? Math.min(1, Math.max(0, opacity))
                : 1,
            hidden: read.visibility === 'hidden',
            blend: blendOf(read['composite-op']),
        });
    }

    let document: OraDocument | null = null;

    try {
        const kept = files['document.json']
            ? (JSON.parse(strFromU8(files['document.json'])) as OraDocument)
            : null;
        document = kept?.app === 'zyrenn' ? kept : null;
    } catch {
        document = null;
    }

    return {
        width: Number.parseInt(image.w ?? '0', 10) || 0,
        height: Number.parseInt(image.h ?? '0', 10) || 0,
        layers: layers.reverse(),
        merged: files['mergedimage.png'] ?? null,
        document,
    };
};
