// What a photo edit is, and the arithmetic of its shape: turning,
// flipping, the areas hidden and the crop box dragged about.

import { anyLayers, cleanLayers } from '@/lib/graphic/layers';
import type { Layers } from '@/lib/graphic/layers';
import type { PhotoExpert } from './expert';
import { cleanExpert } from './expert';

export interface Rect {
    x: number;
    y: number;
    width: number;
    height: number;
}

export type Turn = 0 | 90 | 180 | 270;

export interface PhotoEdit {
    crop: Rect;
    /** Clockwise, in degrees. */
    rotate: Turn;
    /** Mirrored left to right, and top to bottom, after turning. */
    flipX: boolean;
    flipY: boolean;
    /** Percentages, 100 leaving the picture as it is. */
    brightness: number;
    contrast: number;
    saturation: number;
    /** Cooler below 0, warmer above, from -100 to 100. */
    warmth: number;
    /** How dark the corners are drawn, from 0 to 100. */
    vignette: number;
    /** Areas blurred, pixelated or blacked out -- a face, a password. */
    hidden: Hidden[];
    /**
     * Degrees to straighten by, -45 to 45, clockwise -- the picture growing
     * just enough that no corner is left empty.
     */
    angle: number;
    /** The shape cut out of the crop; anything but a rectangle is see-through round it. */
    shape: Shape;
    /** The longest side to save at, in pixels, never larger; 0 for as it is. */
    maxSide: number;
    /** Numbers, labels and arrows drawn over it, pointing at its parts. */
    marks: Mark[];
    /** How big the marks are drawn, against the picture's shorter side. */
    markSize: MarkSize;
    /** The numbers' names listed by the picture. */
    markKey: boolean;
    /** Where the names go: under the picture, or down its side. */
    keyPlace: KeyPlace;
    /** What an expert set beyond all this: absent when they set nothing. */
    expert?: PhotoExpert;
    /** Pictures, words and shapes laid over it: absent when there are none. */
    layers?: Layers;
}

export type KeyPlace = 'below' | 'side';

export interface Point {
    x: number;
    y: number;
}

/**
 * A number in a dot, its name in the key; words in a pill; or an arrow. A
 * number or words sit at x, y and may point to a part of the picture,
 * with a line to a dot on it; an arrow runs from x, y to its head.
 */
export interface Mark extends Point {
    kind: MarkKind;
    to?: Point;
    /** A number's name in the key; a label's words. */
    text: string;
    colour: string;
}

export type MarkKind = 'number' | 'label' | 'arrow';

export type MarkSize = 'small' | 'medium' | 'large';

export type Shape = 'rect' | 'rounded' | 'circle';

export type HideStyle = 'blur' | 'pixelate' | 'fill';

export interface Hidden extends Rect {
    style: HideStyle;
    /** Only what is inside the shape is hidden: an oval for a face, say. */
    shape: Shape;
}

/** The parts of an edit that are light and colour rather than shape. */
export type LightKey =
    | 'brightness'
    | 'contrast'
    | 'saturation'
    | 'warmth'
    | 'vignette';

export type Light = Pick<PhotoEdit, LightKey>;

export interface Size {
    width: number;
    height: number;
}

export const WHOLE: Rect = { x: 0, y: 0, width: 1, height: 1 };

export const UNEDITED: PhotoEdit = {
    crop: WHOLE,
    rotate: 0,
    flipX: false,
    flipY: false,
    brightness: 100,
    contrast: 100,
    saturation: 100,
    warmth: 0,
    vignette: 0,
    hidden: [],
    angle: 0,
    shape: 'rect',
    maxSide: 0,
    marks: [],
    markSize: 'medium',
    markKey: true,
    keyPlace: 'below',
};

/** An edit as kept, filled out to the whole of an edit today. */
export const fullEdit = (
    edit: Partial<PhotoEdit> | null | undefined,
): PhotoEdit => {
    const { expert, layers, ...rest } = edit ?? {};
    const kept = cleanExpert(expert);
    const over = cleanLayers(layers);

    return {
        ...UNEDITED,
        ...rest,
        crop: { ...WHOLE, ...edit?.crop },
        hidden: (edit?.hidden ?? []).map((area) => ({
            ...area,
            shape: area.shape ?? 'rect',
        })),
        marks: (edit?.marks ?? []).map((mark) => ({
            ...mark,
            text: mark.text ?? '',
        })),
        ...(kept ? { expert: kept } : {}),
        ...(over ? { layers: over } : {}),
    };
};

/** Looks to start from: light and colour only, the crop left alone. */
export const LOOKS: { id: string; label: string; light: Partial<Light> }[] = [
    { id: 'none', label: 'Original', light: {} },
    { id: 'mono', label: 'B&W', light: { saturation: 0, contrast: 115 } },
    { id: 'vivid', label: 'Vivid', light: { saturation: 145, contrast: 112 } },
    { id: 'warm', label: 'Warm', light: { warmth: 35, saturation: 110 } },
    { id: 'cool', label: 'Cool', light: { warmth: -35, brightness: 104 } },
    {
        id: 'fade',
        label: 'Fade',
        light: { contrast: 80, brightness: 108, saturation: 75 },
    },
    {
        id: 'drama',
        label: 'Drama',
        light: { contrast: 130, saturation: 90, vignette: 45 },
    },
];

/** A look's whole light, everything it doesn't name left as it was taken. */
export const lookLight = (look: Partial<Light>): Light => ({
    brightness: UNEDITED.brightness,
    contrast: UNEDITED.contrast,
    saturation: UNEDITED.saturation,
    warmth: UNEDITED.warmth,
    vignette: UNEDITED.vignette,
    ...look,
});

/** The edit changes nothing at all. */
export const isUnedited = (edit: PhotoEdit) =>
    !cleanExpert(edit.expert) &&
    !anyLayers(edit.layers) &&
    (Object.keys(UNEDITED) as (keyof PhotoEdit)[]).every((key) =>
        key === 'crop'
            ? (['x', 'y', 'width', 'height'] as const).every(
                  (side) => Math.abs(edit.crop[side] - WHOLE[side]) < 1e-6,
              )
            : key === 'hidden' || key === 'marks'
              ? edit[key].length === 0
              : // How marks are drawn matters only once there are some
                ((key === 'markSize' ||
                    key === 'markKey' ||
                    key === 'keyPlace') &&
                    edit.marks.length === 0) ||
                edit[key] === UNEDITED[key],
    );

/** The picture's size once turned: a quarter turn swaps its sides. */
export const turnedSize = (size: Size, rotate: Turn): Size =>
    rotate % 180 ? { width: size.height, height: size.width } : size;

const clamp = (value: number, least: number, most: number) =>
    Math.min(most, Math.max(least, value));

/** A box on the picture, where it is once the picture turns a quarter. */
const turnRect = <R extends Rect>(rect: R, clockwise: boolean): R => {
    const { x, y, width, height } = rect;

    return clockwise
        ? { ...rect, x: 1 - (y + height), y: x, width: height, height: width }
        : { ...rect, x: y, y: 1 - (x + width), width: height, height: width };
};

/** A point on the picture, where it is once the picture turns a quarter. */
const turnPoint = <P extends Point>(point: P, clockwise: boolean): P =>
    clockwise
        ? { ...point, x: 1 - point.y, y: point.x }
        : { ...point, x: point.y, y: 1 - point.x };

/** A mark, where it is once the picture turns a quarter: what it points at too. */
const turnMark = (mark: Mark, clockwise: boolean): Mark => ({
    ...turnPoint(mark, clockwise),
    ...(mark.to ? { to: turnPoint(mark.to, clockwise) } : {}),
});

/** A mark, mirrored with the picture. */
const flipMark = (mark: Mark, across: 'x' | 'y'): Mark => {
    const mirror = <P extends Point>(point: P): P =>
        across === 'x'
            ? { ...point, x: 1 - point.x }
            : { ...point, y: 1 - point.y };

    return { ...mirror(mark), ...(mark.to ? { to: mirror(mark.to) } : {}) };
};

/** A box on the picture, where it is once the picture is mirrored. */
const flipRect = <R extends Rect>(rect: R, across: 'x' | 'y'): R =>
    across === 'x'
        ? { ...rect, x: 1 - (rect.x + rect.width) }
        : { ...rect, y: 1 - (rect.y + rect.height) };

/**
 * A quarter turn of the whole picture, the crop and the hidden areas going
 * round with it. A flip turned a quarter is the other flip, so the two swap.
 */
export const turn = (edit: PhotoEdit, clockwise: boolean): PhotoEdit => ({
    ...edit,
    rotate: ((edit.rotate + (clockwise ? 90 : 270)) % 360) as Turn,
    flipX: edit.flipY,
    flipY: edit.flipX,
    crop: turnRect(edit.crop, clockwise),
    hidden: edit.hidden.map((area) => turnRect(area, clockwise)),
    marks: edit.marks.map((mark) => turnMark(mark, clockwise)),
});

/** A mirror of the picture as it is seen, the boxes on it mirrored with it. */
export const flip = (edit: PhotoEdit, across: 'x' | 'y'): PhotoEdit => ({
    ...edit,
    ...(across === 'x' ? { flipX: !edit.flipX } : { flipY: !edit.flipY }),
    // A tilt seen in a mirror leans the other way
    angle: edit.angle ? -edit.angle : 0,
    crop: flipRect(edit.crop, across),
    hidden: edit.hidden.map((area) => flipRect(area, across)),
    marks: edit.marks.map((mark) => flipMark(mark, across)),
});

/** A new area to hide: a box in the middle of what the crop keeps. */
export const newHidden = (crop: Rect, style: HideStyle): Hidden => ({
    style,
    shape: 'rect',
    x: crop.x + crop.width * 0.35,
    y: crop.y + crop.height * 0.4,
    width: crop.width * 0.3,
    height: crop.height * 0.2,
});

/**
 * A width-to-height ratio in pixels, as a ratio of the crop's fractions --
 * which differ unless the picture is square.
 */
export const fractionRatio = (ratio: number, turned: Size) =>
    (ratio * turned.height) / turned.width;

/** The largest crop of a ratio (in fractions) there is room for, centred. */
export const largestCrop = (ratio: number): Rect => {
    const width = Math.min(1, ratio);
    const height = width / ratio;

    return { x: (1 - width) / 2, y: (1 - height) / 2, width, height };
};

/**
 * The ratios a crop can be held to, width to height: 0 for the picture's
 * own, null for none. `inverse` is the ratio once the picture turns a quarter.
 */
export const CROP_RATIOS: {
    id: string;
    label: string;
    value: number | null;
    inverse: string;
}[] = [
    { id: 'free', label: 'Free', value: null, inverse: 'free' },
    { id: 'original', label: 'Original', value: 0, inverse: 'original' },
    { id: '1:1', label: '1:1', value: 1, inverse: '1:1' },
    { id: '4:3', label: '4:3', value: 4 / 3, inverse: '3:4' },
    { id: '3:4', label: '3:4', value: 3 / 4, inverse: '4:3' },
    { id: '16:9', label: '16:9', value: 16 / 9, inverse: '9:16' },
    { id: '9:16', label: '9:16', value: 9 / 16, inverse: '16:9' },
];

/** A ratio held to, by its id, in fractions of the picture; null for none. */
export const heldRatio = (id: string, size: Size, rotate: Turn) => {
    const chosen = CROP_RATIOS.find((each) => each.id === id);

    if (!chosen || chosen.value === null) {
        return null;
    }

    return chosen.value === 0
        ? 1
        : fractionRatio(chosen.value, turnedSize(size, rotate));
};

export type Handle = 'move' | 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

export const HANDLES: Exclude<Handle, 'move'>[] = [
    'nw',
    'n',
    'ne',
    'e',
    'se',
    's',
    'sw',
    'w',
];

/** The smallest a crop can be made, as a fraction of a side. */
const LEAST = 0.02;

/**
 * The crop box, dragged by its middle or a handle by dx and dy (fractions of
 * the picture), kept on the picture -- and, given a ratio (in fractions), to
 * that shape, growing from the corner or side opposite the handle.
 */
export const dragCrop = (
    start: Rect,
    handle: Handle,
    dx: number,
    dy: number,
    ratio: number | null = null,
): Rect => {
    if (handle === 'move') {
        return {
            ...start,
            x: clamp(start.x + dx, 0, 1 - start.width),
            y: clamp(start.y + dy, 0, 1 - start.height),
        };
    }

    const west = handle.includes('w');
    const east = handle.includes('e');
    const north = handle.includes('n');
    const south = handle.includes('s');

    let left = start.x;
    let right = start.x + start.width;
    let top = start.y;
    let bottom = start.y + start.height;

    if (west) left = clamp(left + dx, 0, right - LEAST);
    if (east) right = clamp(right + dx, left + LEAST, 1);
    if (north) top = clamp(top + dy, 0, bottom - LEAST);
    if (south) bottom = clamp(bottom + dy, top + LEAST, 1);

    if (!ratio) {
        return { x: left, y: top, width: right - left, height: bottom - top };
    }

    let width = right - left;
    let height = bottom - top;
    const across = west || east;
    const down = north || south;

    if (across && !down) {
        height = width / ratio;
    } else if (down && !across) {
        width = height * ratio;
    } else if (width / ratio > height) {
        height = width / ratio;
    } else {
        width = height * ratio;
    }

    // Grown from the opposite corner, or the opposite side's middle
    const anchorX = west
        ? start.x + start.width
        : east
          ? start.x
          : start.x + start.width / 2;
    const anchorY = north
        ? start.y + start.height
        : south
          ? start.y
          : start.y + start.height / 2;
    const roomX = west
        ? anchorX
        : east
          ? 1 - anchorX
          : 2 * Math.min(anchorX, 1 - anchorX);
    const roomY = north
        ? anchorY
        : south
          ? 1 - anchorY
          : 2 * Math.min(anchorY, 1 - anchorY);
    const fit = Math.min(1, roomX / width, roomY / height);
    width *= fit;
    height *= fit;

    return {
        x: west ? anchorX - width : east ? anchorX : anchorX - width / 2,
        y: north ? anchorY - height : south ? anchorY : anchorY - height / 2,
        width,
        height,
    };
};

/**
 * Where the whole turned picture lies in pixels drawn of it: all of them for
 * the whole picture, or reaching past them when they are of the crop.
 */
export const pictureFrame = (
    size: Size,
    edit: PhotoEdit,
    scale: number,
    whole = false,
): Rect => {
    const turned = turnedSize(size, edit.rotate);
    const crop = whole ? WHOLE : edit.crop;

    return {
        x: -crop.x * turned.width * scale,
        y: -crop.y * turned.height * scale,
        width: turned.width * scale,
        height: turned.height * scale,
    };
};
