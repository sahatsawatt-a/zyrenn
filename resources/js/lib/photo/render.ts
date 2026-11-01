// The edited photo drawn and saved: its size, the canvas it is drawn on,
// the shape cut out of it and the file it is kept as.

import type { PhotoEdit, Shape, Size } from './edit';
import { pictureFrame, turnedSize, WHOLE } from './edit';
import { drawMarks, markUnit, withKey } from './marks';
import { adjustPixels, hidePixels } from './pixels';

/** The sizes offered to save at, by their longest side. */
export const SAVE_SIZES: { value: number; label: string }[] = [
    { value: 0, label: 'Full size' },
    { value: 2560, label: 'Large' },
    { value: 1600, label: 'Medium' },
    { value: 1024, label: 'Small' },
];

/** The size the edited picture comes out at, in pixels. */
export const outputSize = (size: Size, edit: PhotoEdit, scale = 1): Size => {
    const turned = turnedSize(size, edit.rotate);

    return {
        width: Math.max(1, Math.round(edit.crop.width * turned.width * scale)),
        height: Math.max(
            1,
            Math.round(edit.crop.height * turned.height * scale),
        ),
    };
};

/**
 * How much larger a picture straightened by `angle` degrees has to be drawn
 * for it to still fill its own frame, with no empty corner.
 */
export const straightenScale = (size: Size, angle: number) => {
    const turnBy = (Math.abs(angle) * Math.PI) / 180;
    const cos = Math.cos(turnBy);
    const sin = Math.sin(turnBy);

    return Math.max(
        cos + (size.height / size.width) * sin,
        cos + (size.width / size.height) * sin,
    );
};

/**
 * The picture turned, flipped and cropped onto a canvas, at `scale` of its
 * own pixels. `whole` leaves the crop out, for showing the crop box over it.
 */
export const drawPhoto = (
    image: CanvasImageSource,
    size: Size,
    edit: PhotoEdit,
    { scale = 1, whole = false }: { scale?: number; whole?: boolean } = {},
): HTMLCanvasElement => {
    const turned = turnedSize(size, edit.rotate);
    const crop = whole ? WHOLE : edit.crop;
    const out = outputSize(size, { ...edit, crop }, scale);
    const canvas = document.createElement('canvas');
    canvas.width = out.width;
    canvas.height = out.height;

    const context = canvas.getContext('2d')!;
    context.imageSmoothingQuality = 'high';
    context.scale(scale, scale);
    // Last first: the image is turned, then flipped, then straightened, then
    // cut to the crop
    context.translate(-crop.x * turned.width, -crop.y * turned.height);

    if (edit.angle) {
        const grow = straightenScale(turned, edit.angle);
        context.translate(turned.width / 2, turned.height / 2);
        context.rotate((edit.angle * Math.PI) / 180);
        context.scale(grow, grow);
        context.translate(-turned.width / 2, -turned.height / 2);
    }

    if (edit.flipX) {
        context.translate(turned.width, 0);
        context.scale(-1, 1);
    }

    if (edit.flipY) {
        context.translate(0, turned.height);
        context.scale(1, -1);
    }

    context.translate(turned.width / 2, turned.height / 2);
    context.rotate((edit.rotate * Math.PI) / 180);
    context.drawImage(
        image,
        -size.width / 2,
        -size.height / 2,
        size.width,
        size.height,
    );

    return canvas;
};

/** Browsers on phones refuse canvases much past this many pixels. */
const MOST_PIXELS = 16_777_216;

/** What an edited picture is saved as: PNG keeps a see-through background. */
export const outputType = (
    mime: string | null | undefined,
    shape: Shape = 'rect',
) =>
    mime === 'image/webp'
        ? 'image/webp'
        : mime === 'image/jpeg' && shape === 'rect'
          ? 'image/jpeg'
          : 'image/png';

/** A rounded crop's corners, as a share of its shorter side. */
export const ROUNDING = 0.08;

/** Everything outside the shape made see-through. */
const cutShape = (canvas: HTMLCanvasElement, shape: Shape) => {
    if (shape === 'rect') {
        return;
    }

    const context = canvas.getContext('2d')!;
    const { width, height } = canvas;
    context.save();
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.globalCompositeOperation = 'destination-in';
    context.beginPath();

    if (shape === 'circle') {
        context.ellipse(
            width / 2,
            height / 2,
            width / 2,
            height / 2,
            0,
            0,
            Math.PI * 2,
        );
    } else {
        context.roundRect(
            0,
            0,
            width,
            height,
            Math.min(width, height) * ROUNDING,
        );
    }

    context.fill();
    context.restore();
};

/**
 * How large the edited picture is saved, against its own pixels: smaller
 * when a size to save at is chosen (never larger), or past what a phone's
 * browser will draw; a drawing (SVG) has no pixels of its own, so it is drawn
 * large enough to stay sharp.
 */
export const saveScale = (
    size: Size,
    edit: PhotoEdit,
    mime: string | null | undefined,
) => {
    const full = outputSize(size, edit);
    const longest = Math.max(full.width, full.height);

    return Math.min(
        mime === 'image/svg+xml' ? Math.max(1, 2000 / longest) : 1,
        Math.sqrt(MOST_PIXELS / (full.width * full.height)),
        edit.maxSide ? Math.min(1, edit.maxSide / longest) : Infinity,
    );
};

/** The edited picture, ready to keep. */
export const renderPhoto = async (
    image: CanvasImageSource,
    size: Size,
    edit: PhotoEdit,
    mime: string | null | undefined,
): Promise<{ blob: Blob; width: number; height: number }> => {
    const scale = saveScale(size, edit, mime);
    const canvas = drawPhoto(image, size, edit, { scale });
    const context = canvas.getContext('2d')!;
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    const frame = pictureFrame(size, edit, scale);
    hidePixels(pixels, edit.hidden, frame);
    adjustPixels(pixels, edit);
    context.putImageData(pixels, 0, 0);
    const unit = markUnit(canvas, edit.markSize);
    drawMarks(context, edit.marks, frame, unit);
    cutShape(canvas, edit.shape);
    const kept = withKey(canvas, edit, unit);

    const type = outputType(mime, edit.shape);
    const blob = await new Promise<Blob | null>((resolve) =>
        kept.toBlob(resolve, type, 0.92),
    );

    if (!blob) {
        throw new Error('The picture couldn’t be made.');
    }

    return { blob, width: kept.width, height: kept.height };
};
