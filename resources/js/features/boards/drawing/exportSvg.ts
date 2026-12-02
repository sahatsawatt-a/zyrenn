// A board as SVG (#207): Konva draws the stage once more, into a pretend 2D
// context (svgcanvas) that writes each fill, line, word and picture down as
// SVG instead of colouring pixels -- so every kind on a board, whatever its
// own drawing, comes out as it looks, and nothing draws a board twice.
//
// What svgcanvas leaves out is added here: a shadow (as an SVG drop shadow),
// room between letters, how an item mixes with what is under it, a picture
// carried inside the file rather than linked, and the typefaces the words
// are in, so the file reads the same on a machine without them.
import type Konva from 'konva';
import { SceneCanvas } from 'konva/lib/Canvas';
import { Shape } from 'konva/lib/Shape';
import { servedFontFiles } from '@/lib/servedFonts';
import { ownFontFile } from './ownFonts';

/** The pretend context's own parts that this file reaches into. */
type SvgContext = CanvasRenderingContext2D & {
    __currentElement: Element;
    __currentDefaultPath: string;
    __createElement: (
        name: string,
        attributes: Record<string, string>,
        resetFill?: boolean,
    ) => Element;
    __closestGroupOrSvg: () => Element;
    __defs: Element;
    __document: Document;
    __ids: Record<string, string>;
    __applyText: (text: string, x: number, y: number, action: string) => void;
    __applyStyleToCurrentElement: (type: string) => void;
    __getTransformScale: () => { x: number; y: number };
    getSerializedSvg: (fixNamedEntities?: boolean) => string;
    letterSpacing: string;
};

type Options = {
    width: number;
    height: number;
    /** Items whose node isn't to be drawn: a frame's title above it. */
    hide?: (node: Konva.Node) => boolean;
    /** Words as their letters' outlines, needing no font (#210). */
    outline?: boolean;
};

const SVG = 'http://www.w3.org/2000/svg';
const XLINK = 'http://www.w3.org/1999/xlink';

let shadows = 0;

/** A colour with nothing to show: no shadow to draw. */
const unseen = (color: string) =>
    !color ||
    color === 'transparent' ||
    /rgba\([^)]*,\s*0(\.0+)?\s*\)$/.test(color) ||
    /^#[0-9a-f]{6}00$/i.test(color);

/**
 * The pretend context, taught what it lacks. Its own methods are wrapped,
 * not replaced, so each still does all it did.
 */
const teach = (ctx: SvgContext) => {
    const applyStyle = ctx.__applyStyleToCurrentElement.bind(ctx);
    const applyText = ctx.__applyText.bind(ctx);

    // How it mixes and the room between letters: kept here, since the
    // pretend context has neither, and put back by restore() as a canvas's
    // own are
    const fresh = { blend: 'source-over', spacing: '0px' };
    const kept: (typeof fresh)[] = [];
    let now = { ...fresh };
    const save = ctx.save.bind(ctx);
    const restore = ctx.restore.bind(ctx);

    Object.defineProperty(ctx, 'globalCompositeOperation', {
        configurable: true,
        get: () => now.blend,
        set: (blend: string) => (now.blend = String(blend)),
    });
    Object.defineProperty(ctx, 'letterSpacing', {
        configurable: true,
        get: () => now.spacing,
        set: (spacing: string) => (now.spacing = String(spacing)),
    });
    ctx.save = () => {
        kept.push({ ...now });
        save();
    };
    ctx.restore = () => {
        now = kept.pop() ?? { ...fresh };
        restore();
    };

    ctx.__applyStyleToCurrentElement = (type: string) => {
        applyStyle(type);

        const element = ctx.__currentElement;
        // A path's points are written where they land on the page; words
        // and pictures keep their own and carry the transform instead
        const placed = !element.hasAttribute('transform');

        // (both: putting a line on sets the fill's fade again, unplaced)
        if (placed) {
            fadeWithPath(element, 'fill');
            fadeWithPath(element, 'stroke');
        }

        // How it mixes with what is under it (multiply, screen...)
        const blend = ctx.globalCompositeOperation;

        if (blend && blend !== 'source-over') {
            element.setAttribute('style', `mix-blend-mode: ${blend}`);
        }

        // Konva gives a shadow in the canvas's pixels; the element's own
        // units are those before its transform
        const blur = ctx.shadowBlur || 0;
        const dx = ctx.shadowOffsetX || 0;
        const dy = ctx.shadowOffsetY || 0;

        if (unseen(String(ctx.shadowColor)) || (!blur && !dx && !dy)) {
            return;
        }

        const scale = placed ? { x: 1, y: 1 } : ctx.__getTransformScale();
        const across = Math.abs(scale.x) || 1;
        const down = Math.abs(scale.y) || 1;
        const id = `shadow-${++shadows}`;
        const filter = ctx.__document.createElementNS(SVG, 'filter');

        filter.setAttribute('id', id);
        filter.setAttribute('x', '-50%');
        filter.setAttribute('y', '-50%');
        filter.setAttribute('width', '200%');
        filter.setAttribute('height', '200%');

        const drop = ctx.__document.createElementNS(SVG, 'feDropShadow');

        drop.setAttribute('dx', String(dx / across));
        drop.setAttribute('dy', String(dy / down));
        // A canvas's blur is twice the deviation of the SVG's
        drop.setAttribute(
            'stdDeviation',
            `${blur / 2 / across} ${blur / 2 / down}`,
        );
        drop.setAttribute('flood-color', String(ctx.shadowColor));
        filter.appendChild(drop);
        ctx.__defs.appendChild(filter);
        ctx.__ids[id] = id;
        element.setAttribute('filter', `url(#${id})`);
    };

    // Room between letters, which Konva says to the context, not the text
    ctx.__applyText = (text, x, y, action) => {
        applyText(text, x, y, action);

        // (it writes "undefined" for words that aren't underlined)
        if (
            ctx.__currentElement.getAttribute('text-decoration') === 'undefined'
        ) {
            ctx.__currentElement.removeAttribute('text-decoration');
        }

        const spacing = parseFloat(ctx.letterSpacing);

        if (spacing) {
            ctx.__currentElement.setAttribute(
                'letter-spacing',
                String(spacing),
            );
        }
    };

    /**
     * A fade is made in the shape's own units, and the path it fills is
     * written in the page's: the fade is given the shape's transform, on a
     * copy of its own (another shape may share it), made once for each
     * place it is put.
     */
    const placedFades = new Map<string, string>();
    const fadeWithPath = (element: Element, type: string) => {
        const paint = element.getAttribute(type) ?? '';
        const id = /^url\(#(.+)\)$/.exec(paint)?.[1];
        const fade = id ? ctx.__defs.querySelector(`[id="${id}"]`) : null;

        // (one placed already says where: it isn't placed twice)
        if (
            !fade ||
            !fade.nodeName.endsWith('Gradient') ||
            fade.hasAttribute('gradientTransform')
        ) {
            return;
        }

        const { a, b, c, d, e, f } = ctx.getTransform();

        if (a === 1 && b === 0 && c === 0 && d === 1 && e === 0 && f === 0) {
            return;
        }

        const matrix = `matrix(${a} ${b} ${c} ${d} ${e} ${f})`;
        let placedId = placedFades.get(`${id} ${matrix}`);

        if (!placedId) {
            const placedFade = fade.cloneNode(true) as Element;

            placedId = `${id}-${++shadows}`;
            placedFade.setAttribute('id', placedId);
            placedFade.setAttribute('gradientTransform', matrix);
            ctx.__defs.appendChild(placedFade);
            ctx.__ids[placedId] = placedId;
            placedFades.set(`${id} ${matrix}`, placedId);
        }

        element.setAttribute(type, `url(#${placedId})`);
    };

    // A canvas fills and strokes its current path whatever was saved between;
    // the pretend context starts a group on save(), and would lose a line
    // drawn after one (Konva saves before a line that keeps its width). The
    // path is laid down again under the group to take it.
    const onPath = () => {
        if (
            ctx.__currentElement.nodeName !== 'path' &&
            ctx.__currentDefaultPath
        ) {
            const path = ctx.__createElement('path', {}, true);

            ctx.__closestGroupOrSvg().appendChild(path);
            ctx.__currentElement = path;
        }
    };
    const fill = ctx.fill.bind(ctx) as () => void;
    const stroke = ctx.stroke.bind(ctx) as () => void;

    ctx.fill = (() => {
        onPath();
        fill();
    }) as typeof ctx.fill;
    ctx.stroke = (() => {
        onPath();
        stroke();
    }) as typeof ctx.stroke;

    // Each layer is drawn over the one before: none of them clears the page
    ctx.clearRect = () => {};

    // A video is drawn as the frame it shows, a picture of it
    const drawImage = ctx.drawImage.bind(ctx) as (...args: unknown[]) => void;

    ctx.drawImage = ((image: CanvasImageSource, ...rest: number[]) => {
        if (image instanceof HTMLVideoElement) {
            const still = document.createElement('canvas');

            still.width = image.videoWidth || 1;
            still.height = image.videoHeight || 1;
            still.getContext('2d')?.drawImage(image, 0, 0);

            return drawImage(still, ...rest);
        }

        return drawImage(image, ...rest);
    }) as typeof ctx.drawImage;
};

/** Konva's own makers of a shape's fill fade, and its cache of what they make. */
type Fades = {
    __getLinearGradient: (this: Konva.Shape) => CanvasGradient | undefined;
    __getRadialGradient: (this: Konva.Shape) => CanvasGradient | undefined;
};
type Cached = { _clearCache: (attr: string) => void };

/**
 * Konva makes a fill's fade once, on a hidden canvas of its own, and keeps
 * it -- a fade the pretend context can't read. While the SVG is drawn, each
 * is made by the pretend context instead; `undo` puts Konva's own back.
 */
const fadesOn = (ctx: SvgContext, shapes: Konva.Shape[]) => {
    const proto = Shape.prototype as unknown as Fades;
    // (a class's methods aren't copied by a spread: each taken by name)
    const own = {
        __getLinearGradient: proto.__getLinearGradient,
        __getRadialGradient: proto.__getRadialGradient,
    };
    const forget = () =>
        shapes.forEach((shape) => {
            (shape as unknown as Cached)._clearCache('linearGradient');
            (shape as unknown as Cached)._clearCache('radialGradient');
        });
    const stops = (fade: CanvasGradient, colorStops: (number | string)[]) => {
        for (let at = 0; at < colorStops.length; at += 2) {
            fade.addColorStop(
                Number(colorStops[at]),
                String(colorStops[at + 1]),
            );
        }

        return fade;
    };

    proto.__getLinearGradient = function () {
        const colorStops = this.fillLinearGradientColorStops();

        if (!colorStops) {
            return undefined;
        }

        const start = this.fillLinearGradientStartPoint();
        const end = this.fillLinearGradientEndPoint();

        return stops(
            ctx.createLinearGradient(start.x, start.y, end.x, end.y),
            colorStops,
        );
    };
    proto.__getRadialGradient = function () {
        const colorStops = this.fillRadialGradientColorStops();

        if (!colorStops) {
            return undefined;
        }

        const start = this.fillRadialGradientStartPoint();
        const end = this.fillRadialGradientEndPoint();

        return stops(
            ctx.createRadialGradient(
                start.x,
                start.y,
                this.fillRadialGradientStartRadius(),
                end.x,
                end.y,
                this.fillRadialGradientEndRadius(),
            ),
            colorStops,
        );
    };
    forget();

    return () => {
        proto.__getLinearGradient = own.__getLinearGradient;
        proto.__getRadialGradient = own.__getRadialGradient;
        forget();
    };
};

/** A file's bytes as a data: address. */
const dataUrl = async (url: string): Promise<string | null> => {
    try {
        const response = await fetch(url);

        if (!response.ok) {
            return null;
        }

        const blob = await response.blob();

        return await new Promise((resolve) => {
            const reader = new FileReader();

            reader.onload = () =>
                resolve(
                    typeof reader.result === 'string' ? reader.result : null,
                );
            reader.onerror = () => resolve(null);
            reader.readAsDataURL(blob);
        });
    } catch {
        return null;
    }
};

/** Every picture linked by address carried inside the file instead. */
const carryPictures = async (svg: Element) => {
    const pictures = [...svg.getElementsByTagNameNS(SVG, 'image')];

    await Promise.all(
        pictures.map(async (picture) => {
            const href =
                picture.getAttributeNS(XLINK, 'href') ??
                picture.getAttribute('href') ??
                '';

            if (!href || href.startsWith('data:')) {
                return;
            }

            const data = await dataUrl(href);

            if (data) {
                picture.setAttributeNS(XLINK, 'xlink:href', data);
            }
        }),
    );
};

/** The family names the words are written in, as their text elements say. */
const familiesUsed = (svg: Element): Set<string> => {
    const families = new Set<string>();

    for (const text of svg.getElementsByTagNameNS(SVG, 'text')) {
        for (const name of (text.getAttribute('font-family') ?? '').split(
            ',',
        )) {
            families.add(name.trim().replace(/^["']|["']$/g, ''));
        }
    }

    return families;
};

/**
 * The served typefaces the words use, carried in the file as @font-face
 * rules, so it reads the same where they aren't installed.
 */
const carryFonts = async (svg: Element, defs: Element) => {
    const used = familiesUsed(svg);
    const files: {
        family: string;
        weight: string;
        url: string;
        unicodeRange: string;
    }[] = [
        ...servedFontFiles().filter(({ family }) => used.has(family)),
        // Fonts of one's own (#211), whole: every weight and letter they have
        ...[...used]
            .filter((family) => family.startsWith('zf-'))
            .map((family) => ({
                family,
                weight: '100 900',
                url: ownFontFile(family.slice(3)).url,
                unicodeRange: 'U+0-10FFFF',
            })),
    ];

    if (!files.length) {
        return;
    }

    const rules = await Promise.all(
        files.map(async ({ family, weight, url, unicodeRange }) => {
            const data = await dataUrl(url);

            return data
                ? `@font-face{font-family:"${family}";font-weight:${weight};` +
                      `unicode-range:${unicodeRange};src:url(${data});}`
                : '';
        }),
    );
    const style = svg.ownerDocument.createElementNS(SVG, 'style');

    style.textContent = rules.join('\n');
    defs.insertBefore(style, defs.firstChild);
};

/**
 * What `within` (the stage, or one node on it) draws, as an SVG document of
 * the stage's size: every layer -- or the node alone -- drawn into one
 * pretend context, in order. Not yet finished: no pictures or typefaces
 * carried in.
 */
async function drawnSvg(
    stage: Konva.Stage,
    within: Konva.Stage | Konva.Node,
    { width, height, hide }: Pick<Options, 'width' | 'height' | 'hide'>,
): Promise<{ svg: Element; defs: Element }> {
    const { Context } = (await import('svgcanvas')) as {
        Context: new (options: { width: number; height: number }) => SvgContext;
    };
    const ctx = new Context({ width, height });

    teach(ctx);

    // A Konva canvas whose drawing goes to the pretend context
    const canvas = new SceneCanvas({ width, height, pixelRatio: 1 });
    const context = canvas.getContext() as unknown as {
        _context: SvgContext;
    };

    context._context = ctx;

    // A shape with a fill, a line and see-through (or a shadow on both) is
    // drawn on a canvas of its own first, which here would be a picture of
    // it: drawn straight on instead, as vectors
    const shapes = stage.find<Konva.Shape>('Shape');
    const perfect = shapes.map((shape) => shape.perfectDrawEnabled());
    const hidden = hide ? stage.find((node: Konva.Node) => hide(node)) : [];
    const shown = hidden.map((node) => node.visible());

    shapes.forEach((shape) => shape.perfectDrawEnabled(false));
    hidden.forEach((node) => node.visible(false));

    const ownFades = fadesOn(ctx, shapes);

    try {
        if (within === stage) {
            for (const layer of stage.getLayers()) {
                if (layer.isVisible()) {
                    layer.drawScene(canvas);
                }
            }
        } else {
            within.drawScene(canvas);
        }
    } finally {
        ownFades();
        shapes.forEach((shape, at) => shape.perfectDrawEnabled(perfect[at]));
        hidden.forEach((node, at) => node.visible(shown[at]));
        stage.batchDraw();
    }

    // Read back as a document of its own, to finish it
    const doc = new DOMParser().parseFromString(
        ctx.getSerializedSvg(true),
        'image/svg+xml',
    );
    const svg = doc.documentElement;
    const defs =
        svg.getElementsByTagNameNS(SVG, 'defs')[0] ??
        svg.insertBefore(doc.createElementNS(SVG, 'defs'), svg.firstChild);

    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);

    return { svg, defs };
}

/**
 * The words one item on the stage draws, as outlines in the stage's pixels
 * (#210): the item drawn alone into the pretend context and each piece of
 * its words made the path of its letters. With the fill they were written in.
 */
export async function wordsOfNode(
    stage: Konva.Stage,
    node: Konva.Node,
): Promise<{ d: string[]; fill: string | null }> {
    const { svg } = await drawnSvg(stage, node, {
        width: stage.width(),
        height: stage.height(),
    });
    const { textsToPaths } = await import('./wordOutlines');

    await textsToPaths(svg);

    const words = [...svg.querySelectorAll('path[data-words]')];

    return {
        d: words.map((path) => path.getAttribute('d') ?? ''),
        fill: words[0]?.getAttribute('fill') ?? null,
    };
}

/**
 * The stage as an SVG document, at its own size in pixels: every layer
 * drawn into one pretend context, in order.
 */
export async function stageToSvg(
    stage: Konva.Stage,
    { width, height, hide, outline = false }: Options,
): Promise<string> {
    const { svg, defs } = await drawnSvg(stage, stage, { width, height, hide });

    if (outline) {
        const { textsToPaths } = await import('./wordOutlines');

        await Promise.all([carryPictures(svg), textsToPaths(svg)]);
    } else {
        await Promise.all([carryPictures(svg), carryFonts(svg, defs)]);
    }

    return `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(svg)}`;
}
