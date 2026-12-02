import { flatten, loadPicture } from '@/lib/graphic/fabric';
import { pdfPageSize } from '@/lib/graphic/designs';
import type { Page, Size } from '@/lib/graphic/designs';
import { pdfOfJpegs } from '@/lib/graphic/pdf';
import type { PdfPage } from '@/lib/graphic/pdf';

// A design's pages drawn: the background alone (what the layers are worked
// on over, at the stage's size), or a whole page with its layers, at any
// scale -- for the list's picture, the pages strip, and what is exported.

/** A page's background: its colour, faded to another, its picture over all of it. */
export const backgroundOf = async (
    page: Page,
    size: Size,
    scale: number,
): Promise<HTMLCanvasElement> => {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(size.width * scale));
    canvas.height = Math.max(1, Math.round(size.height * scale));
    const context = canvas.getContext('2d')!;
    const { colour, fade, photo } = page.background;

    if (fade) {
        const gradient = context.createLinearGradient(0, 0, 0, canvas.height);
        gradient.addColorStop(0, colour);
        gradient.addColorStop(1, fade);
        context.fillStyle = gradient;
    } else {
        context.fillStyle = colour;
    }

    context.fillRect(0, 0, canvas.width, canvas.height);

    if (photo) {
        // Over all of it, cut at its edges as it must be
        const picture = await loadPicture(photo);
        const cover = Math.max(
            canvas.width / picture.naturalWidth,
            canvas.height / picture.naturalHeight,
        );
        const width = picture.naturalWidth * cover;
        const height = picture.naturalHeight * cover;
        context.drawImage(
            picture,
            (canvas.width - width) / 2,
            (canvas.height - height) / 2,
            width,
            height,
        );
    }

    return canvas;
};

/** A whole page, its layers on its background, `scale` of its own size. */
export const drawPage = async (
    page: Page,
    size: Size,
    scale: number,
): Promise<HTMLCanvasElement> =>
    flatten(await backgroundOf(page, size, scale), page.layers);

/** The scale a page is drawn at to be no larger than `side` either way. */
export const scaleFor = (size: Size, side: number) =>
    Math.min(1, side / Math.max(size.width, size.height));

export const blobOf = (
    canvas: HTMLCanvasElement,
    type: 'image/png' | 'image/jpeg',
    quality = 0.92,
) =>
    new Promise<Blob>((resolve, reject) =>
        canvas.toBlob(
            (blob) =>
                blob
                    ? resolve(blob)
                    : reject(new Error('It couldn’t be drawn.')),
            type,
            quality,
        ),
    );

/** Pages as a PDF, a page each at the shape of the design, drawn one after another. */
export const pdfOfPages = async (
    pages: Page[],
    size: Size,
    scale = 1,
): Promise<Blob> => {
    const drawn: PdfPage[] = [];

    for (const page of pages) {
        const canvas = await drawPage(page, size, scale);
        const jpeg = await blobOf(canvas, 'image/jpeg');
        drawn.push({
            jpeg: new Uint8Array(await jpeg.arrayBuffer()),
            width: canvas.width,
            height: canvas.height,
            points: pdfPageSize(size),
        });
    }

    return new Blob([pdfOfJpegs(drawn).slice().buffer], {
        type: 'application/pdf',
    });
};
