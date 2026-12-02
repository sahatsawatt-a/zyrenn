// The photo editor's effects shelf: overlays drawn here in code (no
// pictures of anyone else's, so nothing to license) -- light leaks, a lens
// flare, bokeh, sun rays, film grain, dust and scratches, paper, grunge,
// rain, snow, fog, colour washes -- each added as a paint layer with its
// blend and opacity already set, to be moved, faded, masked or thrown away
// like any other; and looks that are filters on the photo itself (duotones,
// black and white). Each is drawn at any size from a seed, so the shelf
// shows it small on the photo and adds it at the photo's size.

import type { Filter } from './filters';
import type { Blend } from './layers';

export type EffectGroup = 'light' | 'texture' | 'weather' | 'colour' | 'look';

export const EFFECT_GROUPS: { id: EffectGroup; label: string }[] = [
    { id: 'light', label: 'Light' },
    { id: 'texture', label: 'Texture' },
    { id: 'weather', label: 'Weather' },
    { id: 'colour', label: 'Colour' },
    { id: 'look', label: 'Looks' },
];

type Draw = (
    context: CanvasRenderingContext2D,
    width: number,
    height: number,
    random: () => number,
) => void;

export interface Effect {
    id: string;
    label: string;
    group: EffectGroup;
    /** An overlay: drawn, then laid over the photo so. */
    draw?: Draw;
    blend?: Blend;
    /** 0 to 1. */
    opacity?: number;
    /** A look: a filter put on the photo itself. */
    filter?: Partial<Filter> & Pick<Filter, 'kind'>;
}

/** The same numbers from the same seed, each 0 to 1. */
export const seeded = (seed: number) => {
    let state = seed >>> 0 || 1;

    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);

        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
};

const rgba = (rgb: [number, number, number], alpha: number) =>
    `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})`;

/** A soft round glow of a colour, fading to nothing at `radius`. */
const glow = (
    context: CanvasRenderingContext2D,
    x: number,
    y: number,
    radius: number,
    rgb: [number, number, number],
    alpha: number,
) => {
    const fade = context.createRadialGradient(x, y, 0, x, y, radius);
    fade.addColorStop(0, rgba(rgb, alpha));
    fade.addColorStop(0.45, rgba(rgb, alpha * 0.45));
    fade.addColorStop(1, rgba(rgb, 0));
    context.fillStyle = fade;
    context.fillRect(x - radius, y - radius, radius * 2, radius * 2);
};

/** Light leaks: glows of warm colour from the edges of the frame. */
const leak =
    (
        colours: [number, number, number][],
        from: 'left' | 'top-right' | 'bottom-left',
    ): Draw =>
    (context, width, height, random) => {
        const side = Math.max(width, height);

        colours.forEach((rgb, n) => {
            const along = 0.15 + random() * 0.7;
            const [x, y] =
                from === 'left'
                    ? [-side * 0.1, height * along]
                    : from === 'top-right'
                      ? [width * (0.6 + random() * 0.5), -side * 0.05]
                      : [width * along * 0.6, height * 1.05];
            glow(
                context,
                x,
                y,
                side * (0.45 + random() * 0.35 - n * 0.05),
                rgb,
                0.85,
            );
        });
    };

/** Dark under Screen shows nothing: what is drawn on it is all that shows. */
const dark = (
    context: CanvasRenderingContext2D,
    width: number,
    height: number,
) => {
    context.fillStyle = '#000000';
    context.fillRect(0, 0, width, height);
};

const flare: Draw = (context, width, height, random) => {
    dark(context, width, height);
    const side = Math.min(width, height);
    const x = width * (0.15 + random() * 0.3);
    const y = height * (0.12 + random() * 0.2);
    glow(context, x, y, side * 0.55, [255, 170, 80], 0.8);
    glow(context, x, y, side * 0.12, [255, 250, 235], 1);
    // A streak across, and ghosts along the line through the middle
    context.save();
    context.translate(x, y);
    context.scale(1, 0.03);
    glow(context, 0, 0, side * 0.9, [255, 220, 190], 0.7);
    context.restore();
    const towards = { x: width / 2 - x, y: height / 2 - y };

    for (const [at, size, rgb] of [
        [0.6, 0.05, [120, 200, 255]],
        [1.1, 0.09, [180, 255, 160]],
        [1.5, 0.04, [255, 160, 220]],
        [1.9, 0.14, [140, 170, 255]],
    ] as [number, number, [number, number, number]][]) {
        context.beginPath();
        context.arc(
            x + towards.x * at,
            y + towards.y * at,
            side * size,
            0,
            Math.PI * 2,
        );
        context.fillStyle = rgba(rgb, 0.18);
        context.fill();
    }
};

const bokeh: Draw = (context, width, height, random) => {
    dark(context, width, height);
    const side = Math.min(width, height);
    const colours: [number, number, number][] = [
        [255, 214, 150],
        [255, 170, 120],
        [255, 240, 200],
        [200, 220, 255],
    ];
    context.filter = `blur(${Math.max(0.5, side * 0.004)}px)`;

    for (let n = 0; n < 70; n++) {
        const radius = side * (0.01 + random() * 0.05);
        context.beginPath();
        context.arc(
            random() * width,
            random() * height,
            radius,
            0,
            Math.PI * 2,
        );
        context.fillStyle = rgba(
            colours[n % colours.length],
            0.12 + random() * 0.35,
        );
        context.fill();
    }

    context.filter = 'none';
};

const rays: Draw = (context, width, height, random) => {
    dark(context, width, height);
    const side = Math.max(width, height);
    const x = width * (0.05 + random() * 0.25);
    const y = -side * 0.05;
    context.filter = `blur(${Math.max(1, side * 0.012)}px)`;

    for (let n = 0; n < 9; n++) {
        const angle = Math.PI * (0.15 + (n / 9) * 0.45 + random() * 0.04);
        const spread = 0.02 + random() * 0.03;
        const far = side * 1.6;
        const fade = context.createLinearGradient(
            x,
            y,
            x + Math.cos(angle) * far,
            y + Math.sin(angle) * far,
        );
        fade.addColorStop(0, 'rgba(255, 244, 214, 0.55)');
        fade.addColorStop(1, 'rgba(255, 244, 214, 0)');
        context.beginPath();
        context.moveTo(x, y);
        context.lineTo(
            x + Math.cos(angle - spread) * far,
            y + Math.sin(angle - spread) * far,
        );
        context.lineTo(
            x + Math.cos(angle + spread) * far,
            y + Math.sin(angle + spread) * far,
        );
        context.closePath();
        context.fillStyle = fade;
        context.fill();
    }

    context.filter = 'none';
    glow(context, x, y + side * 0.05, side * 0.35, [255, 236, 190], 0.6);
};

/** Pixels of noise round a grey, as film's grain. */
const grain: Draw = (context, width, height, random) => {
    const image = context.createImageData(width, height);

    for (let at = 0; at < image.data.length; at += 4) {
        const value = 128 + (random() - 0.5) * 120;
        image.data[at] = image.data[at + 1] = image.data[at + 2] = value;
        image.data[at + 3] = 255;
    }

    context.putImageData(image, 0, 0);
};

const dust: Draw = (context, width, height, random) => {
    dark(context, width, height);
    const side = Math.min(width, height);

    for (let n = 0; n < 260; n++) {
        context.beginPath();
        context.arc(
            random() * width,
            random() * height,
            side * (0.0008 + random() * random() * 0.004),
            0,
            Math.PI * 2,
        );
        context.fillStyle = `rgba(255, 255, 255, ${0.3 + random() * 0.6})`;
        context.fill();
    }

    // A few hairs
    context.lineWidth = Math.max(0.5, side * 0.0012);

    for (let n = 0; n < 6; n++) {
        const x = random() * width;
        const y = random() * height;
        const reach = side * (0.03 + random() * 0.06);
        context.beginPath();
        context.moveTo(x, y);
        context.bezierCurveTo(
            x + (random() - 0.5) * reach,
            y + (random() - 0.5) * reach,
            x + (random() - 0.5) * reach,
            y + (random() - 0.5) * reach,
            x + (random() - 0.5) * reach * 2,
            y + (random() - 0.5) * reach * 2,
        );
        context.strokeStyle = `rgba(255, 255, 255, ${0.4 + random() * 0.4})`;
        context.stroke();
    }
};

const scratches: Draw = (context, width, height, random) => {
    dark(context, width, height);
    const side = Math.min(width, height);

    for (let n = 0; n < 24; n++) {
        const x = random() * width;
        const top = random() * height * 0.6;
        context.beginPath();
        context.moveTo(x, top);
        context.lineTo(
            x + (random() - 0.5) * side * 0.02,
            top + height * (0.2 + random() * 0.8),
        );
        context.lineWidth = Math.max(0.5, side * (0.0006 + random() * 0.0015));
        context.strokeStyle = `rgba(255, 255, 255, ${0.15 + random() * 0.45})`;
        context.stroke();
    }
};

/** Light under Multiply shows nothing: what is darker on it is all that shows. */
const paper: Draw = (context, width, height, random) => {
    const image = context.createImageData(width, height);

    for (let at = 0; at < image.data.length; at += 4) {
        const fibre = (random() - 0.5) * 26;
        image.data[at] = 246 + fibre;
        image.data[at + 1] = 238 + fibre;
        image.data[at + 2] = 220 + fibre;
        image.data[at + 3] = 255;
    }

    context.putImageData(image, 0, 0);
    // Darker towards its edges, as an old print
    const side = Math.max(width, height);
    const edge = context.createRadialGradient(
        width / 2,
        height / 2,
        side * 0.3,
        width / 2,
        height / 2,
        side * 0.75,
    );
    edge.addColorStop(0, 'rgba(190, 160, 120, 0)');
    edge.addColorStop(1, 'rgba(190, 160, 120, 0.55)');
    context.fillStyle = edge;
    context.fillRect(0, 0, width, height);
};

const grunge: Draw = (context, width, height, random) => {
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, width, height);
    const side = Math.min(width, height);
    context.filter = `blur(${Math.max(1, side * 0.01)}px)`;

    for (let n = 0; n < 90; n++) {
        const x = random() * width;
        const y = random() * height;
        // More at the edges than in the middle
        const far = Math.hypot(x / width - 0.5, y / height - 0.5);
        context.beginPath();
        context.arc(x, y, side * (0.01 + random() * 0.06), 0, Math.PI * 2);
        context.fillStyle = `rgba(60, 45, 30, ${(0.08 + random() * 0.2) * (0.4 + far * 1.6)})`;
        context.fill();
    }

    context.filter = 'none';
};

const rain: Draw = (context, width, height, random) => {
    dark(context, width, height);
    const side = Math.min(width, height);
    const slant = 0.25;
    context.lineCap = 'round';

    for (let n = 0; n < 900; n++) {
        const x = random() * width * 1.3 - width * 0.15;
        const y = random() * height;
        const length = side * (0.02 + random() * 0.05);
        context.beginPath();
        context.moveTo(x, y);
        context.lineTo(x - length * slant, y + length);
        context.lineWidth = Math.max(0.5, side * (0.0008 + random() * 0.001));
        context.strokeStyle = `rgba(220, 230, 255, ${0.15 + random() * 0.35})`;
        context.stroke();
    }
};

const snow: Draw = (context, width, height, random) => {
    dark(context, width, height);
    const side = Math.min(width, height);

    // Far flakes small and sharp, near ones large and soft
    for (const [count, size, blur] of [
        [500, 0.002, 0],
        [140, 0.005, 0.002],
        [30, 0.011, 0.006],
    ] as const) {
        context.filter = blur ? `blur(${side * blur}px)` : 'none';

        for (let n = 0; n < count; n++) {
            context.beginPath();
            context.arc(
                random() * width,
                random() * height,
                side * size * (0.5 + random()),
                0,
                Math.PI * 2,
            );
            context.fillStyle = `rgba(255, 255, 255, ${0.5 + random() * 0.5})`;
            context.fill();
        }
    }

    context.filter = 'none';
};

const fog: Draw = (context, width, height, random) => {
    dark(context, width, height);
    const side = Math.max(width, height);

    for (let n = 0; n < 26; n++) {
        // Thicker low down
        const y = height * (0.45 + Math.pow(random(), 0.6) * 0.65);
        glow(
            context,
            random() * width,
            y,
            side * (0.15 + random() * 0.2),
            [235, 238, 242],
            0.35,
        );
    }
};

const fill =
    (colour: string): Draw =>
    (context, width, height) => {
        context.fillStyle = colour;
        context.fillRect(0, 0, width, height);
    };

const wash =
    (top: string, bottom: string): Draw =>
    (context, width, height) => {
        const fade = context.createLinearGradient(0, 0, 0, height);
        fade.addColorStop(0, top);
        fade.addColorStop(1, bottom);
        context.fillStyle = fade;
        context.fillRect(0, 0, width, height);
    };

const vignette: Draw = (context, width, height) => {
    const side = Math.max(width, height);
    const edge = context.createRadialGradient(
        width / 2,
        height / 2,
        side * 0.25,
        width / 2,
        height / 2,
        side * 0.75,
    );
    edge.addColorStop(0, '#ffffff');
    edge.addColorStop(1, '#1a1a1a');
    context.fillStyle = edge;
    context.fillRect(0, 0, width, height);
};

export const EFFECTS: Effect[] = [
    {
        id: 'leak-warm',
        label: 'Warm leak',
        group: 'light',
        blend: 'screen',
        opacity: 0.85,
        draw: leak(
            [
                [255, 110, 40],
                [255, 60, 80],
                [255, 200, 90],
            ],
            'left',
        ),
    },
    {
        id: 'leak-rose',
        label: 'Rose leak',
        group: 'light',
        blend: 'screen',
        opacity: 0.8,
        draw: leak(
            [
                [255, 90, 170],
                [170, 80, 255],
            ],
            'top-right',
        ),
    },
    {
        id: 'leak-gold',
        label: 'Golden hour',
        group: 'light',
        blend: 'screen',
        opacity: 0.8,
        draw: leak(
            [
                [255, 190, 80],
                [255, 140, 40],
            ],
            'bottom-left',
        ),
    },
    {
        id: 'flare',
        label: 'Lens flare',
        group: 'light',
        blend: 'screen',
        opacity: 1,
        draw: flare,
    },
    {
        id: 'bokeh',
        label: 'Bokeh',
        group: 'light',
        blend: 'screen',
        opacity: 0.9,
        draw: bokeh,
    },
    {
        id: 'rays',
        label: 'Sun rays',
        group: 'light',
        blend: 'screen',
        opacity: 0.8,
        draw: rays,
    },
    {
        id: 'grain',
        label: 'Film grain',
        group: 'texture',
        blend: 'overlay',
        opacity: 0.45,
        draw: grain,
    },
    {
        id: 'dust',
        label: 'Dust',
        group: 'texture',
        blend: 'screen',
        opacity: 0.85,
        draw: dust,
    },
    {
        id: 'scratches',
        label: 'Scratches',
        group: 'texture',
        blend: 'screen',
        opacity: 0.8,
        draw: scratches,
    },
    {
        id: 'paper',
        label: 'Old paper',
        group: 'texture',
        blend: 'multiply',
        opacity: 0.9,
        draw: paper,
    },
    {
        id: 'grunge',
        label: 'Grunge',
        group: 'texture',
        blend: 'multiply',
        opacity: 0.85,
        draw: grunge,
    },
    {
        id: 'rain',
        label: 'Rain',
        group: 'weather',
        blend: 'screen',
        opacity: 0.8,
        draw: rain,
    },
    {
        id: 'snow',
        label: 'Snow',
        group: 'weather',
        blend: 'screen',
        opacity: 1,
        draw: snow,
    },
    {
        id: 'fog',
        label: 'Fog',
        group: 'weather',
        blend: 'screen',
        opacity: 0.8,
        draw: fog,
    },
    {
        id: 'tint-warm',
        label: 'Warm',
        group: 'colour',
        blend: 'soft-light',
        opacity: 0.6,
        draw: fill('#ff9a3c'),
    },
    {
        id: 'tint-cool',
        label: 'Cool',
        group: 'colour',
        blend: 'soft-light',
        opacity: 0.6,
        draw: fill('#22b8cf'),
    },
    {
        id: 'sunset',
        label: 'Sunset',
        group: 'colour',
        blend: 'overlay',
        opacity: 0.6,
        draw: wash('#ff5e62', '#7b2ff7'),
    },
    {
        id: 'fade',
        label: 'Matte fade',
        group: 'colour',
        blend: 'lighten',
        opacity: 0.5,
        draw: fill('#3b3552'),
    },
    {
        id: 'vignette',
        label: 'Dark edges',
        group: 'colour',
        blend: 'multiply',
        opacity: 0.8,
        draw: vignette,
    },
    {
        id: 'duo-dusk',
        label: 'Dusk duotone',
        group: 'look',
        filter: { kind: 'duotone', dark: '#2d1b69', light: '#f9a8d4' },
    },
    {
        id: 'duo-ocean',
        label: 'Ocean duotone',
        group: 'look',
        filter: { kind: 'duotone', dark: '#0c4a6e', light: '#a7f3d0' },
    },
    {
        id: 'duo-sun',
        label: 'Sun duotone',
        group: 'look',
        filter: { kind: 'duotone', dark: '#7c2d12', light: '#fde68a' },
    },
    {
        id: 'noir',
        label: 'Black and white',
        group: 'look',
        filter: { kind: 'duotone', dark: '#000000', light: '#ffffff' },
    },
];

/** An overlay drawn at a size, from a seed. */
export const drawEffect = (
    effect: Effect,
    width: number,
    height: number,
    seed: number,
): HTMLCanvasElement => {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width));
    canvas.height = Math.max(1, Math.round(height));
    effect.draw?.(
        canvas.getContext('2d')!,
        canvas.width,
        canvas.height,
        seeded(seed),
    );

    return canvas;
};
