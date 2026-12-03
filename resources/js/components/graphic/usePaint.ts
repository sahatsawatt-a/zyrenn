import { useLocalStorage } from '@vueuse/core';
import { computed, ref } from 'vue';
import type { Ref } from 'vue';
import { toast } from 'vue-sonner';
import { savePhotoPart } from '@/lib/drive';
import { flatten, loadPicture } from '@/lib/graphic/fabric';
import {
    newPaint,
    paintInPlace,
    picturesOf,
    swapPictures,
} from '@/lib/graphic/layers';
import type { Blend, Layer, Layers } from '@/lib/graphic/layers';
import {
    along,
    blurPixels,
    composite,
    dodged,
    gradientAt,
    healed,
    hexToRgba,
    redEyeFixed,
    rgbaToHex,
    seenAt,
    sharpened,
    Stroke,
} from '@/lib/graphic/paint';
import type {
    GradientKind,
    PaintKeys,
    PaintPoint,
    PaintTool,
    Range,
    Rgba,
} from '@/lib/graphic/paint';
import { wandMask } from '@/lib/graphic/selection';
import type { Mask, Pixels, Point } from '@/lib/graphic/selection';

/** What the stage does for painting (GraphicStage's own). */
export interface PaintStage {
    livePicture(id: string, element: HTMLCanvasElement | null): void;
    liveMask(id: string | null, element: HTMLCanvasElement | null): void;
    repaint(): void;
    settled(): Promise<void>;
}

export interface PaintSettings {
    /** Across, in the photo's own pixels. */
    size: number;
    /** 0 to 100: how much of the brush is solid before its edge softens. */
    hardness: number;
    /** 0 to 100. */
    opacity: number;
    /** 0 to 100: dodge and burn's exposure; blur, sharpen and smudge's strength. */
    strength: number;
    colour: string;
    /** The second colour: where a gradient ends. */
    colour2: string;
    range: Range;
    /** The bucket: how alike, 0 to 255. */
    tolerance: number;
    /** The bucket fills only what touches where it is clicked. */
    touching: boolean;
    gradient: GradientKind;
    /** A gradient fades to see-through, rather than to the second colour. */
    fade: boolean;
    /** A pen pressed harder paints larger, or more solid. */
    pressureSize: boolean;
    pressureOpacity: boolean;
}

const DEFAULTS: PaintSettings = {
    size: 40,
    hardness: 60,
    opacity: 100,
    strength: 50,
    colour: '#7c3aed',
    colour2: '#ffffff',
    range: 'midtones',
    tolerance: 32,
    touching: true,
    gradient: 'linear',
    fade: false,
    pressureSize: true,
    pressureOpacity: false,
};

/** Tools that look at what is seen under them. */
const SOURCED = new Set<PaintTool>([
    'clone',
    'heal',
    'dodge',
    'burn',
    'blur',
    'sharpen',
    'bucket',
    'redeye',
]);

/** Tools that brush along the line drawn. */
const BRUSHED = new Set<PaintTool>([
    'brush',
    'eraser',
    'restore',
    'clone',
    'heal',
    'dodge',
    'burn',
    'blur',
    'sharpen',
]);

/** A spot to heal is shown in this while it is drawn. */
const HEAL_MARK: Rgba = [236, 72, 153, 120];

/** What a mask is made of where it lets the picture show. */
const SHOWN: Rgba = [255, 255, 255, 255];

type Surface =
    | { kind: 'picture'; id: string; made: boolean }
    | { kind: 'mask'; id: string | null };

interface Active {
    tool: PaintTool;
    canvas: HTMLCanvasElement;
    image: ImageData;
    stroke: Stroke;
    surface: Surface;
    /** What is seen under the brush when the stroke began: the layer over everything under it. */
    source: Pixels | null;
    under: Pixels | null;
    blurred: Pixels | null;
    colourAt: (x: number, y: number) => Rgba | null;
    from: PaintPoint;
    last: PaintPoint;
    /** Where a gradient is dragged to. */
    to: PaintPoint | null;
    frame: number;
    changed: boolean;
}

const canvasOf = (width: number, height: number) => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;

    return canvas;
};

const pixelsOf = (canvas: HTMLCanvasElement): Pixels => {
    const context = canvas.getContext('2d', { willReadFrequently: true })!;

    return context.getImageData(0, 0, canvas.width, canvas.height);
};

const blobUrl = async (canvas: HTMLCanvasElement) => {
    const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/png'),
    );

    if (!blob) {
        throw new Error('The paint couldn’t be kept.');
    }

    return URL.createObjectURL(blob);
};

/**
 * Painting and retouching in the photo editor: the brush, eraser, bucket,
 * gradient, clone stamp, spot healing, dodge and burn, blur, sharpen,
 * smudge, eyedropper and red eye. Each paints into a paint layer -- the one
 * chosen, or a new one over it -- in the photo's working pixels (`base`),
 * where what is chosen of the photo (`selection`) lets it. The eraser takes
 * a paint layer's pixels away, and hides any other layer, or the photo, by
 * its mask; "Show again" brushes back what a mask hides. A stroke shows as it is drawn; let go, it is a picture the page
 * holds (`blob:`) for undo, kept in the Drive when the photo is saved
 * (keepPainted).
 */
export function usePaint(options: {
    base: Ref<HTMLCanvasElement | null>;
    layers: Ref<Layers | null>;
    setLayers: (layers: Layers) => void;
    chosen: Ref<string | null>;
    record: () => void;
    selection: Ref<Mask | null>;
    stage: () => PaintStage | null | undefined;
    photoName: Ref<string>;
}) {
    const tool = ref<PaintTool | null>(null);
    const settings = useLocalStorage<PaintSettings>(
        'photo-editor.paint',
        DEFAULTS,
        { mergeDefaults: true },
    );
    /** Where the clone stamp copies from, in the working pixels. */
    const cloneFrom = ref<Point | null>(null);
    /** Where it copies from now, as the brush moves. */
    const marker = ref<Point | null>(null);
    /** The next click says where the clone stamp copies from: a phone has no Alt. */
    const pickingSource = ref(false);
    const busy = ref(false);

    let active: Active | null = null;
    let starting: Promise<void> | null = null;
    let queue: ['move' | 'up', PaintPoint[]][] = [];
    /** The last stroke still being kept: the next waits for it. */
    let pending: Promise<void> = Promise.resolve();
    /** From where the brush is to where the clone stamp copies. */
    let cloneOffset: Point | null = null;
    /** Where the last stroke ended: Shift and a click draw a line from it. */
    let lastPoint: Point | null = null;

    const work = computed(() =>
        options.base.value
            ? {
                  width: options.base.value.width,
                  height: options.base.value.height,
              }
            : null,
    );
    /** The photo's pixels to the working pixels. */
    const toWork = computed(() =>
        options.layers.value && work.value
            ? work.value.width / options.layers.value.size.width
            : 1,
    );
    const radius = computed(() =>
        Math.max(0.5, (settings.value.size / 2) * toWork.value),
    );

    const target = computed<Layer | null>(
        () =>
            options.layers.value?.items.find(
                (layer) => layer.id === options.chosen.value,
            ) ?? null,
    );

    /** What the next stroke goes on, as the panel says it. */
    const onWhat = computed(() => {
        const layer = target.value;

        if (tool.value === 'eyedropper') {
            return 'what is seen';
        }

        if (tool.value === 'restore') {
            return `${layer?.name ?? 'the photo'}, by its mask`;
        }

        if (tool.value === 'eraser') {
            return layer?.kind === 'paint'
                ? layer.name
                : `${layer?.name ?? 'the photo'}, by its mask`;
        }

        return layer?.kind === 'paint' ? layer.name : 'a new paint layer';
    });

    const named = () =>
        options.photoName.value.replace(/\.[a-z0-9]+$/i, '') || 'Photo';

    // ---- what is seen

    /** Everything seen, at the working size: what the eyedropper reads. */
    let seenAll: { key: string; pixels: Pixels } | null = null;
    const everything = async () => {
        const base = options.base.value!;
        const layers = options.layers.value!;
        const key = JSON.stringify(layers) + base.width;

        if (seenAll?.key !== key) {
            seenAll = { key, pixels: pixelsOf(await flatten(base, layers)) };
        }

        return seenAll.pixels;
    };

    const pick = async (point: Point, second: boolean) => {
        const colour = rgbaToHex(
            seenAt(await everything(), null, point.x, point.y),
        );
        settings.value = {
            ...settings.value,
            [second ? 'colour2' : 'colour']: colour,
        };
    };

    const swapColours = () => {
        const { colour, colour2 } = settings.value;
        settings.value = {
            ...settings.value,
            colour: colour2,
            colour2: colour,
        };
    };

    // ---- a stroke

    /** Whether a layer is a paint layer still lying over the whole photo, to paint on. */
    const paintable = async (layer: Layer, layers: Layers) => {
        if (layer.kind !== 'paint') {
            return false;
        }

        const picture = await loadPicture(layer.src);

        return paintInPlace(layer, layers.size, {
            width: picture.naturalWidth,
            height: picture.naturalHeight,
        });
    };

    const colourOf = (a: Omit<Active, 'colourAt'>): Active['colourAt'] => {
        const s = settings.value;
        const pixel: Rgba = [0, 0, 0, 0];
        const other: Rgba = [0, 0, 0, 0];

        switch (a.tool) {
            case 'brush': {
                const colour = hexToRgba(s.colour);

                return () => colour;
            }
            // A mask shows what is white in it
            case 'restore':
                return () => SHOWN;
            case 'clone': {
                const by = cloneOffset ?? { x: 0, y: 0 };

                return (x, y) =>
                    seenAt(a.source!, null, x + by.x, y + by.y, pixel);
            }
            case 'heal':
                return () => HEAL_MARK;
            case 'dodge':
            case 'burn':
                return (x, y) =>
                    dodged(
                        seenAt(a.source!, null, x, y, pixel),
                        s.strength / 100,
                        s.range,
                        a.tool === 'burn',
                    );
            case 'blur':
                return (x, y) => seenAt(a.blurred!, null, x, y, pixel);
            case 'sharpen':
                return (x, y) =>
                    sharpened(
                        seenAt(a.source!, null, x, y, pixel),
                        seenAt(a.blurred!, null, x, y, other),
                        s.strength / 25,
                    );
            case 'redeye':
                return (x, y) =>
                    redEyeFixed(seenAt(a.source!, null, x, y, pixel));
            default:
                return () => null;
        }
    };

    /** A stroke begun: what it goes on, what it looks at, shown as it is painted. */
    const start = async (
        now: PaintTool,
        point: PaintPoint,
        layers: Layers,
        base: HTMLCanvasElement,
        layer: Layer | null,
    ): Promise<Active> => {
        const { width, height } = base;
        const index = layer
            ? layers.items.findIndex((each) => each.id === layer.id)
            : -1;
        const canvas = canvasOf(width, height);
        const context = canvas.getContext('2d', { willReadFrequently: true })!;
        const onPaint = layer ? await paintable(layer, layers) : false;
        let surface: Surface;
        let below: Layer[];

        if (now === 'restore' || (now === 'eraser' && !onPaint)) {
            // Anything else is hidden by its mask: all shown until there is one
            const mask = layer ? layer.mask : layers.photoMask;

            if (mask) {
                context.drawImage(await loadPicture(mask), 0, 0, width, height);
            } else {
                context.fillStyle = '#ffffff';
                context.fillRect(0, 0, width, height);
            }

            surface = { kind: 'mask', id: layer?.id ?? null };
            below = [];
        } else if (layer && onPaint && layer.kind === 'paint') {
            context.drawImage(
                await loadPicture(layer.src),
                0,
                0,
                width,
                height,
            );
            surface = { kind: 'picture', id: layer.id, made: false };
            below = layers.items.slice(0, index);
        } else {
            // A new paint layer, over the layer chosen or straight over the photo
            const made = newPaint(
                layers.size,
                await blobUrl(canvas),
                { width, height },
                layers.items,
            );
            const at = index + 1;
            below = layers.items.slice(0, at);
            options.setLayers({
                ...layers,
                items: [
                    ...layers.items.slice(0, at),
                    made,
                    ...layers.items.slice(at),
                ],
            });
            options.chosen.value = made.id;
            surface = { kind: 'picture', id: made.id, made: true };
        }

        const before = pixelsOf(canvas);
        const looks = SOURCED.has(now) || now === 'smudge';
        const under = looks
            ? pixelsOf(await flatten(base, { ...layers, items: below }))
            : null;
        const source =
            under && SOURCED.has(now) ? composite(under, before) : null;
        const blurred =
            source && (now === 'blur' || now === 'sharpen')
                ? blurPixels(
                      source,
                      now === 'blur' ? Math.max(1, radius.value / 4) : 1.5,
                  )
                : null;
        const s = settings.value;
        const stroke = new Stroke(before, {
            opacity:
                now === 'blur'
                    ? s.strength / 100
                    : [
                            'heal',
                            'dodge',
                            'burn',
                            'sharpen',
                            'smudge',
                            'redeye',
                        ].includes(now)
                      ? 1
                      : s.opacity / 100,
            erase: now === 'eraser',
            within: options.selection.value,
        });

        if (now === 'clone' && cloneFrom.value && !cloneOffset) {
            // Copied from as far from the brush as it was set: kept stroke to stroke
            cloneOffset = {
                x: cloneFrom.value.x - point.x,
                y: cloneFrom.value.y - point.y,
            };
        }

        const stage = options.stage();

        if (surface.kind === 'picture') {
            if (surface.made) {
                await stage?.settled();
            }

            stage?.livePicture(surface.id, canvas);
        } else {
            stage?.liveMask(surface.id, canvas);
        }

        const made: Omit<Active, 'colourAt'> = {
            tool: now,
            canvas,
            image: new ImageData(
                stroke.out.data as Uint8ClampedArray<ArrayBuffer>,
                width,
                height,
            ),
            stroke,
            surface,
            source,
            under,
            blurred,
            from: point,
            last: point,
            to: null,
            frame: 0,
            changed: false,
        };

        return { ...made, colourAt: colourOf(made) };
    };

    const brushAt = (a: Active, point: PaintPoint) => {
        const s = settings.value;
        const r = s.pressureSize
            ? Math.max(0.5, radius.value * point.pressure)
            : radius.value;
        a.stroke.dab(
            point.x,
            point.y,
            r,
            s.hardness / 100,
            a.colourAt,
            s.pressureOpacity ? point.pressure : 1,
        );
        a.changed = true;

        if (a.tool === 'clone' && cloneOffset) {
            marker.value = {
                x: point.x + cloneOffset.x,
                y: point.y + cloneOffset.y,
            };
        }
    };

    /** The brush moved on to `to`: dabs all the way, close enough to read as a line. */
    const moveTo = (a: Active, to: PaintPoint) => {
        const s = settings.value;

        if (a.tool === 'gradient') {
            a.to = to;
            a.changed = Math.hypot(to.x - a.from.x, to.y - a.from.y) > 2;

            return;
        }

        if (a.tool === 'smudge') {
            let from: Point = a.last;

            for (const point of along(
                a.last,
                to,
                Math.max(1, radius.value * 0.15),
            )) {
                a.stroke.smudge(
                    from,
                    point,
                    radius.value,
                    s.hardness / 100,
                    (s.strength / 100) * (s.pressureOpacity ? to.pressure : 1),
                    a.under,
                );
                from = point;
                a.changed = true;
            }

            a.last = { ...from, pressure: to.pressure };

            return;
        }

        if (!BRUSHED.has(a.tool)) {
            return;
        }

        const points = along(a.last, to, Math.max(0.5, radius.value * 0.15));

        for (const point of points) {
            brushAt(a, { ...point, pressure: to.pressure });
        }

        if (points.length) {
            a.last = to;
        }
    };

    const flush = (a: Active) => {
        if (a.tool === 'gradient' && a.to && a.changed) {
            const s = settings.value;
            const from = hexToRgba(s.colour);
            a.stroke.fill(
                null,
                gradientAt(
                    s.gradient,
                    a.from,
                    a.to,
                    from,
                    s.fade
                        ? [from[0], from[1], from[2], 0]
                        : hexToRgba(s.colour2),
                ),
            );
        }

        const box = a.stroke.taken();

        if (!box) {
            return;
        }

        a.canvas
            .getContext('2d')!
            .putImageData(
                a.image,
                0,
                0,
                box.x0,
                box.y0,
                box.x1 - box.x0,
                box.y1 - box.y0,
            );
        options.stage()?.repaint();
    };

    const schedule = (a: Active) => {
        if (!a.frame) {
            a.frame = requestAnimationFrame(() => {
                a.frame = 0;
                flush(a);
            });
        }
    };

    /** The first touch of a stroke: a dab, a fill, a line from the last with Shift. */
    const begin = (a: Active, point: PaintPoint, keys: PaintKeys) => {
        const s = settings.value;

        if (a.tool === 'bucket') {
            const filled = wandMask(
                a.source!,
                point.x,
                point.y,
                s.tolerance,
                s.touching,
            );
            const colour = hexToRgba(s.colour);
            a.stroke.fill(filled, () => colour);
            a.changed = true;
        } else if (a.tool === 'redeye') {
            a.stroke.dab(point.x, point.y, radius.value, 0.6, a.colourAt);
            a.changed = true;
        } else if (BRUSHED.has(a.tool)) {
            if (keys.shift && lastPoint) {
                a.last = { ...lastPoint, pressure: point.pressure };
                brushAt(a, a.last);
                moveTo(a, point);
            } else {
                brushAt(a, point);
            }
        }

        schedule(a);
    };

    /** A stroke let go: healed, drawn, and kept as a picture for undo. */
    const finish = async (a: Active) => {
        if (a.frame) {
            cancelAnimationFrame(a.frame);
            a.frame = 0;
        }

        if (a.tool === 'heal' && a.changed) {
            const box = a.stroke.bounds();
            const fix = box
                ? healed(
                      a.source!,
                      (x, y) => a.stroke.reached(x, y) > 0.01,
                      box,
                  )
                : null;

            if (!fix) {
                toast.message('There is nothing near enough to heal it from.');
            }

            a.stroke.recolour(fix ?? (() => null));
        }

        flush(a);
        lastPoint = a.last;
        const stage = options.stage();
        const layers = options.layers.value;
        const { surface } = a;
        const done = () =>
            surface.kind === 'picture'
                ? stage?.livePicture(surface.id, null)
                : stage?.liveMask(surface.id, null);

        if (!layers || !a.changed) {
            // Nothing painted: a paint layer made for it goes again
            if (surface.kind === 'picture' && surface.made && layers) {
                options.setLayers({
                    ...layers,
                    items: layers.items.filter(
                        (each) => each.id !== surface.id,
                    ),
                });
            }

            done();

            return;
        }

        const src = await blobUrl(a.canvas);
        const now = options.layers.value ?? layers;
        const { width, height } = a.canvas;

        if (surface.kind === 'picture') {
            options.setLayers({
                ...now,
                items: now.items.map((each) =>
                    each.id === surface.id && each.kind === 'paint'
                        ? {
                              ...each,
                              src,
                              scaleX: now.size.width / width,
                              scaleY: now.size.height / height,
                          }
                        : each,
                ),
            });
        } else if (surface.id) {
            options.setLayers({
                ...now,
                items: now.items.map((each) =>
                    each.id === surface.id
                        ? ({ ...each, mask: src } as Layer)
                        : each,
                ),
            });
        } else {
            options.setLayers({ ...now, photoMask: src });
        }

        options.record();
        done();
    };

    const down = async (point: PaintPoint, keys: PaintKeys) => {
        const now = tool.value;
        const base = options.base.value;

        if (!now || !base || !options.layers.value) {
            return;
        }

        await pending;
        const layers = options.layers.value;

        if (
            now === 'eyedropper' ||
            (keys.alt &&
                (now === 'brush' || now === 'bucket' || now === 'gradient'))
        ) {
            await pick(point, now === 'eyedropper' && keys.alt);

            return;
        }

        if (now === 'clone' && (keys.alt || pickingSource.value)) {
            cloneFrom.value = { x: point.x, y: point.y };
            marker.value = { x: point.x, y: point.y };
            cloneOffset = null;
            pickingSource.value = false;

            return;
        }

        if (now === 'clone' && !cloneFrom.value) {
            toast.message(
                'First Alt+click where to copy from, or tap “Set where to copy from”.',
            );

            return;
        }

        const layer = target.value;

        if (layer?.locked || layer?.hidden) {
            toast.message(
                `“${layer.name}” is ${layer.locked ? 'locked' : 'hidden'}.`,
            );

            return;
        }

        if (now === 'restore' && !(layer ? layer.mask : layers.photoMask)) {
            toast.message(
                `Nothing of ${layer?.name ?? 'the photo'} is hidden.`,
            );

            return;
        }

        busy.value = true;

        try {
            active = await start(now, point, layers, base, layer);
            begin(active, point, keys);
        } catch (thrown) {
            active = null;
            toast.error((thrown as Error).message);
        } finally {
            busy.value = false;
        }
    };

    const end = () => {
        const a = active;
        active = null;

        if (a) {
            pending = finish(a).catch((thrown) => {
                toast.error((thrown as Error).message);
            });
        }
    };

    const apply = (phase: 'move' | 'up', points: PaintPoint[]) => {
        const a = active;

        if (!a) {
            return;
        }

        if (phase === 'move') {
            for (const point of points) {
                moveTo(a, point);
            }

            schedule(a);
        } else {
            for (const point of points) {
                moveTo(a, point);
            }

            end();
        }
    };

    /** What the stage says the pen, finger or mouse did. */
    const onStroke = (
        phase: 'down' | 'move' | 'up',
        points: PaintPoint[],
        keys: PaintKeys,
    ) => {
        if (phase === 'down') {
            if (starting || active) {
                return;
            }

            // What comes while the stroke is being set up waits for it
            starting = down(points[0], keys).finally(() => {
                starting = null;
                const waiting = queue;
                queue = [];

                for (const [each, at] of waiting) {
                    apply(each, at);
                }
            });

            return;
        }

        if (starting) {
            queue.push([phase, points]);

            return;
        }

        apply(phase, points);
    };

    /** Keys for painting: [ and ] the brush's size (with Shift, its hardness), X swaps the colours. */
    const key = (event: KeyboardEvent, key: string) => {
        if (!tool.value || event.ctrlKey || event.metaKey || event.altKey) {
            return false;
        }

        const s = settings.value;
        const change = (part: Partial<PaintSettings>) => {
            event.preventDefault();

            if (event.type === 'keydown') {
                settings.value = { ...s, ...part };
            }

            return true;
        };

        if (key === '[' || key === '{') {
            return event.shiftKey
                ? change({ hardness: Math.max(0, s.hardness - 10) })
                : change({ size: Math.max(1, Math.round(s.size / 1.2)) });
        }

        if (key === ']' || key === '}') {
            return event.shiftKey
                ? change({ hardness: Math.min(100, s.hardness + 10) })
                : change({
                      size: Math.min(2000, Math.round(s.size * 1.2) + 1),
                  });
        }

        if (key === 'x') {
            event.preventDefault();

            if (event.type === 'keydown') {
                swapColours();
            }

            return true;
        }

        return false;
    };

    // ---- kept

    /** Pictures painted on this page, kept in the Drive once: each to its Drive address. */
    const kept = new Map<string, string>();

    /** The layers with everything painted on this page kept in the Drive, for saving. */
    const keepPainted = async (layers: Layers): Promise<Layers> => {
        const names = new Map<string, string>();

        if (layers.photoMask) {
            names.set(layers.photoMask, `Mask hiding part of ${named()}`);
        }

        for (const layer of layers.items) {
            if ('src' in layer) {
                names.set(layer.src, `${named()} ${layer.name}`);
            }

            if (layer.mask) {
                names.set(layer.mask, `Mask hiding part of ${layer.name}`);
            }
        }

        const local = [
            ...new Set(
                picturesOf(layers).filter((src) => src.startsWith('blob:')),
            ),
        ];

        for (const src of local) {
            if (!kept.has(src)) {
                const blob = await (await fetch(src)).blob();
                const file = await savePhotoPart(
                    blob,
                    names.get(src) ?? named(),
                );
                kept.set(src, `/drive/files/${file.ref_id}`);
            }
        }

        return local.length
            ? swapPictures(layers, (src) => kept.get(src) ?? src)
            : layers;
    };

    /**
     * Once every stroke drawn is kept: undo, redo and saving wait for it, or
     * they would go back from before a stroke being kept, and lose it.
     */
    const idle = async () => {
        await starting;

        while (active) {
            await new Promise((resolve) => requestAnimationFrame(resolve));
        }

        await pending;
    };

    /**
     * A picture made elsewhere (an effect from the shelf) added as a paint
     * layer over everything, as large as the photo, blended as it says.
     */
    const addCanvas = async (
        canvas: HTMLCanvasElement,
        made: { name: string; blend: Blend; opacity: number },
    ) => {
        const layers = options.layers.value;

        if (!layers) {
            return;
        }

        await idle();
        const layer = {
            ...newPaint(
                layers.size,
                await blobUrl(canvas),
                canvas,
                layers.items,
                made.name,
            ),
            blend: made.blend,
            opacity: made.opacity,
        };
        const now = options.layers.value ?? layers;
        options.setLayers({ ...now, items: [...now.items, layer] });
        options.chosen.value = layer.id;
        options.record();
    };

    /** Put down, as the editor starts again. */
    const reset = () => {
        tool.value = null;
        cloneFrom.value = null;
        marker.value = null;
        cloneOffset = null;
        lastPoint = null;
        pickingSource.value = false;
    };

    return {
        tool,
        settings,
        radius,
        marker,
        cloneFrom,
        pickingSource,
        busy,
        target,
        onWhat,
        onStroke,
        key,
        swapColours,
        keepPainted,
        addCanvas,
        idle,
        reset,
    };
}
