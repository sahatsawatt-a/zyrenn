import { drawnAlone, photoOf } from '@/lib/graphic/fabric';
import { cleanLayers, newPaint } from '@/lib/graphic/layers';
import type { Layer, Layers } from '@/lib/graphic/layers';
import { packOra, readOra } from '@/lib/graphic/ora';
import type { OraLayer } from '@/lib/graphic/ora';

// The layered file (.ora) in the browser: made from the photo as saved and
// its layers, each drawn alone at the same size; and opened again, as the
// photo and its layers to edit.

const pngOf = async (canvas: HTMLCanvasElement) => {
    const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/png'),
    );

    if (!blob) {
        throw new Error('The layered file couldn’t be made.');
    }

    return new Uint8Array(await blob.arrayBuffer());
};

const KIND_NAMES: Record<Layer['kind'], string> = {
    picture: 'Picture',
    paint: 'Paint',
    text: 'Words',
    shape: 'Shape',
};

/**
 * The layered file of a photo as saved: the photo developed at the size it
 * is saved (`photo`), what its mask hides seen through, each layer drawn
 * alone over it at the same size, and what they make together (`merged`).
 */
export const makeLayeredFile = async (
    photo: HTMLCanvasElement,
    layers: Layers,
    merged: HTMLCanvasElement,
): Promise<Blob> => {
    const scale = photo.width / layers.size.width;
    const drawn: OraLayer[] = [
        {
            name: 'Photo',
            png: await pngOf(await photoOf(photo, layers)),
            x: 0,
            y: 0,
            opacity: 1,
            hidden: false,
            blend: 'normal',
        },
    ];

    for (const layer of layers.items) {
        // How solid and how blended it is the file says, not its pixels
        const alone = await drawnAlone(
            { ...layer, opacity: 1, blend: 'normal' },
            layers.size,
            scale,
        );
        drawn.push({
            name: layer.name || KIND_NAMES[layer.kind],
            png: await pngOf(alone),
            x: 0,
            y: 0,
            opacity: layer.opacity,
            hidden: layer.hidden,
            blend: layer.blend,
        });
    }

    const small = Math.min(1, 256 / Math.max(merged.width, merged.height));
    const thumbnail = document.createElement('canvas');
    thumbnail.width = Math.max(1, Math.round(merged.width * small));
    thumbnail.height = Math.max(1, Math.round(merged.height * small));
    thumbnail
        .getContext('2d')!
        .drawImage(merged, 0, 0, thumbnail.width, thumbnail.height);

    const bytes = packOra({
        width: photo.width,
        height: photo.height,
        layers: drawn,
        merged: await pngOf(merged),
        thumbnail: await pngOf(thumbnail),
        document: { app: 'zyrenn', version: 1, layers },
    });

    return new Blob([bytes.slice().buffer], { type: 'image/openraster' });
};

/** A layer's PNG on a canvas as large as the picture, where the file puts it, held by the page. */
const placed = async (
    layer: OraLayer,
    width: number,
    height: number,
): Promise<string> => {
    const picture = await createImageBitmap(
        new Blob([layer.png.slice().buffer], { type: 'image/png' }),
    );
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    canvas.getContext('2d')!.drawImage(picture, layer.x, layer.y);
    picture.close();
    const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/png'),
    );

    return URL.createObjectURL(blob!);
};

/**
 * A layered file opened to edit: its bottom layer the photo, and the rest
 * its layers -- ours as they were made, when it was made here; paint layers
 * of each one's pixels, as GIMP or Krita left them, otherwise. Pictures are
 * held by the page (`blob:`) until the photo is saved.
 */
export const openLayeredFile = async (
    bytes: Uint8Array,
): Promise<{ photo: string; layers: Layers | undefined }> => {
    const ora = readOra(bytes);
    const [bottom, ...rest] = ora.layers;

    if (!bottom) {
        throw new Error('That layered picture has no layers.');
    }

    const width = ora.width || 1;
    const height = ora.height || 1;
    const photo = await placed(bottom, width, height);
    const size = { width, height };
    const ours = ora.document ? cleanLayers(ora.document.layers) : undefined;

    if (ours) {
        // What the photo's mask hid is already seen through in the file's photo
        const { photoMask: _drawn, ...layers } = ours;

        return { photo, layers: layers.items.length ? layers : undefined };
    }

    const items: Layer[] = [];

    for (const layer of rest) {
        items.push({
            ...newPaint(
                size,
                await placed(layer, width, height),
                size,
                items,
                layer.name,
            ),
            opacity: layer.opacity,
            hidden: layer.hidden,
            blend: layer.blend,
        });
    }

    return { photo, layers: items.length ? { size, items } : undefined };
};
