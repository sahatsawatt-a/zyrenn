// Painting and retouching a photo's pixels in the photo editor: what each
// brush does to the pixels under it. Every tool paints a colour into a layer
// over the photo -- its own colour for the brush, what is seen elsewhere for
// the clone stamp, what is seen made lighter for dodge -- so the photo under
// it is never changed and the paint can be hidden, faded or thrown away.
//
// Pixels here are plain arrays, so this is tested without a browser; the
// editor (components/graphic/usePaint.ts) reads them from and puts them on
// canvases.

import type { Mask, Pixels, Point } from './selection';

export type PaintTool =
    | 'brush'
    | 'eraser'
    | 'restore'
    | 'bucket'
    | 'gradient'
    | 'clone'
    | 'heal'
    | 'dodge'
    | 'burn'
    | 'blur'
    | 'sharpen'
    | 'smudge'
    | 'eyedropper'
    | 'redeye';

/** What each tool is called. */
export const PAINT_LABELS: Record<PaintTool, string> = {
    brush: 'Brush',
    eraser: 'Eraser',
    restore: 'Show again',
    bucket: 'Paint bucket',
    gradient: 'Gradient',
    clone: 'Clone stamp',
    heal: 'Spot healing',
    dodge: 'Dodge: lighten',
    burn: 'Burn: darken',
    blur: 'Blur',
    sharpen: 'Sharpen',
    smudge: 'Smudge',
    eyedropper: 'Eyedropper',
    redeye: 'Red eye',
};

export interface PaintPoint extends Point {
    /** 0 to 1: how hard a pen presses; a mouse or a finger always 1. */
    pressure: number;
}

export interface PaintKeys {
    alt: boolean;
    shift: boolean;
}

/** Red, green, blue and how solid, each 0 to 255. */
export type Rgba = [number, number, number, number];

/** Which tones dodge and burn change most. */
export type Range = 'shadows' | 'midtones' | 'highlights';

export const hexToRgba = (hex: string, alpha = 255): Rgba => {
    const value = Number.parseInt(hex.replace('#', '').slice(0, 6), 16) || 0;

    return [(value >> 16) & 255, (value >> 8) & 255, value & 255, alpha];
};

export const rgbaToHex = ([r, g, b]: Rgba | number[]) =>
    `#${[r, g, b]
        .map((each) =>
            Math.round(Math.min(255, Math.max(0, each)))
                .toString(16)
                .padStart(2, '0'),
        )
        .join('')}`;

export const blankPixels = (width: number, height: number): Pixels => ({
    width,
    height,
    data: new Uint8ClampedArray(width * height * 4),
});

/**
 * How much of a brush's dab reaches a pixel `distance` from its middle: all
 * of it inside its hard part, falling smoothly to none at its edge.
 */
export const falloff = (
    distance: number,
    radius: number,
    hardness: number,
): number => {
    if (distance >= radius) {
        return 0;
    }

    const hard = radius * Math.min(1, Math.max(0, hardness));

    if (distance <= hard) {
        return 1;
    }

    const t = (distance - hard) / (radius - hard);

    return 1 - t * t * (3 - 2 * t);
};

/** Points from `from` to `to`, `spacing` apart, `from` itself left out. */
export const along = (from: Point, to: Point, spacing: number): Point[] => {
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    const steps = Math.max(1, Math.floor(length / Math.max(0.5, spacing)));

    if (length < Math.max(0.5, spacing) * 0.5) {
        return [];
    }

    return Array.from({ length: steps }, (_, n) => ({
        x: from.x + ((to.x - from.x) * (n + 1)) / steps,
        y: from.y + ((to.y - from.y) * (n + 1)) / steps,
    }));
};

/** One colour over another, `amount` of it, see-through counted. */
const over = (
    out: Uint8ClampedArray,
    at: number,
    under: ArrayLike<number>,
    underAt: number,
    colour: ArrayLike<number>,
    colourAt: number,
    amount: number,
) => {
    const a = (amount * colour[colourAt + 3]) / 255;
    const b = under[underAt + 3] / 255;
    const alpha = a + b * (1 - a);

    if (alpha <= 0) {
        out[at] = out[at + 1] = out[at + 2] = out[at + 3] = 0;

        return;
    }

    for (let channel = 0; channel < 3; channel++) {
        out[at + channel] =
            (colour[colourAt + channel] * a +
                under[underAt + channel] * b * (1 - a)) /
            alpha;
    }

    out[at + 3] = alpha * 255;
};

const scratch = new Uint8ClampedArray(4);

/** A pixel of `pixels`, as seen over `under` when there is one. */
export const seenAt = (
    layer: Pixels,
    under: Pixels | null,
    x: number,
    y: number,
    into: Rgba = [0, 0, 0, 0],
): Rgba => {
    const px = Math.min(layer.width - 1, Math.max(0, Math.round(x)));
    const py = Math.min(layer.height - 1, Math.max(0, Math.round(y)));
    const at = (py * layer.width + px) * 4;

    if (!under) {
        into[0] = layer.data[at];
        into[1] = layer.data[at + 1];
        into[2] = layer.data[at + 2];
        into[3] = layer.data[at + 3];

        return into;
    }

    over(scratch, 0, under.data, at, layer.data, at, 1);
    into[0] = scratch[0];
    into[1] = scratch[1];
    into[2] = scratch[2];
    into[3] = scratch[3];

    return into;
};

interface Box {
    x0: number;
    y0: number;
    x1: number;
    y1: number;
}

/**
 * One stroke of a tool on a layer's pixels (or a mask's): how much of the
 * stroke reaches each pixel is the most any of its dabs did, so going over a
 * place again in the same stroke never makes it more solid than the tool's
 * opacity, as in other editors. What the stroke has made so far is `out`;
 * what changed since it was last read is `taken()`.
 */
export class Stroke {
    readonly out: Pixels;
    readonly width: number;
    readonly height: number;
    private readonly before: Pixels;
    private readonly cover: Float32Array;
    private readonly colour: Uint8ClampedArray;
    private readonly within: Mask | null;
    private dirty: Box | null = null;
    private touched: Box | null = null;

    constructor(
        before: Pixels,
        private readonly options: {
            /** 0 to 1: the most of it any pixel gets. */
            opacity: number;
            /** It takes away rather than adds. */
            erase?: boolean;
            /** Only what is chosen of the photo is painted. */
            within?: Mask | null;
        },
    ) {
        this.before = before;
        this.width = before.width;
        this.height = before.height;
        this.out = {
            width: before.width,
            height: before.height,
            data: new Uint8ClampedArray(before.data),
        };
        this.cover = new Float32Array(before.width * before.height);
        this.colour = new Uint8ClampedArray(before.width * before.height * 4);
        this.within =
            options.within &&
            options.within.width === before.width &&
            options.within.height === before.height
                ? options.within
                : null;
    }

    private grow(box: Box) {
        for (const key of ['dirty', 'touched'] as const) {
            const was = this[key];
            this[key] = was
                ? {
                      x0: Math.min(was.x0, box.x0),
                      y0: Math.min(was.y0, box.y0),
                      x1: Math.max(was.x1, box.x1),
                      y1: Math.max(was.y1, box.y1),
                  }
                : { ...box };
        }
    }

    /** The pixel at `at` (a pixel's number) made again from what reaches it. */
    private remake(at: number) {
        const four = at * 4;
        const amount = this.cover[at] * this.options.opacity;

        if (this.options.erase) {
            const data = this.out.data;
            data[four] = this.before.data[four];
            data[four + 1] = this.before.data[four + 1];
            data[four + 2] = this.before.data[four + 2];
            data[four + 3] = this.before.data[four + 3] * (1 - amount);

            return;
        }

        over(
            this.out.data,
            four,
            this.before.data,
            four,
            this.colour,
            four,
            amount,
        );
    }

    /**
     * A dab of the tool, round, at x and y: each pixel it reaches painted in
     * the colour `colourAt` gives it there (none leaves it be). `strength`
     * scales how much reaches: a pen pressed lightly, say.
     */
    dab(
        x: number,
        y: number,
        radius: number,
        hardness: number,
        colourAt: (x: number, y: number) => Rgba | null,
        strength = 1,
    ) {
        const box = {
            x0: Math.max(0, Math.floor(x - radius)),
            y0: Math.max(0, Math.floor(y - radius)),
            x1: Math.min(this.width, Math.ceil(x + radius) + 1),
            y1: Math.min(this.height, Math.ceil(y + radius) + 1),
        };

        if (box.x0 >= box.x1 || box.y0 >= box.y1) {
            return;
        }

        for (let py = box.y0; py < box.y1; py++) {
            for (let px = box.x0; px < box.x1; px++) {
                const at = py * this.width + px;
                let reach =
                    falloff(
                        Math.hypot(px + 0.5 - x, py + 0.5 - y),
                        radius,
                        hardness,
                    ) * strength;

                if (this.within) {
                    reach *= this.within.data[at] / 255;
                }

                if (reach <= this.cover[at]) {
                    continue;
                }

                if (!this.options.erase) {
                    const colour = colourAt(px, py);

                    if (!colour) {
                        continue;
                    }

                    this.colour.set(colour, at * 4);
                }

                this.cover[at] = Math.min(1, reach);
                this.remake(at);
            }
        }

        this.grow(box);
    }

    /** Every pixel `how` says, by how much (0 to 255), painted in `colourAt`'s colour: a fill, a gradient. */
    fill(
        how: Mask | null,
        colourAt: (x: number, y: number) => Rgba | null,
    ): void {
        for (let py = 0; py < this.height; py++) {
            for (let px = 0; px < this.width; px++) {
                const at = py * this.width + px;
                let reach = how ? how.data[at] / 255 : 1;

                if (this.within) {
                    reach *= this.within.data[at] / 255;
                }

                const colour = reach > 0 ? colourAt(px, py) : null;
                this.cover[at] = colour ? reach : 0;

                if (colour) {
                    this.colour.set(colour, at * 4);
                }

                this.remake(at);
            }
        }

        this.grow({ x0: 0, y0: 0, x1: this.width, y1: this.height });
    }

    /** What the stroke reached, painted again in another colour: a heal worked out once it is drawn. */
    recolour(colourAt: (x: number, y: number) => Rgba | null) {
        const box = this.touched;

        if (!box) {
            return;
        }

        for (let py = box.y0; py < box.y1; py++) {
            for (let px = box.x0; px < box.x1; px++) {
                const at = py * this.width + px;

                if (this.cover[at] > 0) {
                    const colour = colourAt(px, py);

                    if (colour) {
                        this.colour.set(colour, at * 4);
                    } else {
                        this.cover[at] = 0;
                    }

                    this.remake(at);
                }
            }
        }

        this.dirty = { ...box };
    }

    /** How much of the stroke reached a pixel, 0 to 1. */
    reached(x: number, y: number) {
        return this.cover[y * this.width + x] ?? 0;
    }

    /** Where everything the stroke has reached lies. */
    bounds(): Box | null {
        return this.touched ? { ...this.touched } : null;
    }

    /**
     * A smudge: what is seen where the brush was (`from`) dragged to where
     * it is (`to`), `strength` of it, as a finger drags wet paint. Seen is
     * this layer over `under`.
     */
    smudge(
        from: Point,
        to: Point,
        radius: number,
        hardness: number,
        strength: number,
        under: Pixels | null,
    ) {
        const r = Math.ceil(radius);
        const side = r * 2 + 1;
        // What was under the brush, read before anything is painted over it
        const carried = new Uint8ClampedArray(side * side * 4);
        const pixel: Rgba = [0, 0, 0, 0];

        for (let oy = -r; oy <= r; oy++) {
            for (let ox = -r; ox <= r; ox++) {
                carried.set(
                    seenAt(this.out, under, from.x + ox, from.y + oy, pixel),
                    ((oy + r) * side + ox + r) * 4,
                );
            }
        }

        const cx = Math.round(to.x);
        const cy = Math.round(to.y);

        for (let oy = -r; oy <= r; oy++) {
            for (let ox = -r; ox <= r; ox++) {
                const px = cx + ox;
                const py = cy + oy;

                if (px < 0 || py < 0 || px >= this.width || py >= this.height) {
                    continue;
                }

                const at = py * this.width + px;
                let reach =
                    falloff(Math.hypot(ox, oy), radius, hardness) * strength;

                if (this.within) {
                    reach *= this.within.data[at] / 255;
                }

                if (reach > 0) {
                    over(
                        this.out.data,
                        at * 4,
                        this.out.data,
                        at * 4,
                        carried,
                        ((oy + r) * side + ox + r) * 4,
                        reach,
                    );
                    this.cover[at] = Math.max(this.cover[at], reach);
                }
            }
        }

        this.grow({
            x0: Math.max(0, cx - r),
            y0: Math.max(0, cy - r),
            x1: Math.min(this.width, cx + r + 1),
            y1: Math.min(this.height, cy + r + 1),
        });
    }

    /** What changed since this was last asked, to draw again; none when nothing did. */
    taken(): Box | null {
        const box = this.dirty;
        this.dirty = null;

        return box;
    }
}

// ---- what retouching makes of a colour

/** How light a colour is, 0 to 1. */
const lightness = (r: number, g: number, b: number) =>
    (0.299 * r + 0.587 * g + 0.114 * b) / 255;

const rangeWeight = (light: number, range: Range) =>
    range === 'shadows'
        ? (1 - light) ** 2
        : range === 'highlights'
          ? light ** 2
          : 1 - (2 * light - 1) ** 2;

/** A colour made lighter (dodge) or darker (burn), most in the tones `range` names. */
export const dodged = (
    colour: Rgba,
    exposure: number,
    range: Range,
    burn: boolean,
): Rgba => {
    const [r, g, b, a] = colour;
    const k = exposure * rangeWeight(lightness(r, g, b), range);
    const change = (value: number) =>
        burn ? value * (1 - k) : value + (255 - value) * k;

    return [change(r), change(g), change(b), a];
};

/** A colour's red eye taken out: kept as it is when it isn't red. */
export const redEyeFixed = (colour: Rgba): Rgba | null => {
    const [r, g, b, a] = colour;
    const others = (g + b) / 2;

    if (r < 60 || r < others * 1.5) {
        return null;
    }

    // The red made what the other two say, and the pupil darker
    return [others * 0.8, g * 0.8, b * 0.8, a];
};

/** A colour sharpened: further from its blurred self by `amount`. */
export const sharpened = (
    colour: Rgba,
    blurred: Rgba,
    amount: number,
): Rgba => [
    colour[0] + (colour[0] - blurred[0]) * amount,
    colour[1] + (colour[1] - blurred[1]) * amount,
    colour[2] + (colour[2] - blurred[2]) * amount,
    colour[3],
];

/**
 * A picture blurred: three box blurs across and down, which come close to a
 * Gaussian blur, `radius` pixels each.
 */
export const blurPixels = (pixels: Pixels, radius: number): Pixels => {
    const { width, height } = pixels;
    let from = new Float32Array(pixels.data);
    let to = new Float32Array(from.length);
    const r = Math.max(1, Math.round(radius));

    const pass = (across: boolean) => {
        const lines = across ? height : width;
        const length = across ? width : height;
        const step = across ? 4 : width * 4;

        for (let line = 0; line < lines; line++) {
            const start = across ? line * width * 4 : line * 4;

            for (let channel = 0; channel < 4; channel++) {
                let sum = 0;

                // The edge pixel stands in for what is past it
                for (let n = -r; n <= r; n++) {
                    sum +=
                        from[
                            start +
                                Math.min(length - 1, Math.max(0, n)) * step +
                                channel
                        ];
                }

                for (let n = 0; n < length; n++) {
                    to[start + n * step + channel] = sum / (r * 2 + 1);
                    const leaving = Math.max(0, n - r);
                    const coming = Math.min(length - 1, n + r + 1);
                    sum +=
                        from[start + coming * step + channel] -
                        from[start + leaving * step + channel];
                }
            }
        }

        [from, to] = [to, from];
    };

    for (let n = 0; n < 3; n++) {
        pass(true);
        pass(false);
    }

    return { width, height, data: new Uint8ClampedArray(from) };
};

/**
 * The spot healing brush: what a stroke covers made again from somewhere
 * near that looks most like what is round it, its colour then brought to
 * meet the colour round its edge smoothly (as Photoshop's healing does), so
 * no seam shows. Answers the healed colour of each pixel the stroke covers
 * in `box`, or none when nowhere near will do.
 */
export const healed = (
    seen: Pixels,
    covers: (x: number, y: number) => boolean,
    box: Box,
): ((x: number, y: number) => Rgba) | null => {
    const { width, height, data } = seen;
    const bw = box.x1 - box.x0;
    const bh = box.y1 - box.y0;
    // A ring of what is round it, to match and to meet
    const ring = Math.max(2, Math.round(Math.max(bw, bh) * 0.25));
    const x0 = Math.max(0, box.x0 - ring);
    const y0 = Math.max(0, box.y0 - ring);
    const x1 = Math.min(width, box.x1 + ring);
    const y1 = Math.min(height, box.y1 + ring);
    const w = x1 - x0;
    const h = y1 - y0;
    const inside = new Uint8Array(w * h);

    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            inside[y * w + x] = covers(x + x0, y + y0) ? 1 : 0;
        }
    }

    // Where to take it from: round about, as far as it is wide, and twice
    const reach = Math.max(bw, bh) + ring;
    let best: { dx: number; dy: number; cost: number } | null = null;

    for (const far of [1, 1.6, 2.4]) {
        for (let n = 0; n < 16; n++) {
            const angle = (n * Math.PI) / 8;
            const dx = Math.round(Math.cos(angle) * reach * far);
            const dy = Math.round(Math.sin(angle) * reach * far);

            if (
                x0 + dx < 0 ||
                y0 + dy < 0 ||
                x1 + dx > width ||
                y1 + dy > height
            ) {
                continue;
            }

            let cost = 0;
            let count = 0;

            for (let y = 0; y < h; y += 2) {
                for (let x = 0; x < w; x += 2) {
                    const there = ((y + y0 + dy) * width + x + x0 + dx) * 4;

                    // What it would cover must not be the spot itself
                    if (inside[y * w + x]) {
                        const sx = x + dx;
                        const sy = y + dy;

                        if (
                            sx >= 0 &&
                            sy >= 0 &&
                            sx < w &&
                            sy < h &&
                            inside[sy * w + sx]
                        ) {
                            cost += 1e9;
                        }

                        continue;
                    }

                    const here = ((y + y0) * width + x + x0) * 4;

                    for (let channel = 0; channel < 3; channel++) {
                        const difference =
                            data[here + channel] - data[there + channel];
                        cost += difference * difference;
                    }

                    count++;
                }
            }

            cost = count ? cost / count : Infinity;

            if (!best || cost < best.cost) {
                best = { dx, dy, cost };
            }
        }
    }

    if (!best) {
        return null;
    }

    const { dx, dy } = best;
    // What differs between here and there, known round the edge, filled in
    // smoothly inside (a membrane: each the average of its neighbours)
    const differ = new Float32Array(w * h * 3);
    const mean = [0, 0, 0];
    let edge = 0;

    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            if (inside[y * w + x]) {
                continue;
            }

            const here = ((y + y0) * width + x + x0) * 4;
            const there = ((y + y0 + dy) * width + x + x0 + dx) * 4;

            for (let channel = 0; channel < 3; channel++) {
                const d = data[here + channel] - data[there + channel];
                differ[(y * w + x) * 3 + channel] = d;
                mean[channel] += d;
            }

            edge++;
        }
    }

    for (let at = 0; at < w * h; at++) {
        if (inside[at]) {
            for (let channel = 0; channel < 3; channel++) {
                differ[at * 3 + channel] = edge ? mean[channel] / edge : 0;
            }
        }
    }

    const rounds = Math.min(400, Math.max(60, Math.max(w, h) * 3));

    for (let round = 0; round < rounds; round++) {
        for (let y = 1; y < h - 1; y++) {
            for (let x = 1; x < w - 1; x++) {
                const at = y * w + x;

                if (!inside[at]) {
                    continue;
                }

                for (let channel = 0; channel < 3; channel++) {
                    const average =
                        (differ[(at - 1) * 3 + channel] +
                            differ[(at + 1) * 3 + channel] +
                            differ[(at - w) * 3 + channel] +
                            differ[(at + w) * 3 + channel]) /
                        4;
                    // Over-relaxed, to settle in fewer rounds
                    const was = differ[at * 3 + channel];
                    differ[at * 3 + channel] = was + 1.8 * (average - was);
                }
            }
        }
    }

    return (x: number, y: number): Rgba => {
        const lx = Math.min(w - 1, Math.max(0, x - x0));
        const ly = Math.min(h - 1, Math.max(0, y - y0));
        const there = ((y + dy) * width + x + dx) * 4;
        const d = (ly * w + lx) * 3;

        return [
            data[there] + differ[d],
            data[there + 1] + differ[d + 1],
            data[there + 2] + differ[d + 2],
            255,
        ];
    };
};

export type GradientKind = 'linear' | 'radial';

/** A gradient's colour at each pixel, from `from` (colour a) to `to` (colour b). */
export const gradientAt =
    (kind: GradientKind, from: Point, to: Point, a: Rgba, b: Rgba) =>
    (x: number, y: number): Rgba => {
        const dx = to.x - from.x;
        const dy = to.y - from.y;
        const length = Math.hypot(dx, dy) || 1;
        const t = Math.min(
            1,
            Math.max(
                0,
                kind === 'radial'
                    ? Math.hypot(x + 0.5 - from.x, y + 0.5 - from.y) / length
                    : ((x + 0.5 - from.x) * dx + (y + 0.5 - from.y) * dy) /
                          (length * length),
            ),
        );

        return [
            a[0] + (b[0] - a[0]) * t,
            a[1] + (b[1] - a[1]) * t,
            a[2] + (b[2] - a[2]) * t,
            a[3] + (b[3] - a[3]) * t,
        ];
    };

/** A layer's pixels seen over what is under it. */
export const composite = (under: Pixels, layer: Pixels): Pixels => {
    const out = blankPixels(under.width, under.height);

    for (let at = 0; at < out.data.length; at += 4) {
        over(out.data, at, under.data, at, layer.data, at, 1);
    }

    return out;
};
