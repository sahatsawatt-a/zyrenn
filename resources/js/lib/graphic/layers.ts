// What is laid over a photo: pictures, words and shapes, each a layer with
// its own place, turn, size, see-through and blend, bottom first. Kept in
// the photo's edit beside its crop and marks (`edit.layers`), so undoing,
// saving and opening it again take them along. Places are in the pixels of
// the photo as developed (`size`): drawn at another size, everything is
// scaled by the same amount.

import { cleanFilters } from './filters';
import type { Filter } from './filters';

export type Blend =
    | 'normal'
    | 'multiply'
    | 'screen'
    | 'overlay'
    | 'darken'
    | 'lighten'
    | 'color-dodge'
    | 'color-burn'
    | 'hard-light'
    | 'soft-light'
    | 'difference'
    | 'exclusion'
    | 'hue'
    | 'saturation'
    | 'color'
    | 'luminosity';

/** Blends as the editor lists them, grouped as other editors group them. */
export const BLENDS: { id: Blend; label: string }[] = [
    { id: 'normal', label: 'Normal' },
    { id: 'multiply', label: 'Multiply' },
    { id: 'darken', label: 'Darken' },
    { id: 'color-burn', label: 'Colour burn' },
    { id: 'screen', label: 'Screen' },
    { id: 'lighten', label: 'Lighten' },
    { id: 'color-dodge', label: 'Colour dodge' },
    { id: 'overlay', label: 'Overlay' },
    { id: 'soft-light', label: 'Soft light' },
    { id: 'hard-light', label: 'Hard light' },
    { id: 'difference', label: 'Difference' },
    { id: 'exclusion', label: 'Exclusion' },
    { id: 'hue', label: 'Hue' },
    { id: 'saturation', label: 'Saturation' },
    { id: 'color', label: 'Colour' },
    { id: 'luminosity', label: 'Luminosity' },
];

interface Placed {
    id: string;
    name: string;
    /** Its middle, in the developed photo's pixels. */
    x: number;
    y: number;
    /** Clockwise, in degrees. */
    angle: number;
    scaleX: number;
    scaleY: number;
    flipX: boolean;
    flipY: boolean;
    /** 0 to 1. */
    opacity: number;
    blend: Blend;
    hidden: boolean;
    /** Not moved or chosen on the picture; still changed from the list. */
    locked: boolean;
    /**
     * What of it shows: a Drive picture as large as the photo, seen through
     * where the layer is hidden. It stays where it is on the photo when the
     * layer moves.
     */
    mask?: string;
    /** Filters drawn on it, in order: on pictures and paint (lib/graphic/filters.ts). */
    filters?: Filter[];
    /** Its shadow, glow and outline, round whatever it is. */
    style?: LayerStyle;
}

/** A layer's style, drawn under it: sizes in the photo's pixels. */
export interface LayerStyle {
    shadow?: {
        colour: string;
        /** 0 to 1. */
        opacity: number;
        blur: number;
        distance: number;
        /** Which way it falls, in degrees: 90 is straight down. */
        angle: number;
    };
    glow?: { colour: string; opacity: number; size: number };
    outline?: { colour: string; width: number };
}

/** Each part of a style as it starts, when it is first turned on. */
export const STYLE_STARTS: Required<LayerStyle> = {
    shadow: {
        colour: '#000000',
        opacity: 0.5,
        blur: 12,
        distance: 10,
        angle: 60,
    },
    glow: { colour: '#fde68a', opacity: 0.85, size: 18 },
    outline: { colour: '#ffffff', width: 6 },
};

/** Whether a layer has any style to draw. */
export const hasStyle = (layer: { style?: LayerStyle }) =>
    !!(layer.style?.shadow || layer.style?.glow || layer.style?.outline);

/** A picture from the Drive. */
export interface PictureLayer extends Placed {
    kind: 'picture';
    /** Its Drive address, `/drive/files/<ref>`. */
    src: string;
}

/**
 * Paint: pixels brushed, filled or retouched onto the photo, as large as the
 * photo and lying over all of it. Kept as a Drive picture like a picture
 * layer; while it is being painted, a picture only this page holds
 * (`blob:`), kept in the Drive when the photo is saved.
 */
export interface PaintLayer extends Placed {
    kind: 'paint';
    src: string;
}

export const FONTS: {
    id: string;
    label: string;
    family: string;
    /** Served with the app (lib/servedFonts.ts): fetched before it is drawn. */
    served?: 'hand' | 'marker' | 'modern' | 'display' | 'elegant';
}[] = [
    // The app's own, which it has loaded; Thai in the system's Thai font
    {
        id: 'sans',
        label: 'Sans',
        family: '"Instrument Sans", "Noto Sans Thai", "Leelawadee UI", system-ui, sans-serif',
    },
    {
        id: 'serif',
        label: 'Serif',
        family: 'Georgia, "Noto Serif Thai", serif',
    },
    {
        id: 'mono',
        label: 'Mono',
        family: 'ui-monospace, "SFMono-Regular", Menlo, monospace',
    },
    {
        id: 'round',
        label: 'Rounded',
        family: '"Arial Rounded MT Bold", "Nunito", system-ui, sans-serif',
    },
    // Served with the app, each with Thai letters of its own or beside it
    {
        id: 'modern',
        label: 'Modern (Inter, Noto Sans Thai)',
        family: 'Inter, "Noto Sans Thai", sans-serif',
        served: 'modern',
    },
    {
        id: 'display',
        label: 'Display (Prompt)',
        family: 'Prompt, sans-serif',
        served: 'display',
    },
    {
        id: 'elegant',
        label: 'Elegant (Playfair, Noto Serif Thai)',
        family: '"Playfair Display", "Noto Serif Thai", serif',
        served: 'elegant',
    },
    {
        id: 'hand',
        label: 'Handwriting (Caveat, Mali)',
        family: 'Caveat, Mali, cursive',
        served: 'hand',
    },
    {
        id: 'marker',
        label: 'Marker (Permanent Marker, Sriracha)',
        family: '"Permanent Marker", Sriracha, cursive',
        served: 'marker',
    },
];

/** Words, wrapped to a width. */
export interface TextLayer extends Placed {
    kind: 'text';
    text: string;
    font: string;
    /** In the developed photo's pixels. */
    size: number;
    bold: boolean;
    italic: boolean;
    colour: string;
    align: 'left' | 'center' | 'right';
    /** How wide its lines wrap at, before scaling. */
    width: number;
    /** An outline round each letter, or none. */
    outline: string | null;
    shadow: boolean;
    /** Between letters, in thousandths of the size. */
    spacing?: number;
    /** Between lines, times the size. */
    lineHeight?: number;
    underline?: boolean;
    strike?: boolean;
    /** A colour behind the words, or none. */
    highlight?: string | null;
}

export type ShapeKind =
    | 'rect'
    | 'ellipse'
    | 'triangle'
    | 'star'
    | 'line'
    | 'arrow';

export const SHAPES: { id: ShapeKind; label: string }[] = [
    { id: 'rect', label: 'Box' },
    { id: 'ellipse', label: 'Ellipse' },
    { id: 'triangle', label: 'Triangle' },
    { id: 'star', label: 'Star' },
    { id: 'line', label: 'Line' },
    { id: 'arrow', label: 'Arrow' },
];

export interface ShapeLayer extends Placed {
    kind: 'shape';
    shape: ShapeKind;
    /** Before scaling. */
    width: number;
    height: number;
    fill: string | null;
    stroke: string | null;
    /** In the developed photo's pixels, whatever the scale. */
    strokeWidth: number;
    /** A box's rounded corners. */
    radius: number;
}

export type Layer = PictureLayer | PaintLayer | TextLayer | ShapeLayer;

export interface Layers {
    /** The developed photo's size the places are in. */
    size: { width: number; height: number };
    /** Bottom first: the photo itself is under them all. */
    items: Layer[];
    /** What of the photo itself shows, as a layer's mask does. */
    photoMask?: string;
    /** Filters on the photo itself, in order. */
    photoFilters?: Filter[];
}

export const MOST_LAYERS = 100;

/** Whether layers change what is drawn at all: something over the photo, or done to it. */
export const anyLayers = (layers: Layers | undefined | null) =>
    !!layers &&
    (layers.items.length > 0 ||
        !!layers.photoMask ||
        !!layers.photoFilters?.length);

const newId = () => Math.random().toString(36).slice(2, 10);

const placed = (
    size: Layers['size'],
    name: string,
): Omit<Placed, 'id'> & { id: string } => ({
    id: newId(),
    name,
    x: size.width / 2,
    y: size.height / 2,
    angle: 0,
    scaleX: 1,
    scaleY: 1,
    flipX: false,
    flipY: false,
    opacity: 1,
    blend: 'normal',
    hidden: false,
    locked: false,
});

/** Words in the middle, a tenth of the photo's shorter side high. */
export const newText = (
    size: Layers['size'],
    text = 'Your words',
): TextLayer => {
    const short = Math.min(size.width, size.height);

    return {
        ...placed(size, nameOfWords(text)),
        kind: 'text',
        text,
        font: 'sans',
        size: Math.max(12, Math.round(short / 10)),
        bold: true,
        italic: false,
        colour: '#ffffff',
        align: 'center',
        width: Math.round(size.width * 0.7),
        outline: null,
        shadow: true,
    };
};

/** A shape in the middle, a third of the photo's shorter side across. */
export const newShape = (
    size: Layers['size'],
    shape: ShapeKind,
): ShapeLayer => {
    const side = Math.round(Math.min(size.width, size.height) / 3);
    const flat = shape === 'line' || shape === 'arrow';
    const label = SHAPES.find((each) => each.id === shape)?.label ?? 'Shape';

    return {
        ...placed(size, label),
        kind: 'shape',
        shape,
        width: side,
        height: flat ? 0 : side,
        fill: flat ? null : '#7c3aed',
        stroke: flat ? '#ffffff' : null,
        strokeWidth: Math.max(2, Math.round(side / 30)),
        radius: 0,
    };
};

/**
 * A Drive picture in the middle, fitted inside half the photo; its own size
 * is known once it has loaded, so the scale is set then (fitPicture).
 */
export const newPicture = (
    size: Layers['size'],
    src: string,
    name: string,
): PictureLayer => ({
    ...placed(size, name),
    kind: 'picture',
    src,
    scaleX: 0,
    scaleY: 0,
});

/**
 * A paint layer over the whole photo, of pixels `own` in size (the photo as
 * shown while editing), named the next of its kind: Paint 1, Paint 2, ...
 */
export const newPaint = (
    size: Layers['size'],
    src: string,
    own: { width: number; height: number },
    items: Layer[],
    name?: string,
): PaintLayer => {
    const taken = new Set(items.map((each) => each.name));
    let n = 1;

    while (taken.has(`Paint ${n}`)) {
        n++;
    }

    return {
        ...placed(size, name ?? `Paint ${n}`),
        kind: 'paint',
        src,
        scaleX: size.width / own.width,
        scaleY: size.height / own.height,
    };
};

/**
 * Whether a paint layer still lies over the whole photo as made, so it can
 * be painted on where it is: not moved, turned, flipped or stretched.
 * `own` is its picture's size.
 */
export const paintInPlace = (
    layer: Layer,
    size: Layers['size'],
    own: { width: number; height: number },
) =>
    layer.kind === 'paint' &&
    Math.abs(layer.x - size.width / 2) < 0.5 &&
    Math.abs(layer.y - size.height / 2) < 0.5 &&
    Math.abs(layer.angle) < 0.01 &&
    !layer.flipX &&
    !layer.flipY &&
    Math.abs(layer.scaleX * own.width - size.width) < 1 &&
    Math.abs(layer.scaleY * own.height - size.height) < 1;

/** Every picture a photo's layers point at, so each can be kept, or swapped for another. */
export const picturesOf = (layers: Layers): string[] => [
    ...(layers.photoMask ? [layers.photoMask] : []),
    ...layers.items.flatMap((layer) => [
        ...('src' in layer ? [layer.src] : []),
        ...(layer.mask ? [layer.mask] : []),
    ]),
];

/** The layers with each picture swapped as `swap` says. */
export const swapPictures = (
    layers: Layers,
    swap: (src: string) => string,
): Layers => ({
    ...layers,
    ...(layers.photoMask ? { photoMask: swap(layers.photoMask) } : {}),
    items: layers.items.map(
        (layer) =>
            ({
                ...layer,
                ...('src' in layer ? { src: swap(layer.src) } : {}),
                ...(layer.mask ? { mask: swap(layer.mask) } : {}),
            }) as Layer,
    ),
});

/** The scale that fits a picture of `own` size inside half the photo. */
export const fitPicture = (
    size: Layers['size'],
    own: { width: number; height: number },
) => Math.min(1, size.width / 2 / own.width, size.height / 2 / own.height);

/** The same layer again, a little down and to the right, under another id. */
export const copyOf = (layer: Layer, size: Layers['size']): Layer => {
    const nudge = Math.round(Math.min(size.width, size.height) / 40);

    return {
        // As plain data: what is copied may be held by the page's reactivity
        ...(JSON.parse(JSON.stringify(layer)) as Layer),
        id: newId(),
        name: `${layer.name} copy`,
        x: layer.x + nudge,
        y: layer.y + nudge,
    };
};

/** What words are called in the list: their first line, cut short. */
const nameOfWords = (text: string) =>
    (text.split('\n')[0].trim() || 'Words').slice(0, 40);

/**
 * A change to a layer, with its name following its words while it has
 * never been named apart from them.
 */
export const changed = (layer: Layer, change: Partial<Layer>): Layer => {
    const made = { ...layer, ...change } as Layer;

    if (
        layer.kind === 'text' &&
        made.kind === 'text' &&
        'text' in change &&
        !('name' in change) &&
        layer.name === nameOfWords(layer.text)
    ) {
        made.name = nameOfWords(made.text);
    }

    return made;
};

const PICTURE = /^\/drive\/files\/[A-Za-z0-9]+$/;
const COLOUR = /^#[0-9a-fA-F]{6}$/;

/** A Drive picture's address, or none. */
const picture = (value: unknown) =>
    typeof value === 'string' && PICTURE.test(value) ? value : undefined;

const number = (value: unknown, fallback: number) => {
    const read = Number(value);

    return Number.isFinite(read) ? read : fallback;
};
/** Words as kept: only words or a number are taken. */
const words = (value: unknown, fallback = '') =>
    typeof value === 'string'
        ? value
        : typeof value === 'number'
          ? String(value)
          : fallback;
const flag = (value: unknown) =>
    value === true || value === 'true' || value === '1' || value === 1;
const colour = (value: unknown, fallback: string | null) =>
    typeof value === 'string' && COLOUR.test(value)
        ? value.toLowerCase()
        : fallback;

/**
 * Layers as they were kept -- sent as a form, so numbers may be words and
 * empty lists missing -- made whole again; anything that can't be a layer
 * is left out.
 */
export const cleanLayers = (kept: unknown): Layers | undefined => {
    if (!kept || typeof kept !== 'object') {
        return undefined;
    }

    const given = kept as {
        size?: { width?: unknown; height?: unknown };
        items?: unknown;
    };
    const size = {
        width: number(given.size?.width, 0),
        height: number(given.size?.height, 0),
    };
    const items = (
        Array.isArray(given.items)
            ? given.items
            : Object.values(given.items ?? {})
    )
        .map((item) => cleanLayer(item as Record<string, unknown>))
        .filter((item): item is Layer => item !== null)
        .slice(0, MOST_LAYERS);

    const photoMask = picture((given as { photoMask?: unknown }).photoMask);
    const photoFilters = cleanFilters(
        (given as { photoFilters?: unknown }).photoFilters,
    );

    return size.width > 0 &&
        size.height > 0 &&
        (items.length || photoMask || photoFilters)
        ? {
              size,
              items,
              ...(photoMask ? { photoMask } : {}),
              ...(photoFilters ? { photoFilters } : {}),
          }
        : undefined;
};

const between = (value: unknown, fallback: number, min: number, max: number) =>
    Math.min(max, Math.max(min, number(value, fallback)));

/** A style as kept, each part only when it is there. */
const cleanStyle = (kept: unknown): LayerStyle | undefined => {
    if (!kept || typeof kept !== 'object') {
        return undefined;
    }

    const given = kept as Record<string, Record<string, unknown> | undefined>;
    const made: LayerStyle = {};
    const { shadow, glow, outline } = STYLE_STARTS;

    if (given.shadow && typeof given.shadow === 'object') {
        made.shadow = {
            colour: colour(given.shadow.colour, shadow.colour)!,
            opacity: between(given.shadow.opacity, shadow.opacity, 0, 1),
            blur: between(given.shadow.blur, shadow.blur, 0, 500),
            distance: between(given.shadow.distance, shadow.distance, 0, 1000),
            angle: between(given.shadow.angle, shadow.angle, -360, 360),
        };
    }

    if (given.glow && typeof given.glow === 'object') {
        made.glow = {
            colour: colour(given.glow.colour, glow.colour)!,
            opacity: between(given.glow.opacity, glow.opacity, 0, 1),
            size: between(given.glow.size, glow.size, 0, 500),
        };
    }

    if (given.outline && typeof given.outline === 'object') {
        made.outline = {
            colour: colour(given.outline.colour, outline.colour)!,
            width: between(given.outline.width, outline.width, 0, 200),
        };
    }

    return made.shadow || made.glow || made.outline ? made : undefined;
};

const cleanLayer = (item: Record<string, unknown>): Layer | null => {
    const base: Placed = {
        id: words(item.id) || newId(),
        name: words(item.name),
        x: number(item.x, 0),
        y: number(item.y, 0),
        angle: number(item.angle, 0),
        scaleX: number(item.scaleX, 1),
        scaleY: number(item.scaleY, 1),
        flipX: flag(item.flipX),
        flipY: flag(item.flipY),
        opacity: Math.min(1, Math.max(0, number(item.opacity, 1))),
        blend: BLENDS.some((each) => each.id === item.blend)
            ? (item.blend as Blend)
            : 'normal',
        hidden: flag(item.hidden),
        locked: flag(item.locked),
        ...(picture(item.mask) ? { mask: picture(item.mask) } : {}),
        ...(cleanFilters(item.filters)
            ? { filters: cleanFilters(item.filters) }
            : {}),
        ...(cleanStyle(item.style) ? { style: cleanStyle(item.style) } : {}),
    };

    if (
        (item.kind === 'picture' || item.kind === 'paint') &&
        typeof item.src === 'string' &&
        PICTURE.test(item.src)
    ) {
        return { ...base, kind: item.kind, src: item.src };
    }

    if (item.kind === 'text') {
        return {
            ...base,
            kind: 'text',
            text: words(item.text),
            font: FONTS.some((each) => each.id === item.font)
                ? words(item.font)
                : 'sans',
            size: number(item.size, 48),
            bold: flag(item.bold),
            italic: flag(item.italic),
            colour: colour(item.colour, '#ffffff')!,
            align:
                item.align === 'left' || item.align === 'right'
                    ? item.align
                    : 'center',
            width: number(item.width, 400),
            outline: colour(item.outline, null),
            shadow: flag(item.shadow),
            spacing: Math.min(1000, Math.max(-200, number(item.spacing, 0))),
            lineHeight: Math.min(
                4,
                Math.max(0.5, number(item.lineHeight, 1.1)),
            ),
            underline: flag(item.underline),
            strike: flag(item.strike),
            highlight: colour(item.highlight, null),
        };
    }

    if (
        item.kind === 'shape' &&
        SHAPES.some((each) => each.id === item.shape)
    ) {
        return {
            ...base,
            kind: 'shape',
            shape: item.shape as ShapeKind,
            width: number(item.width, 100),
            height: number(item.height, 100),
            fill: colour(item.fill, null),
            stroke: colour(item.stroke, null),
            strokeWidth: number(item.strokeWidth, 0),
            radius: number(item.radius, 0),
        };
    }

    return null;
};
