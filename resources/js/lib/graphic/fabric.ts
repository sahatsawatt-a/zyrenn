import {
    FabricImage,
    Ellipse,
    Path,
    Polygon,
    Rect,
    Shadow,
    StaticCanvas,
    Textbox,
    Triangle,
} from 'fabric';
import type { FabricObject } from 'fabric';
import { loadServedFont } from '@/lib/servedFonts';
import { applyFilters, hasFilters } from './filters';
import type { Filter } from './filters';
import { FONTS, hasStyle } from './layers';
import type { Blend, Layer, Layers, ShapeLayer, TextLayer } from './layers';

// Layers as Fabric draws them, on the editor's stage (GraphicStage) and when
// the photo is saved (flatten) -- the same objects either way, so what is
// seen is what is kept.

/** The canvas's word for a blend: Normal is plain drawing over. */
export const compositeOf = (blend: Blend) =>
    blend === 'normal' ? 'source-over' : blend;

/** A picture's element, loaded once for every layer that shows it. */
const loaded = new Map<string, Promise<HTMLImageElement>>();

export const loadPicture = (src: string): Promise<HTMLImageElement> => {
    let found = loaded.get(src);

    if (!found) {
        found = new Promise((resolve, reject) => {
            const image = new Image();
            image.onload = () => resolve(image);
            image.onerror = () => {
                loaded.delete(src);
                reject(new Error('A picture in it couldn’t be loaded.'));
            };
            image.src = src;
        });
        loaded.set(src, found);
    }

    return found;
};

const familyOf = (font: string) =>
    FONTS.find((each) => each.id === font)?.family ?? FONTS[0].family;

// ---- filters, drawn on a copy of the pixels and kept for as long as the
// same pixels are asked for with the same filters

const canvasFrom = (
    picture: CanvasImageSource,
    width: number,
    height: number,
) => {
    const made = document.createElement('canvas');
    made.width = Math.max(1, width);
    made.height = Math.max(1, height);
    made.getContext('2d')!.drawImage(picture, 0, 0, made.width, made.height);

    return made;
};

const filtered = (
    picture: CanvasImageSource,
    width: number,
    height: number,
    filters: Filter[],
    scale: number,
): HTMLCanvasElement => {
    const made = canvasFrom(picture, width, height);
    const context = made.getContext('2d', { willReadFrequently: true })!;
    const pixels = context.getImageData(0, 0, made.width, made.height);
    const done = applyFilters(pixels, filters, scale);
    context.putImageData(
        new ImageData(
            done.data as Uint8ClampedArray<ArrayBuffer>,
            done.width,
            done.height,
        ),
        0,
        0,
    );

    return made;
};

/** The last pictures filtered, by what they were and how. */
const filteredKept = new Map<string, HTMLCanvasElement>();
const MOST_KEPT = 12;

const keptFilter = (key: string, make: () => HTMLCanvasElement) => {
    let found = filteredKept.get(key);

    if (!found) {
        found = make();
        filteredKept.set(key, found);

        if (filteredKept.size > MOST_KEPT) {
            filteredKept.delete(filteredKept.keys().next().value!);
        }
    }

    return found;
};

/** Each canvas given a number of its own, for the filtered copies kept of it. */
const canvasIds = new WeakMap<HTMLCanvasElement, number>();
let lastCanvasId = 0;
const idOfCanvas = (canvas: HTMLCanvasElement) => {
    if (!canvasIds.has(canvas)) {
        canvasIds.set(canvas, ++lastCanvasId);
    }

    return canvasIds.get(canvas)!;
};

/**
 * The photo as it is drawn under its layers: its filters on it, then what
 * its mask (or `mask`, being painted) hides seen through.
 */
export const photoOf = async (
    base: HTMLCanvasElement,
    layers: Layers,
    mask: string | HTMLCanvasElement | null | undefined = layers.photoMask,
): Promise<HTMLCanvasElement> => {
    const filters = layers.photoFilters;
    const photo = hasFilters(filters)
        ? keptFilter(
              `photo:${idOfCanvas(base)}:${JSON.stringify(filters)}:${layers.size.width}`,
              () =>
                  filtered(
                      base,
                      base.width,
                      base.height,
                      filters!,
                      base.width / layers.size.width,
                  ),
          )
        : base;

    return maskedPhoto(photo, mask ?? undefined);
};

/** A five-pointed star filling a box, about its middle. */
const starPoints = (width: number, height: number) =>
    Array.from({ length: 10 }, (_, n) => {
        const angle = -Math.PI / 2 + (n * Math.PI) / 5;
        const reach = n % 2 ? 0.4 : 1;

        return {
            x: (Math.cos(angle) * reach * width) / 2,
            y: (Math.sin(angle) * reach * height) / 2,
        };
    });

const shapeOf = (layer: ShapeLayer): FabricObject => {
    const paint = {
        fill: layer.fill ?? 'transparent',
        stroke: layer.stroke ?? undefined,
        strokeWidth: layer.stroke ? layer.strokeWidth : 0,
        // A shape made larger keeps its outline as thick
        strokeUniform: true,
        strokeLineCap: 'round' as const,
        strokeLineJoin: 'round' as const,
    };
    const { width, height } = layer;

    switch (layer.shape) {
        case 'ellipse':
            return new Ellipse({ ...paint, rx: width / 2, ry: height / 2 });
        case 'triangle':
            return new Triangle({ ...paint, width, height });
        case 'star':
            return new Polygon(starPoints(width, height), paint);
        case 'line':
            return new Path(`M ${-width / 2} 0 L ${width / 2} 0`, {
                ...paint,
                fill: '',
            });
        case 'arrow': {
            const head = Math.max(layer.strokeWidth * 3, 8);

            return new Path(
                `M ${-width / 2} 0 L ${width / 2} 0 M ${width / 2 - head} ${-head} L ${width / 2} 0 L ${width / 2 - head} ${head}`,
                { ...paint, fill: '' },
            );
        }
        default:
            return new Rect({
                ...paint,
                width,
                height,
                rx: layer.radius,
                ry: layer.radius,
            });
    }
};

const textOf = (layer: TextLayer): FabricObject =>
    new Textbox(layer.text, {
        width: layer.width,
        fontSize: layer.size,
        fontFamily: familyOf(layer.font),
        fontWeight: layer.bold ? 700 : 400,
        fontStyle: layer.italic ? 'italic' : 'normal',
        fill: layer.colour,
        textAlign: layer.align,
        lineHeight: layer.lineHeight ?? 1.1,
        charSpacing: layer.spacing ?? 0,
        underline: !!layer.underline,
        linethrough: !!layer.strike,
        textBackgroundColor: layer.highlight ?? '',
        stroke: layer.outline ?? undefined,
        strokeWidth: layer.outline ? Math.max(1, layer.size / 16) : 0,
        paintFirst: 'stroke',
        shadow: layer.shadow
            ? new Shadow({
                  color: 'rgba(0,0,0,0.45)',
                  blur: layer.size / 5,
                  offsetX: 0,
                  offsetY: layer.size / 18,
              })
            : null,
        // Wider by its side handles, larger by its corners
        lockScalingFlip: true,
    });

/**
 * What a layer looks like apart from where it is: when this changes, its
 * object is made again rather than moved.
 */
export const lookOf = (layer: Layer): string => {
    const {
        x: _x,
        y: _y,
        angle: _angle,
        scaleX: _scaleX,
        scaleY: _scaleY,
        flipX: _flipX,
        flipY: _flipY,
        opacity: _opacity,
        blend: _blend,
        hidden: _hidden,
        locked: _locked,
        name: _name,
        // Drawn round it as a picture of its own (haloOf), not by it
        style: _style,
        ...look
    } = layer;

    return JSON.stringify(look);
};

/** Where it is, how see-through, how blended: set on an object as it is. */
export const placeOn = (object: FabricObject, layer: Layer) => {
    object.set({
        originX: 'center',
        originY: 'center',
        left: layer.x,
        top: layer.y,
        angle: layer.angle,
        scaleX: layer.scaleX,
        scaleY: layer.scaleY,
        flipX: layer.flipX,
        flipY: layer.flipY,
        opacity: layer.opacity,
        globalCompositeOperation: compositeOf(layer.blend),
        visible: !layer.hidden,
        selectable: !layer.locked,
        evented: !layer.locked,
    });
    object.setCoords();
};

/**
 * A mask as Fabric clips with it: the picture laid over the whole photo,
 * where it stays when the layer moves; what is see-through in it is hidden.
 */
const maskObject = async (src: string, size: Layers['size']) =>
    maskFrom(await loadPicture(src), size);

/** A mask from a picture or a canvas: what is being painted on it, say. */
export const maskFrom = (
    picture: HTMLImageElement | HTMLCanvasElement,
    size: Layers['size'],
) => {
    const own =
        picture instanceof HTMLImageElement
            ? { width: picture.naturalWidth, height: picture.naturalHeight }
            : picture;

    return new FabricImage(picture, {
        originX: 'left',
        originY: 'top',
        left: 0,
        top: 0,
        scaleX: size.width / own.width,
        scaleY: size.height / own.height,
        absolutePositioned: true,
    });
};

/** A layer as a Fabric object, placed, its mask on it. */
/** A picture or paint layer's element: its filters on it, when it has any. */
const pictureOf = async (layer: Layer & { src: string }) => {
    const picture = await loadPicture(layer.src);

    if (!hasFilters(layer.filters)) {
        return picture;
    }

    // Its own pixels to each of the photo's: a picture shown smaller has more
    const scale = 1 / Math.max(1e-3, Math.abs(layer.scaleX) || 1);

    return keptFilter(
        `${layer.src}:${JSON.stringify(layer.filters)}:${scale.toFixed(4)}`,
        () =>
            filtered(
                picture,
                picture.naturalWidth,
                picture.naturalHeight,
                layer.filters!,
                scale,
            ),
    );
};

export const objectOf = async (
    layer: Layer,
    size: Layers['size'],
): Promise<FabricObject> => {
    if (layer.kind === 'text') {
        const served = FONTS.find((each) => each.id === layer.font)?.served;

        // Drawn in a font still on its way, words are measured in another
        if (served) {
            await loadServedFont(served);
        }
    }

    const object =
        layer.kind === 'picture' || layer.kind === 'paint'
            ? new FabricImage(await pictureOf(layer))
            : layer.kind === 'text'
              ? textOf(layer)
              : shapeOf(layer);
    placeOn(object, layer);

    if (layer.mask) {
        object.clipPath = await maskObject(layer.mask, size);
    }

    return object;
};

// ---- a layer's style: its shadow, glow and outline, drawn as a picture of
// their own (a halo) under it, turning and moving with it

const rgba = (hex: string, alpha: number) => {
    const value = Number.parseInt(hex.slice(1), 16) || 0;

    return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${alpha})`;
};

/** How large a halo was made, so it can follow its layer as it is stretched. */
const haloBuilt = new WeakMap<
    FabricObject,
    { px: number; scaleX: number; scaleY: number }
>();

/** A halo put where its layer (or its layer's object, while dragged) is. */
export const placeHalo = (
    halo: FabricObject,
    at: Pick<
        Layer,
        'x' | 'y' | 'angle' | 'scaleX' | 'scaleY' | 'flipX' | 'flipY'
    > & { opacity?: number; hidden?: boolean },
) => {
    const built = haloBuilt.get(halo);

    if (!built) {
        return;
    }

    halo.set({
        originX: 'center',
        originY: 'center',
        left: at.x,
        top: at.y,
        angle: at.angle,
        flipX: at.flipX,
        flipY: at.flipY,
        scaleX: Math.abs(at.scaleX) / built.scaleX / built.px,
        scaleY: Math.abs(at.scaleY) / built.scaleX / built.px,
        ...(at.opacity !== undefined ? { opacity: at.opacity } : {}),
        ...(at.hidden !== undefined ? { visible: !at.hidden } : {}),
    });
    halo.setCoords();
};

/** A halo following an object as it is dragged, turned or stretched. */
export const followObject = (halo: FabricObject, object: FabricObject) => {
    const center = object.getCenterPoint();
    placeHalo(halo, {
        x: center.x,
        y: center.y,
        angle: object.angle ?? 0,
        scaleX: object.scaleX ?? 1,
        scaleY: object.scaleY ?? 1,
        flipX: !!object.flipX,
        flipY: !!object.flipY,
    });
};

/**
 * A layer's style as a picture of its own, to lie under its object: made
 * from the object's own pixels, unturned, `detail` of them to each of the
 * photo's. None when it has no style.
 */
export const haloOf = async (
    object: FabricObject,
    layer: Layer,
    size: Layers['size'],
    detail: number,
): Promise<FabricImage | null> => {
    const style = layer.style;

    if (!style || !hasStyle(layer)) {
        return null;
    }

    const scale = Math.max(1e-3, Math.abs(layer.scaleX) || 1);
    const widest =
        Math.max(object.width ?? 1, object.height ?? 1) * scale * detail;
    const multiplier = scale * detail * Math.min(1, 4096 / Math.max(1, widest));
    const px = multiplier / scale;

    // Its own pixels, whole and solid, without its mask or its own shadow
    const was = {
        opacity: object.opacity,
        visible: object.visible,
        clipPath: object.clipPath,
    };
    object.set({ opacity: 1, visible: true });
    object.clipPath = undefined;
    const own = object.toCanvasElement({
        multiplier,
        withoutTransform: true,
        withoutShadow: true,
        enableRetinaScaling: false,
    });
    object.set({ opacity: was.opacity, visible: was.visible });
    object.clipPath = was.clipPath;

    const outline = style.outline ? style.outline.width * px : 0;
    const glow = style.glow ? style.glow.size * px : 0;
    const blur = style.shadow ? style.shadow.blur * px : 0;
    const distance = style.shadow ? style.shadow.distance * px : 0;
    const pad =
        Math.ceil(Math.max(outline, glow * 1.5, blur * 1.5 + distance)) + 2;
    const halo = document.createElement('canvas');
    halo.width = own.width + pad * 2;
    halo.height = own.height + pad * 2;
    const context = halo.getContext('2d')!;

    /** Its shape in one colour. */
    const silhouette = (colour: string) => {
        const made = canvasFrom(own, own.width, own.height);
        const paint = made.getContext('2d')!;
        paint.globalCompositeOperation = 'source-in';
        paint.fillStyle = colour;
        paint.fillRect(0, 0, made.width, made.height);

        return made;
    };

    // A shadow alone: its shape drawn far off, and only its shadow brought back
    const FAR = halo.width + 10000;
    const shadowOf = (
        colour: string,
        alpha: number,
        softness: number,
        dx: number,
        dy: number,
    ) => {
        context.save();
        context.shadowColor = rgba(colour, alpha);
        context.shadowBlur = softness;
        context.shadowOffsetX = FAR + dx;
        context.shadowOffsetY = dy;
        context.drawImage(silhouette(colour), pad - FAR, pad);
        context.restore();
    };

    if (style.shadow) {
        // It falls the same way on the photo however the layer is turned
        const angle = ((style.shadow.angle - layer.angle) * Math.PI) / 180;
        const dx = Math.cos(angle) * distance * (layer.flipX ? -1 : 1);
        const dy = Math.sin(angle) * distance * (layer.flipY ? -1 : 1);
        shadowOf(style.shadow.colour, style.shadow.opacity, blur, dx, dy);
    }

    if (style.glow) {
        // Twice, to glow as strongly as other editors' do
        shadowOf(style.glow.colour, style.glow.opacity, glow, 0, 0);
        shadowOf(style.glow.colour, style.glow.opacity, glow / 2, 0, 0);
    }

    if (style.outline && outline > 0) {
        const shape = silhouette(style.outline.colour);

        // Its shape drawn all round, at every distance out to the outline's width
        for (const r of [outline, outline * 0.66, outline * 0.33]) {
            if (r < 0.5) {
                continue;
            }

            const around = Math.max(12, Math.min(64, Math.ceil(r * 2)));

            for (let n = 0; n < around; n++) {
                const turn = (n / around) * Math.PI * 2;
                context.drawImage(
                    shape,
                    pad + Math.cos(turn) * r,
                    pad + Math.sin(turn) * r,
                );
            }
        }
    }

    const made = new FabricImage(halo, {
        selectable: false,
        evented: false,
    });
    haloBuilt.set(made, {
        px,
        scaleX: scale,
        scaleY: Math.max(1e-3, Math.abs(layer.scaleY) || 1),
    });
    placeHalo(made, layer);

    if (layer.mask) {
        made.clipPath = await maskObject(layer.mask, size);
    }

    return made;
};

/**
 * The photo with what its mask hides seen through: a copy, at the photo's
 * size as given.
 */
export const maskedPhoto = async (
    base: HTMLCanvasElement,
    mask: string | HTMLCanvasElement | undefined,
): Promise<HTMLCanvasElement> => {
    if (!mask) {
        return base;
    }

    const picture = typeof mask === 'string' ? await loadPicture(mask) : mask;
    const made = document.createElement('canvas');
    made.width = base.width;
    made.height = base.height;
    const context = made.getContext('2d')!;
    context.drawImage(base, 0, 0);
    context.globalCompositeOperation = 'destination-in';
    context.drawImage(picture, 0, 0, base.width, base.height);

    return made;
};

/**
 * One layer on its own, where it is on the photo, at `scale` of the
 * photo's size: what is copied out of it.
 */
export const drawnAlone = async (
    layer: Layer,
    size: Layers['size'],
    scale: number,
): Promise<HTMLCanvasElement> => {
    const element = document.createElement('canvas');
    const canvas = new StaticCanvas(element, {
        width: Math.max(1, Math.round(size.width * scale)),
        height: Math.max(1, Math.round(size.height * scale)),
        enableRetinaScaling: false,
        renderOnAddRemove: false,
    });
    canvas.setZoom(scale);
    const shown = { ...layer, hidden: false };
    const object = await objectOf(shown, size);
    const halo = await haloOf(object, shown, size, scale);

    if (halo) {
        canvas.add(halo);
    }

    canvas.add(object);
    await document.fonts.ready;
    canvas.renderAll();
    const made = canvas.toCanvasElement();
    void canvas.dispose();

    return made;
};

/** Where an object is now, as its layer keeps it: after a drag, a turn, a stretch. */
export const placeFrom = (object: FabricObject): Partial<Layer> => {
    const center = object.getCenterPoint();
    const read = {
        x: Math.round(center.x * 100) / 100,
        y: Math.round(center.y * 100) / 100,
        angle: Math.round((object.angle ?? 0) * 100) / 100,
        scaleX: object.scaleX ?? 1,
        scaleY: object.scaleY ?? 1,
        flipX: !!object.flipX,
        flipY: !!object.flipY,
    };

    // Words keep their own width, made wider or narrower by the side handles
    return object instanceof Textbox
        ? { ...read, width: Math.round(object.width ?? 0), text: object.text }
        : read;
};

/**
 * The photo, developed at the size it is saved, with its layers laid over
 * it at the same scale: the picture kept.
 */
export const flatten = async (
    base: HTMLCanvasElement,
    layers: Layers,
): Promise<HTMLCanvasElement> => {
    const element = document.createElement('canvas');
    const canvas = new StaticCanvas(element, {
        width: base.width,
        height: base.height,
        enableRetinaScaling: false,
        renderOnAddRemove: false,
    });
    const background = new FabricImage(await photoOf(base, layers), {
        left: 0,
        top: 0,
        originX: 'left',
        originY: 'top',
    });
    canvas.backgroundImage = background;
    canvas.backgroundVpt = false;
    canvas.setZoom(base.width / layers.size.width);

    for (const layer of layers.items) {
        if (!layer.hidden) {
            const object = await objectOf(layer, layers.size);
            const halo = await haloOf(
                object,
                layer,
                layers.size,
                base.width / layers.size.width,
            );

            if (halo) {
                canvas.add(halo);
            }

            canvas.add(object);
        }
    }

    // Words drawn in a font still on its way would be drawn in another
    await document.fonts.ready;
    canvas.renderAll();
    const made = canvas.toCanvasElement();
    void canvas.dispose();

    return made;
};
