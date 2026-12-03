// What is chosen of a photo, pixel by pixel: 0 not at all, 255 wholly, and
// between at a feathered edge. Made by the selection tools -- a box, an
// ellipse, a lasso, a polygon, the magic wand, a colour -- each new one
// replacing what was chosen, added to it, taken from it, or kept only where
// both are. Plain arithmetic on arrays, so it is the same everywhere and
// tested without a browser; maskToCanvas and maskOf are the browser's side.

export interface Mask {
    width: number;
    height: number;
    data: Uint8ClampedArray;
}

/** A picture's pixels, four bytes each: red, green, blue, see-through. */
export interface Pixels {
    width: number;
    height: number;
    data: Uint8ClampedArray;
}

export type Combine = 'new' | 'add' | 'subtract' | 'intersect';

export const COMBINES: { id: Combine; label: string }[] = [
    { id: 'new', label: 'New' },
    { id: 'add', label: 'Add' },
    { id: 'subtract', label: 'Take away' },
    { id: 'intersect', label: 'Where both' },
];

export interface Point {
    x: number;
    y: number;
}

/** The selection tools, over the photo in the editor. */
export type SelectTool =
    | 'box'
    | 'ellipse'
    | 'lasso'
    | 'polygon'
    | 'wand'
    | 'colour';

/** What a selection tool drew, in the selection's own pixels. */
export type Drawn =
    | { kind: 'box' | 'ellipse'; from: Point; to: Point }
    | { kind: 'lasso' | 'polygon'; points: Point[] }
    | { kind: 'wand' | 'colour'; at: Point };

export const emptyMask = (width: number, height: number): Mask => ({
    width,
    height,
    data: new Uint8ClampedArray(width * height),
});

export const fullMask = (width: number, height: number): Mask => {
    const mask = emptyMask(width, height);
    mask.data.fill(255);

    return mask;
};

export const isEmpty = (mask: Mask | null | undefined) =>
    !mask || !mask.data.some((value) => value > 0);

/** A new shape put with what was chosen, as `how` says. */
export const combine = (was: Mask | null, shape: Mask, how: Combine): Mask => {
    if (!was || how === 'new') {
        return shape;
    }

    const made = emptyMask(shape.width, shape.height);

    for (let at = 0; at < made.data.length; at++) {
        const a = was.data[at];
        const b = shape.data[at];
        made.data[at] =
            how === 'add'
                ? Math.max(a, b)
                : how === 'subtract'
                  ? Math.min(a, 255 - b)
                  : Math.min(a, b);
    }

    return made;
};

export const invert = (mask: Mask): Mask => ({
    ...mask,
    data: mask.data.map((value) => 255 - value),
});

/** A box between two corners, in either order. */
export const boxMask = (
    width: number,
    height: number,
    from: Point,
    to: Point,
): Mask => {
    const mask = emptyMask(width, height);
    const x0 = Math.max(0, Math.round(Math.min(from.x, to.x)));
    const x1 = Math.min(width, Math.round(Math.max(from.x, to.x)));
    const y0 = Math.max(0, Math.round(Math.min(from.y, to.y)));
    const y1 = Math.min(height, Math.round(Math.max(from.y, to.y)));

    for (let y = y0; y < y1; y++) {
        mask.data.fill(255, y * width + x0, y * width + x1);
    }

    return mask;
};

/** The ellipse inside a box between two corners. */
export const ellipseMask = (
    width: number,
    height: number,
    from: Point,
    to: Point,
): Mask => {
    const mask = emptyMask(width, height);
    const cx = (from.x + to.x) / 2;
    const cy = (from.y + to.y) / 2;
    const rx = Math.abs(to.x - from.x) / 2;
    const ry = Math.abs(to.y - from.y) / 2;

    if (rx < 0.5 || ry < 0.5) {
        return mask;
    }

    const y0 = Math.max(0, Math.floor(cy - ry));
    const y1 = Math.min(height - 1, Math.ceil(cy + ry));

    for (let y = y0; y <= y1; y++) {
        const dy = (y + 0.5 - cy) / ry;

        if (Math.abs(dy) > 1) {
            continue;
        }

        const half = rx * Math.sqrt(1 - dy * dy);
        const x0 = Math.max(0, Math.round(cx - half));
        const x1 = Math.min(width, Math.round(cx + half));
        mask.data.fill(255, y * width + x0, y * width + x1);
    }

    return mask;
};

/**
 * The inside of a closed outline -- a lasso's, a polygon's -- by the even-odd
 * rule, each pixel taken by its middle.
 */
export const polygonMask = (
    width: number,
    height: number,
    points: Point[],
): Mask => {
    const mask = emptyMask(width, height);

    if (points.length < 3) {
        return mask;
    }

    const crossings: number[] = [];

    for (let y = 0; y < height; y++) {
        const middle = y + 0.5;
        crossings.length = 0;

        for (let n = 0; n < points.length; n++) {
            const a = points[n];
            const b = points[(n + 1) % points.length];

            if (a.y <= middle !== b.y <= middle) {
                crossings.push(
                    a.x + ((middle - a.y) / (b.y - a.y)) * (b.x - a.x),
                );
            }
        }

        crossings.sort((a, b) => a - b);

        for (let n = 0; n + 1 < crossings.length; n += 2) {
            const x0 = Math.max(0, Math.round(crossings[n]));
            const x1 = Math.min(width, Math.round(crossings[n + 1]));

            if (x1 > x0) {
                mask.data.fill(255, y * width + x0, y * width + x1);
            }
        }
    }

    return mask;
};

/** How unlike two pixels are: their furthest channel, 0 to 255. */
const unlike = (data: Uint8ClampedArray, at: number, colour: number[]) =>
    Math.max(
        Math.abs(data[at] - colour[0]),
        Math.abs(data[at + 1] - colour[1]),
        Math.abs(data[at + 2] - colour[2]),
        Math.abs(data[at + 3] - colour[3]),
    );

/**
 * The magic wand: the pixels like the one at x, y, within `tolerance` --
 * only those joined to it, or anywhere when not `touching`.
 */
export const wandMask = (
    pixels: Pixels,
    x: number,
    y: number,
    tolerance: number,
    touching = true,
): Mask => {
    const { width, height, data } = pixels;
    const mask = emptyMask(width, height);
    const px = Math.min(width - 1, Math.max(0, Math.floor(x)));
    const py = Math.min(height - 1, Math.max(0, Math.floor(y)));
    const start = (py * width + px) * 4;
    const colour = [
        data[start],
        data[start + 1],
        data[start + 2],
        data[start + 3],
    ];

    if (!touching) {
        return colourMask(pixels, colour, tolerance);
    }

    const stack = new Int32Array(width * height);
    let top = 0;
    stack[top++] = py * width + px;
    mask.data[py * width + px] = 255;

    while (top > 0) {
        const at = stack[--top];
        const ax = at % width;
        const ay = (at - ax) / width;

        for (const [nx, ny] of [
            [ax - 1, ay],
            [ax + 1, ay],
            [ax, ay - 1],
            [ax, ay + 1],
        ]) {
            if (nx < 0 || ny < 0 || nx >= width || ny >= height) {
                continue;
            }

            const next = ny * width + nx;

            if (
                !mask.data[next] &&
                unlike(data, next * 4, colour) <= tolerance
            ) {
                mask.data[next] = 255;
                stack[top++] = next;
            }
        }
    }

    return mask;
};

/** Every pixel within `tolerance` of a colour (red, green, blue, see-through). */
export const colourMask = (
    pixels: Pixels,
    colour: number[],
    tolerance: number,
): Mask => {
    const mask = emptyMask(pixels.width, pixels.height);
    const full = colour.length > 3 ? colour : [...colour, 255];

    for (let at = 0; at < mask.data.length; at++) {
        if (unlike(pixels.data, at * 4, full) <= tolerance) {
            mask.data[at] = 255;
        }
    }

    return mask;
};

/** One pass of a box blur across rows (or down columns), `radius` each way. */
const blurPass = (
    from: Float32Array,
    width: number,
    height: number,
    radius: number,
    across: boolean,
) => {
    const made = new Float32Array(from.length);
    const lines = across ? height : width;
    const length = across ? width : height;
    const at = (line: number, n: number) =>
        across ? line * width + n : n * width + line;
    const span = radius * 2 + 1;

    for (let line = 0; line < lines; line++) {
        let sum = 0;

        // Beyond the edge is taken as the edge itself
        for (let n = -radius; n <= radius; n++) {
            sum += from[at(line, Math.min(length - 1, Math.max(0, n)))];
        }

        for (let n = 0; n < length; n++) {
            made[at(line, n)] = sum / span;
            const out = Math.max(0, n - radius);
            const into = Math.min(length - 1, n + radius + 1);
            sum += from[at(line, into)] - from[at(line, out)];
        }
    }

    return made;
};

/** Softened at its edges by about `radius` pixels: three box blurs, close to a Gaussian. */
export const featherMask = (mask: Mask, radius: number): Mask => {
    const r = Math.max(0, Math.round(radius / 2));

    if (!r) {
        return mask;
    }

    let values = Float32Array.from(mask.data);

    for (let pass = 0; pass < 3; pass++) {
        values = blurPass(values, mask.width, mask.height, r, true);
        values = blurPass(values, mask.width, mask.height, r, false);
    }

    return { ...mask, data: Uint8ClampedArray.from(values) };
};

/** Made larger (or, below 0, smaller) by about `by` pixels all round, with a hard edge. */
export const growMask = (mask: Mask, by: number): Mask => {
    const r = Math.round(Math.abs(by));

    if (!r) {
        return mask;
    }

    const values = blurPass(
        blurPass(
            Float32Array.from(mask.data),
            mask.width,
            mask.height,
            r,
            true,
        ),
        mask.width,
        mask.height,
        r,
        false,
    );
    const data = new Uint8ClampedArray(values.length);

    for (let at = 0; at < values.length; at++) {
        // Growing: anything touched; shrinking: only what is wholly inside
        data[at] = (by > 0 ? values[at] > 1 : values[at] >= 254) ? 255 : 0;
    }

    return { ...mask, data };
};

/** The smallest box round what is chosen, or none. */
export const boundsOf = (
    mask: Mask,
): { x: number; y: number; width: number; height: number } | null => {
    let x0 = mask.width;
    let y0 = mask.height;
    let x1 = -1;
    let y1 = -1;

    for (let y = 0; y < mask.height; y++) {
        for (let x = 0; x < mask.width; x++) {
            if (mask.data[y * mask.width + x] > 0) {
                x0 = Math.min(x0, x);
                x1 = Math.max(x1, x);
                y0 = Math.min(y0, y);
                y1 = Math.max(y1, y);
            }
        }
    }

    return x1 < 0
        ? null
        : { x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 };
};

/** The pixels on the edge of what is chosen, where the marching ants go. */
export const edgesOf = (mask: Mask): Uint32Array => {
    const { width, height, data } = mask;
    const found: number[] = [];
    const inside = (x: number, y: number) =>
        x >= 0 &&
        y >= 0 &&
        x < width &&
        y < height &&
        data[y * width + x] > 127;

    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            if (
                inside(x, y) &&
                (!inside(x - 1, y) ||
                    !inside(x + 1, y) ||
                    !inside(x, y - 1) ||
                    !inside(x, y + 1))
            ) {
                found.push(y * width + x);
            }
        }
    }

    return Uint32Array.from(found);
};

/** A mask as a picture: white where chosen, seen through where not. */
export const maskToCanvas = (mask: Mask): HTMLCanvasElement => {
    const canvas = document.createElement('canvas');
    canvas.width = mask.width;
    canvas.height = mask.height;
    const context = canvas.getContext('2d')!;
    const image = context.createImageData(mask.width, mask.height);

    for (let at = 0; at < mask.data.length; at++) {
        image.data[at * 4] = 255;
        image.data[at * 4 + 1] = 255;
        image.data[at * 4 + 2] = 255;
        image.data[at * 4 + 3] = mask.data[at];
    }

    context.putImageData(image, 0, 0);

    return canvas;
};

/** A picture's see-through as a mask, drawn at `width` by `height`. */
export const maskOf = (
    picture: CanvasImageSource,
    width: number,
    height: number,
): Mask => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { willReadFrequently: true })!;
    context.drawImage(picture, 0, 0, width, height);
    const read = context.getImageData(0, 0, width, height).data;
    const mask = emptyMask(width, height);

    for (let at = 0; at < mask.data.length; at++) {
        mask.data[at] = read[at * 4 + 3];
    }

    return mask;
};

/** A grey picture as a mask, drawn at `width` by `height`: white chosen, black not. */
export const maskOfGrey = (
    picture: CanvasImageSource,
    width: number,
    height: number,
): Mask => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { willReadFrequently: true })!;
    context.imageSmoothingQuality = 'high';
    context.drawImage(picture, 0, 0, width, height);
    const read = context.getImageData(0, 0, width, height).data;
    const mask = emptyMask(width, height);

    for (let at = 0; at < mask.data.length; at++) {
        mask.data[at] = read[at * 4];
    }

    return mask;
};
