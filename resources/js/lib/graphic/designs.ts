// Graphics, the Media app's designs (as Canva makes them): pages at a size,
// each a background and the photo editor's layers placed in the graphic's
// pixels. Kept by the server as GraphicPages says; made here at a size,
// from a template, or again at another size.

import { newShape, newText } from './layers';
import type { Layer, Layers, ShapeLayer, TextLayer } from './layers';

export interface Background {
    colour: string;
    /** Faded to from the colour, top to bottom. */
    fade?: string;
    /** A Drive picture over all of it, `/drive/files/<ref>`. */
    photo?: string;
}

export interface Page {
    id: string;
    background: Background;
    layers: Layers;
}

export interface Size {
    width: number;
    height: number;
}

export const MOST_PAGES = 30;
export const SIDES = { least: 16, most: 8000 };

/** Sizes a design starts at, as the places it goes ask for them. */
export const SIZES: {
    id: string;
    label: string;
    group: string;
    width: number;
    height: number;
}[] = [
    {
        id: 'ig-post',
        label: 'Instagram post',
        group: 'Social',
        width: 1080,
        height: 1080,
    },
    {
        id: 'ig-portrait',
        label: 'Instagram portrait',
        group: 'Social',
        width: 1080,
        height: 1350,
    },
    {
        id: 'story',
        label: 'Story or reel (Instagram, Facebook)',
        group: 'Social',
        width: 1080,
        height: 1920,
    },
    {
        id: 'fb-post',
        label: 'Facebook post',
        group: 'Social',
        width: 1200,
        height: 630,
    },
    {
        id: 'linkedin',
        label: 'LinkedIn post',
        group: 'Social',
        width: 1200,
        height: 627,
    },
    {
        id: 'x-post',
        label: 'X (Twitter) post',
        group: 'Social',
        width: 1600,
        height: 900,
    },
    {
        id: 'yt-thumb',
        label: 'YouTube thumbnail',
        group: 'Video',
        width: 1280,
        height: 720,
    },
    {
        id: 'slide',
        label: 'Presentation slide (16:9)',
        group: 'Work',
        width: 1920,
        height: 1080,
    },
    {
        id: 'a4',
        label: 'A4 page (portrait)',
        group: 'Print',
        width: 2480,
        height: 3508,
    },
    {
        id: 'a4-land',
        label: 'A4 page (landscape)',
        group: 'Print',
        width: 3508,
        height: 2480,
    },
    {
        id: 'poster',
        label: 'Poster (A3)',
        group: 'Print',
        width: 3508,
        height: 4961,
    },
    {
        id: 'card',
        label: 'Business card',
        group: 'Print',
        width: 1050,
        height: 600,
    },
];

/** An A4 page in PDF points, the size a page of a graphic is printed at, its shape kept. */
export const pdfPageSize = (size: Size) => {
    const long = 842;

    return size.width >= size.height
        ? { width: long, height: Math.round((long * size.height) / size.width) }
        : {
              width: Math.round((long * size.width) / size.height),
              height: long,
          };
};

const newId = () => Math.random().toString(36).slice(2, 10);

export const newPage = (
    size: Size,
    background: Background = { colour: '#ffffff' },
): Page => ({
    id: newId(),
    background,
    layers: { size: { ...size }, items: [] },
});

/** A page again, under new ids, its layers too. */
export const copyPage = (page: Page): Page => {
    const copy = JSON.parse(JSON.stringify(page)) as Page;

    return {
        ...copy,
        id: newId(),
        layers: {
            ...copy.layers,
            items: copy.layers.items.map((layer) => ({
                ...layer,
                id: newId(),
            })),
        },
    };
};

/**
 * Pages made again at another size, as Canva's resize does: each layer kept
 * where it was across and down the page, and scaled as much as the page
 * shrank or grew the less of the two ways, so nothing is stretched.
 */
export const resizePages = (pages: Page[], to: Size): Page[] =>
    pages.map((page) => {
        const from = page.layers.size;
        const across = to.width / from.width;
        const down = to.height / from.height;
        const scale = Math.min(across, down);

        return {
            ...copyPage(page),
            layers: {
                ...page.layers,
                size: { ...to },
                items: page.layers.items.map((layer) => {
                    const moved = {
                        ...JSON.parse(JSON.stringify(layer)),
                        id: newId(),
                        x: layer.x * across,
                        y: layer.y * down,
                    } as Layer;

                    // A paint layer lies over the whole page: it is stretched to cover it
                    if (moved.kind === 'paint') {
                        return {
                            ...moved,
                            scaleX: layer.scaleX * across,
                            scaleY: layer.scaleY * down,
                        };
                    }

                    if (moved.kind === 'text') {
                        return {
                            ...moved,
                            size: Math.max(4, Math.round(moved.size * scale)),
                            width: Math.round(moved.width * scale),
                        };
                    }

                    return {
                        ...moved,
                        scaleX: layer.scaleX * scale,
                        scaleY: layer.scaleY * scale,
                    };
                }),
            },
        };
    });

// ---- templates: words and shapes only, placed by fractions of the page, so
// each fits any size

interface Placing {
    /** Where its middle is, as fractions of the page. */
    at: [number, number];
}

const words = (
    size: Size,
    text: string,
    settings: Partial<TextLayer> & Placing & { scale: number; across?: number },
): TextLayer => {
    const { at, scale, across = 0.84, ...rest } = settings;
    const short = Math.min(size.width, size.height);

    return {
        ...newText(size, text),
        x: size.width * at[0],
        y: size.height * at[1],
        size: Math.round(short * scale),
        width: Math.round(size.width * across),
        shadow: false,
        ...rest,
    };
};

const shape = (
    size: Size,
    kind: ShapeLayer['shape'],
    settings: Partial<ShapeLayer> & Placing & { across: number; down?: number },
): ShapeLayer => {
    const { at, across, down, ...rest } = settings;

    return {
        ...newShape(size, kind),
        x: size.width * at[0],
        y: size.height * at[1],
        width: Math.round(size.width * across),
        height: Math.round(
            down === undefined ? size.width * across : size.height * down,
        ),
        ...rest,
    };
};

export interface Template {
    id: string;
    label: string;
    make: (size: Size) => Page;
}

const page = (size: Size, background: Background, items: Layer[]): Page => ({
    id: newId(),
    background,
    layers: { size: { ...size }, items },
});

export const TEMPLATES: Template[] = [
    {
        id: 'sale',
        label: 'Big sale',
        make: (size) =>
            page(size, { colour: '#f59e0b', fade: '#ef4444' }, [
                shape(size, 'star', {
                    at: [0.8, 0.2],
                    across: 0.26,
                    fill: '#fde047',
                    stroke: null,
                }),
                words(size, 'SALE', {
                    at: [0.5, 0.42],
                    scale: 0.26,
                    font: 'display',
                    bold: true,
                    colour: '#ffffff',
                    name: 'Title',
                }),
                words(size, 'ลดสูงสุด 50%', {
                    at: [0.5, 0.6],
                    scale: 0.08,
                    font: 'display',
                    bold: true,
                    colour: '#fff7ed',
                    name: 'Offer',
                }),
                words(size, 'This weekend only · Shop now', {
                    at: [0.5, 0.86],
                    scale: 0.04,
                    font: 'modern',
                    bold: false,
                    colour: '#ffffff',
                    name: 'Footer',
                }),
            ]),
    },
    {
        id: 'quote',
        label: 'Quote',
        make: (size) =>
            page(size, { colour: '#fdf6ec' }, [
                words(size, '“', {
                    at: [0.5, 0.22],
                    scale: 0.24,
                    font: 'elegant',
                    bold: true,
                    colour: '#d97706',
                    name: 'Mark',
                }),
                words(size, 'Small steps every day add up to big things.', {
                    at: [0.5, 0.48],
                    scale: 0.075,
                    font: 'elegant',
                    italic: true,
                    bold: false,
                    colour: '#1f2937',
                    lineHeight: 1.25,
                    across: 0.76,
                    name: 'Quote',
                }),
                shape(size, 'line', {
                    at: [0.5, 0.7],
                    across: 0.16,
                    down: 0,
                    stroke: '#d97706',
                    strokeWidth: 4,
                }),
                words(size, 'Your name', {
                    at: [0.5, 0.77],
                    scale: 0.04,
                    font: 'modern',
                    bold: true,
                    colour: '#6b7280',
                    name: 'Author',
                }),
            ]),
    },
    {
        id: 'event',
        label: 'Event',
        make: (size) =>
            page(size, { colour: '#0f172a', fade: '#312e81' }, [
                shape(size, 'ellipse', {
                    at: [0.85, 0.12],
                    across: 0.5,
                    fill: '#7c3aed',
                    opacity: 0.45,
                    stroke: null,
                }),
                words(size, 'SAT 14 DEC · 7 PM', {
                    at: [0.5, 0.25],
                    scale: 0.045,
                    font: 'modern',
                    bold: true,
                    colour: '#a5b4fc',
                    spacing: 200,
                    name: 'When',
                }),
                words(size, 'Night Market Live', {
                    at: [0.5, 0.45],
                    scale: 0.12,
                    font: 'display',
                    bold: true,
                    colour: '#ffffff',
                    name: 'Title',
                }),
                words(size, 'Music · food · friends\nBangkok', {
                    at: [0.5, 0.65],
                    scale: 0.05,
                    font: 'modern',
                    bold: false,
                    colour: '#e2e8f0',
                    lineHeight: 1.3,
                    name: 'Details',
                }),
                shape(size, 'rect', {
                    at: [0.5, 0.84],
                    across: 0.42,
                    down: 0.08,
                    fill: '#f472b6',
                    radius: Math.round(size.height * 0.04),
                    stroke: null,
                }),
                words(size, 'Book a table', {
                    at: [0.5, 0.84],
                    scale: 0.042,
                    font: 'modern',
                    bold: true,
                    colour: '#ffffff',
                    name: 'Button',
                }),
            ]),
    },
    {
        id: 'news',
        label: 'Announcement',
        make: (size) =>
            page(size, { colour: '#7c3aed', fade: '#4f46e5' }, [
                shape(size, 'star', {
                    at: [0.22, 0.2],
                    across: 0.2,
                    fill: '#fde047',
                    stroke: null,
                    angle: -12,
                }),
                words(size, 'NEW', {
                    at: [0.22, 0.2],
                    scale: 0.05,
                    font: 'display',
                    bold: true,
                    colour: '#4c1d95',
                    angle: -12,
                    across: 0.2,
                    name: 'Badge',
                }),
                words(size, 'Something new is here', {
                    at: [0.5, 0.48],
                    scale: 0.1,
                    font: 'display',
                    bold: true,
                    colour: '#ffffff',
                    name: 'Title',
                }),
                words(
                    size,
                    'Tell people what it is and why they will love it.',
                    {
                        at: [0.5, 0.68],
                        scale: 0.045,
                        font: 'modern',
                        bold: false,
                        colour: '#ede9fe',
                        across: 0.72,
                        name: 'Body',
                    },
                ),
            ]),
    },
    {
        id: 'tips',
        label: 'Tips list',
        make: (size) =>
            page(size, { colour: '#ffffff' }, [
                shape(size, 'rect', {
                    at: [0.5, 0.06],
                    across: 1,
                    down: 0.12,
                    fill: '#0d9488',
                    stroke: null,
                }),
                words(size, '3 tips for better photos', {
                    at: [0.5, 0.22],
                    scale: 0.075,
                    font: 'display',
                    bold: true,
                    colour: '#0f172a',
                    name: 'Title',
                }),
                words(
                    size,
                    '1  Shoot near a window\n2  Hold still, breathe out\n3  Fill the frame',
                    {
                        at: [0.5, 0.55],
                        scale: 0.055,
                        font: 'modern',
                        bold: false,
                        colour: '#334155',
                        align: 'left',
                        lineHeight: 1.6,
                        across: 0.72,
                        name: 'Tips',
                    },
                ),
                words(size, '@yourname', {
                    at: [0.5, 0.9],
                    scale: 0.035,
                    font: 'modern',
                    bold: true,
                    colour: '#0d9488',
                    name: 'Handle',
                }),
            ]),
    },
    {
        id: 'thanks',
        label: 'Thank you',
        make: (size) =>
            page(size, { colour: '#fce7f3', fade: '#e0e7ff' }, [
                words(size, 'ขอบคุณ', {
                    at: [0.5, 0.4],
                    scale: 0.17,
                    font: 'hand',
                    bold: true,
                    colour: '#be185d',
                    name: 'Thai',
                }),
                words(size, 'Thank you', {
                    at: [0.5, 0.58],
                    scale: 0.09,
                    font: 'hand',
                    bold: true,
                    colour: '#6d28d9',
                    name: 'English',
                }),
                words(size, '💜 ✨ 💜', {
                    at: [0.5, 0.75],
                    scale: 0.07,
                    font: 'sans',
                    bold: false,
                    colour: '#000000',
                    name: 'Hearts',
                }),
            ]),
    },
];

/** Stickers: emoji, laid on as words so they stay sharp at any size. */
export const STICKERS = [
    '⭐',
    '❤️',
    '🔥',
    '✨',
    '🎉',
    '✅',
    '👍',
    '📍',
    '💬',
    '🛒',
    '☕',
    '🌸',
    '🌈',
    '⚡',
    '🏷️',
    '📣',
    '🎁',
    '💯',
    '😊',
    '🙏',
];

/** A sticker in the middle of the page, an eighth of it across. */
export const newSticker = (size: Size, emoji: string): TextLayer => ({
    ...newText(size, emoji),
    name: `Sticker ${emoji}`,
    size: Math.round(Math.min(size.width, size.height) / 8),
    width: Math.round(Math.min(size.width, size.height) / 5),
    bold: false,
    shadow: false,
    colour: '#000000',
});

/** Words of a kind, in the middle of the page. */
export const newWords = (
    size: Size,
    kind: 'heading' | 'subheading' | 'body',
): TextLayer => {
    const short = Math.min(size.width, size.height);
    const made = newText(
        size,
        kind === 'heading'
            ? 'Add a heading'
            : kind === 'subheading'
              ? 'Add a subheading'
              : 'Add a little text',
    );

    return {
        ...made,
        size: Math.round(
            short *
                (kind === 'heading'
                    ? 0.1
                    : kind === 'subheading'
                      ? 0.06
                      : 0.04),
        ),
        bold: kind !== 'body',
        shadow: false,
        colour: '#111827',
        font: kind === 'body' ? 'modern' : 'display',
    };
};
