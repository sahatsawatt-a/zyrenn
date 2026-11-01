import { Circle, Square, Squircle } from '@lucide/vue';
import type { Component } from 'vue';
import type {
    Handle,
    HideStyle,
    Mark,
    PhotoEdit,
    Point,
    Rect,
    Shape,
    Size,
} from '@/lib/photo';
import { markUnit } from '@/lib/photo';

// Where things go on the photo stage, and what they are called there: the
// boxes and handles placed in percentages, shapes drawn with CSS, and the
// keys that move them.

/** A mark's size on pixels of the whole turned picture, `whole` that large. */
export const unitFor = (edit: PhotoEdit, whole: Size) =>
    markUnit(
        {
            width: edit.crop.width * whole.width,
            height: edit.crop.height * whole.height,
        },
        edit.markSize,
    );

/** A box drawn in its shape: `rounding` a share of its shorter side, in screen pixels. */
export const roundingOf = (
    shape: Shape,
    width: number,
    height: number,
    rounding: number,
) =>
    shape === 'circle'
        ? '50%'
        : shape === 'rounded'
          ? `${Math.min(width, height) * rounding}px`
          : '0';

const ARROWS: Record<string, [number, number]> = {
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
    ArrowUp: [0, -1],
    ArrowDown: [0, 1],
};

export const isArrow = (event: KeyboardEvent) => event.key in ARROWS;

/**
 * The screen pixels an arrow key moves a thing by, ten with Shift -- the key
 * kept from doing anything else -- or null for any other key.
 */
export const arrowStep = (event: KeyboardEvent): [number, number] | null => {
    const arrow = ARROWS[event.key];

    if (!arrow) {
        return null;
    }

    event.preventDefault();
    const step = event.shiftKey ? 10 : 1;

    return [arrow[0] * step, arrow[1] * step];
};

export const isDelete = (event: KeyboardEvent) =>
    event.key === 'Delete' || event.key === 'Backspace';

export const AREA_SHAPES: { shape: Shape; label: string; icon: Component }[] = [
    { shape: 'rect', label: 'Rectangle', icon: Square },
    { shape: 'rounded', label: 'Rounded', icon: Squircle },
    { shape: 'circle', label: 'Oval', icon: Circle },
];

export const STYLES: Record<HideStyle, string> = {
    blur: 'Blur',
    pixelate: 'Pixelate',
    fill: 'Black box',
};

export const MARK_NAMES: Record<Mark['kind'], string> = {
    number: 'Number',
    label: 'Label',
    arrow: 'Arrow',
};

/** The dot a mark points at, its handle this many screen pixels across. */
export const DOT = 18;

/** A handle's place: its middle on the point, as percentages. */
export const handleOn = (
    point: Point,
    box: { width: number; height: number },
) => ({
    left: `calc(${point.x * 100}% - ${box.width / 2}px)`,
    top: `calc(${point.y * 100}% - ${box.height / 2}px)`,
    width: `${box.width}px`,
    height: `${box.height}px`,
});

/** A box's place on the picture, as percentages. */
export const boxAt = (rect: Rect) => ({
    left: `${rect.x * 100}%`,
    top: `${rect.y * 100}%`,
    width: `${rect.width * 100}%`,
    height: `${rect.height * 100}%`,
});

const cursors: Record<Handle, string> = {
    move: 'move',
    n: 'ns-resize',
    s: 'ns-resize',
    e: 'ew-resize',
    w: 'ew-resize',
    ne: 'nesw-resize',
    sw: 'nesw-resize',
    nw: 'nwse-resize',
    se: 'nwse-resize',
};

/** Where a handle sits on the crop box, as percentages. */
export const handleAt = (handle: Handle) => ({
    left: handle.includes('w') ? '0%' : handle.includes('e') ? '100%' : '50%',
    top: handle.includes('n') ? '0%' : handle.includes('s') ? '100%' : '50%',
    cursor: cursors[handle],
});
