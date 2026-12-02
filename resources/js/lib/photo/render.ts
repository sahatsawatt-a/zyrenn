// The edited photo drawn and saved: its size, the canvas it is drawn on,
// the shape cut out of it and the file it is kept as.

import type { PhotoEdit, Shape, Size } from './edit';
import { pictureFrame, turnedSize, WHOLE } from './edit';
import type { ExportFormat } from './expert';
import { PLAIN_QUALITY } from './expert';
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

/**
 * What an edited picture is saved as: the type chosen, or else its own. PNG
 * keeps a see-through background and so does WebP, but a JPEG can't, so a
 * shape cut out of the picture makes a chosen JPEG a PNG.
 */
/**
 * The shape the saved picture is cut to, as its file type sees it: a photo
 * with part of it hidden (its layers' photo mask) is cut too, so it is seen
 * through there rather than a JPEG's black.
 */
export const cutTo = (edit: PhotoEdit): Shape =>
    edit.layers?.photoMask && edit.shape === 'rect' ? 'rounded' : edit.shape;

export const outputType = (
    mime: string | null | undefined,
    shape: Shape = 'rect',
    format: ExportFormat = 'original',
) => {
    if (format === 'png' || format === 'webp') {
        return `image/${format}`;
    }

    const jpeg = format === 'jpeg' || mime === 'image/jpeg';

    return format === 'original' && mime === 'image/webp'
        ? 'image/webp'
        : jpeg && shape === 'rect'
          ? 'image/jpeg'
          : 'image/png';
};

/** Whether this browser can write a type: Safari, for one, writes PNG when asked for WebP. */
export const canWrite = (type: string) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;

    return canvas.toDataURL(type).startsWith(`data:${type}`);
};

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

/**
 * The photo as its edit makes it -- cropped, turned, hidden, lightened,
 * marked, cut to its shape, its key beside it -- at `scale` of its own
 * pixels: what is saved, and what layers are laid on (lib/graphic).
 */
export const developPhoto = async (
    image: CanvasImageSource,
    size: Size,
    edit: PhotoEdit,
    scale: number,
): Promise<HTMLCanvasElement> => {
    // Noise and sharpening hold a large picture up for seconds: a moment first
    // for the page to show that it is saving
    if (edit.expert?.noise || edit.expert?.sharpen) {
        await new Promise((resolve) => setTimeout(resolve, 50));
    }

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

    return withKey(canvas, edit, unit);
};

/** A finished picture as the file its edit asks for. */
export const writePicture = async (
    canvas: HTMLCanvasElement,
    edit: PhotoEdit,
    mime: string | null | undefined,
): Promise<{ blob: Blob; width: number; height: number }> => {
    const blob = await writeFile(canvas, edit, mime);

    if (!blob) {
        throw new Error('The picture couldn’t be made.');
    }

    return { blob, width: canvas.width, height: canvas.height };
};

/** The edited picture, ready to keep. */
export const renderPhoto = async (
    image: CanvasImageSource,
    size: Size,
    edit: PhotoEdit,
    mime: string | null | undefined,
): Promise<{ blob: Blob; width: number; height: number }> =>
    writePicture(
        await developPhoto(image, size, edit, saveScale(size, edit, mime)),
        edit,
        mime,
    );

/**
 * A canvas as the file an edit asks for. A JPEG has no see-through, and would
 * show a see-through picture's background black, so one made from any other
 * type is laid on white first.
 */
const writeFile = (
    canvas: HTMLCanvasElement,
    edit: PhotoEdit,
    mime: string | null | undefined,
) => {
    const type = outputType(mime, cutTo(edit), edit.expert?.format);
    let written = canvas;

    if (type === 'image/jpeg' && mime !== 'image/jpeg') {
        written = document.createElement('canvas');
        written.width = canvas.width;
        written.height = canvas.height;
        const context = written.getContext('2d')!;
        context.fillStyle = 'white';
        context.fillRect(0, 0, written.width, written.height);
        context.drawImage(canvas, 0, 0);
    }

    return new Promise<Blob | null>((resolve) =>
        written.toBlob(
            resolve,
            type,
            (edit.expert?.quality ?? PLAIN_QUALITY) / 100,
        ),
    );
};

/** The sides of the pieces a file's size is judged from, in saved pixels. */
const SAMPLE = 256;

/**
 * About how large the saved file will be, in bytes. Making the whole picture
 * would take as long as saving it, so five pieces of it (the middle and each
 * quarter's middle) go through the same arithmetic at the size they are saved
 * at, are written the same way, and their bytes per pixel are scaled up. An
 * estimate: it leaves out the marks and the areas hidden.
 */
export const estimateFileSize = async (
    image: CanvasImageSource,
    size: Size,
    edit: PhotoEdit,
    mime: string | null | undefined,
) => {
    const scale = saveScale(size, edit, mime);
    const out = outputSize(size, edit, scale);
    const side = Math.min(SAMPLE, out.width, out.height);
    const turned = turnedSize(size, edit.rotate);
    const across = side / (turned.width * scale);
    const down = side / (turned.height * scale);
    const places = [
        [0.5, 0.5],
        [0.25, 0.25],
        [0.75, 0.25],
        [0.25, 0.75],
        [0.75, 0.75],
    ];
    const strip = document.createElement('canvas');
    strip.width = side * places.length;
    strip.height = side;
    const context = strip.getContext('2d')!;

    places.forEach(([x, y], index) => {
        const crop = {
            x: Math.max(
                edit.crop.x,
                Math.min(
                    edit.crop.x + edit.crop.width - across,
                    edit.crop.x + edit.crop.width * x - across / 2,
                ),
            ),
            y: Math.max(
                edit.crop.y,
                Math.min(
                    edit.crop.y + edit.crop.height - down,
                    edit.crop.y + edit.crop.height * y - down / 2,
                ),
            ),
            width: across,
            height: down,
        };

        context.drawImage(
            drawPhoto(image, size, { ...edit, crop }, { scale }),
            index * side,
            0,
        );
    });

    context.putImageData(
        adjustPixels(
            context.getImageData(0, 0, strip.width, strip.height),
            edit,
        ),
        0,
        0,
    );

    const blob = await writeFile(strip, edit, mime);

    return blob
        ? Math.round(
              (blob.size / (strip.width * strip.height)) *
                  out.width *
                  out.height,
          )
        : null;
};
