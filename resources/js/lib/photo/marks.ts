// The marks drawn over a photo -- numbers, labels and arrows -- and the
// key that names the numbers, under the picture or beside it.

import type {
    Mark,
    MarkKind,
    MarkSize,
    PhotoEdit,
    Point,
    Rect,
    Size,
} from './edit';

/** The colours a mark comes in: one to stand out on most pictures, first. */
export const MARK_COLOURS = [
    { value: '#0d9488', label: 'Teal' },
    { value: '#dc2626', label: 'Red' },
    { value: '#f59e0b', label: 'Amber' },
    { value: '#2563eb', label: 'Blue' },
    { value: '#111827', label: 'Black' },
    { value: '#ffffff', label: 'White' },
];

/** A mark's size, as a share of the shorter side of what is saved. */
const MARK_UNIT: Record<MarkSize, number> = {
    small: 0.022,
    medium: 0.032,
    large: 0.045,
};

/**
 * A new mark in what the crop keeps: a number or words up and to the left
 * of its middle, pointing at the middle; an arrow ending there. Each one
 * after the first starts a little lower, so they don't land on each other.
 */
export const newMark = (
    crop: Rect,
    kind: MarkKind,
    colour: string,
    before = 0,
): Mark => {
    const step = (before % 5) * 0.12 - 0.24;
    const middle = {
        x: crop.x + crop.width / 2,
        y: crop.y + crop.height * (0.5 + step),
    };

    return {
        kind,
        x: middle.x - crop.width * (kind === 'label' ? 0.2 : 0.14),
        y: middle.y - crop.height * 0.08,
        to: middle,
        text: kind === 'label' ? 'Label' : '',
        colour,
    };
};

/** What the key under the picture lists: each number with its name, in order. */
export const keyOf = (marks: Mark[]): { n: number; text: string }[] =>
    marks
        .filter((mark) => mark.kind === 'number')
        .map((mark, at) => ({ n: at + 1, text: mark.text.trim() }))
        .filter((entry) => entry.text);

/** A mark's size in pixels, for a picture saved this large. */
export const markUnit = (out: Size, size: MarkSize) =>
    Math.max(10, Math.min(out.width, out.height) * MARK_UNIT[size]);

/** Words written on a colour: dark on a pale one, white on any other. */
export const inkOn = (colour: string) => {
    const hex = /^#([0-9a-f]{6})$/i.exec(colour)?.[1];

    if (!hex) {
        return '#ffffff';
    }

    const [r, g, b] = [0, 2, 4].map((at) =>
        parseInt(hex.slice(at, at + 2), 16),
    );

    return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? '#111827' : '#ffffff';
};

/** The type marks are written in: the system's own, bold. */
export const markFont = (unit: number, scale = 1) =>
    `700 ${Math.round(unit * scale)}px system-ui, -apple-system, "Segoe UI", sans-serif`;

/** How wide a label's pill is drawn, for its words at this size. */
export const labelWidth = (
    context: CanvasRenderingContext2D,
    text: string,
    unit: number,
) => {
    context.font = markFont(unit, 0.95);

    return context.measureText(text || ' ').width + unit * 1.4;
};

/**
 * The marks drawn onto a canvas: `frame` is where the whole turned picture
 * lies in its pixels, `unit` how big a mark is. A line goes from a number or
 * words to a dot on what it points at, under them; an arrow is outlined in
 * white to show on anything.
 */
export const drawMarks = (
    context: CanvasRenderingContext2D,
    marks: Mark[],
    frame: Rect,
    unit: number,
) => {
    const at = (point: Point) => ({
        x: frame.x + point.x * frame.width,
        y: frame.y + point.y * frame.height,
    });
    const shadow = (on: boolean) => {
        context.shadowColor = on ? 'rgba(0, 0, 0, 0.35)' : 'transparent';
        context.shadowBlur = on ? unit * 0.35 : 0;
        context.shadowOffsetY = on ? unit * 0.08 : 0;
    };
    let number = 0;

    context.save();
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.lineCap = 'round';
    context.lineJoin = 'round';

    for (const mark of marks) {
        const from = at(mark);
        const to = mark.to ? at(mark.to) : null;

        if (mark.kind === 'arrow') {
            if (!to) {
                continue;
            }

            const turnBy = Math.atan2(to.y - from.y, to.x - from.x);
            const head = unit * 1.1;
            const shaftEnd = {
                x: to.x - Math.cos(turnBy) * head * 0.8,
                y: to.y - Math.sin(turnBy) * head * 0.8,
            };
            const arrow = (colour: string, width: number) => {
                context.strokeStyle = colour;
                context.fillStyle = colour;
                context.lineWidth = width;
                context.beginPath();
                context.moveTo(from.x, from.y);
                context.lineTo(shaftEnd.x, shaftEnd.y);
                context.stroke();
                context.beginPath();
                context.moveTo(to.x, to.y);
                context.lineTo(
                    to.x - Math.cos(turnBy - 0.45) * head,
                    to.y - Math.sin(turnBy - 0.45) * head,
                );
                context.lineTo(
                    to.x - Math.cos(turnBy + 0.45) * head,
                    to.y - Math.sin(turnBy + 0.45) * head,
                );
                context.closePath();
                context.fill();
                context.stroke();
            };

            shadow(true);
            arrow(
                mark.colour === '#ffffff' ? '#111827' : '#ffffff',
                unit * 0.5,
            );
            shadow(false);
            arrow(mark.colour, unit * 0.26);

            continue;
        }

        if (to) {
            shadow(true);
            context.strokeStyle = '#ffffff';
            context.lineWidth = unit * 0.16;
            context.beginPath();
            context.moveTo(from.x, from.y);
            context.lineTo(to.x, to.y);
            context.stroke();
            context.fillStyle = '#ffffff';
            context.strokeStyle = mark.colour;
            context.lineWidth = unit * 0.14;
            context.beginPath();
            context.arc(to.x, to.y, unit * 0.3, 0, Math.PI * 2);
            context.fill();
            context.stroke();
        }

        shadow(true);
        context.fillStyle = mark.colour;
        context.strokeStyle = mark.colour === '#ffffff' ? '#111827' : '#ffffff';
        context.lineWidth = unit * 0.14;
        context.beginPath();

        if (mark.kind === 'number') {
            number++;
            context.arc(from.x, from.y, unit, 0, Math.PI * 2);
        } else {
            const width = labelWidth(context, mark.text, unit);
            const height = unit * 1.9;
            context.roundRect(
                from.x - width / 2,
                from.y - height / 2,
                width,
                height,
                height / 2,
            );
        }

        context.fill();
        shadow(false);
        context.stroke();
        context.fillStyle = inkOn(mark.colour);
        context.textAlign = 'center';
        context.textBaseline = 'middle';
        context.font = markFont(unit, mark.kind === 'number' ? 1.05 : 0.95);
        context.fillText(
            mark.kind === 'number' ? String(number) : mark.text,
            from.x,
            from.y + unit * 0.05,
        );
    }

    context.restore();
};

/**
 * The key by a picture this size: each numbered mark's dot and name on
 * white -- under it, as many to a row as there is room for, or down its
 * side, one to a row and at least as tall as it. Nothing when there is no
 * key or no number has a name.
 */
export const keyBand = (
    picture: Size,
    edit: PhotoEdit,
    unit: number,
): HTMLCanvasElement | null => {
    const entries = keyOf(edit.marks);

    if (!edit.markKey || !entries.length) {
        return null;
    }

    const side = edit.keyPlace === 'side';
    const band = document.createElement('canvas');
    const context = band.getContext('2d')!;
    context.font = markFont(unit, 0.95);
    const pad = unit * 1.2;
    const dot = unit * 0.8;
    const widest = Math.max(
        ...entries.map((entry) => context.measureText(entry.text).width),
    );
    const across = dot * 2 + unit * 0.6 + widest + unit * 1.6;
    const columns = side
        ? 1
        : Math.max(
              1,
              Math.min(
                  entries.length,
                  Math.floor((picture.width - pad * 2) / across),
              ),
          );
    const rowHeight = unit * 2.4;
    const rows = pad * 2 + Math.ceil(entries.length / columns) * rowHeight;

    band.width = Math.max(
        1,
        Math.round(side ? pad * 2 + across - unit * 1.6 : picture.width),
    );
    band.height = Math.round(side ? Math.max(picture.height, rows) : rows);
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, band.width, band.height);

    const colour =
        edit.marks.find((mark) => mark.kind === 'number')?.colour ?? '#0d9488';
    entries.forEach((entry, at) => {
        const x = pad + (at % columns) * across + dot;
        const y = pad + Math.floor(at / columns) * rowHeight + rowHeight / 2;
        context.fillStyle = colour;
        context.beginPath();
        context.arc(x, y, dot, 0, Math.PI * 2);
        context.fill();
        context.fillStyle = inkOn(colour);
        context.textAlign = 'center';
        context.textBaseline = 'middle';
        context.font = markFont(unit, 0.85);
        context.fillText(String(entry.n), x, y + unit * 0.04);
        context.fillStyle = '#111827';
        context.textAlign = 'left';
        context.font = markFont(unit, 0.95).replace('700', '500');
        context.fillText(entry.text, x + dot + unit * 0.6, y + unit * 0.04);
    });

    return band;
};

/** The picture with its key under it or beside it, when it has one. */
export const withKey = (
    canvas: HTMLCanvasElement,
    edit: PhotoEdit,
    unit: number,
): HTMLCanvasElement => {
    const band = keyBand(canvas, edit, unit);

    if (!band) {
        return canvas;
    }

    const side = edit.keyPlace === 'side';
    const out = document.createElement('canvas');
    out.width = side ? canvas.width + band.width : canvas.width;
    out.height = side
        ? Math.max(canvas.height, band.height)
        : canvas.height + band.height;
    const context = out.getContext('2d')!;
    context.drawImage(canvas, 0, 0);

    // A key taller than the picture: white under the picture too
    if (side && band.height > canvas.height) {
        context.fillStyle = '#ffffff';
        context.fillRect(
            0,
            canvas.height,
            canvas.width,
            band.height - canvas.height,
        );
    }

    context.drawImage(band, side ? canvas.width : 0, side ? 0 : canvas.height);

    return out;
};
