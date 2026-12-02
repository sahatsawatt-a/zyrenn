import { computed, ref, shallowRef, watch } from 'vue';
import type { Ref } from 'vue';
import { toast } from 'vue-sonner';
import { savePhotoPart } from '@/lib/drive';
import {
    drawnAlone,
    flatten,
    loadPicture,
    photoOf,
} from '@/lib/graphic/fabric';
import { newPicture } from '@/lib/graphic/layers';
import type { Layer, Layers } from '@/lib/graphic/layers';
import {
    boundsOf,
    boxMask,
    colourMask,
    combine,
    ellipseMask,
    featherMask,
    fullMask,
    growMask,
    invert,
    isEmpty,
    maskOf,
    maskToCanvas,
    polygonMask,
    wandMask,
} from '@/lib/graphic/selection';
import type { Combine, Drawn, Mask, SelectTool } from '@/lib/graphic/selection';

/** The largest side a part copied out of a layer, or a fill, is drawn at. */
const MOST_SIDE = 4096;

/**
 * What is chosen of a photo in the photo editor, and what is done with it:
 * copied or cut to a layer of its own, hidden, kept alone, filled. Done to
 * the chosen layer, or to the photo when none is chosen. Everything made is
 * a picture kept in the Drive (savePhotoPart) that a layer points at -- a
 * copied part, a fill, a mask -- so undoing, saving and opening the photo
 * again take it along.
 */
export function useSelection(options: {
    /** The photo as developed, at the size selections are made in. */
    base: Ref<HTMLCanvasElement | null>;
    layers: Ref<Layers | null>;
    setLayers: (layers: Layers) => void;
    chosen: Ref<string | null>;
    /** A change has come to rest, for undo. */
    record: () => void;
    /** The photo as developed at the size it is saved. */
    fullPhoto: () => Promise<HTMLCanvasElement>;
    /** The photo's name, to name what is made from it. */
    photoName: Ref<string>;
}) {
    const tool = ref<SelectTool | null>(null);
    const how = ref<Combine>('new');
    const tolerance = ref(32);
    const touching = ref(true);
    const mask = shallowRef<Mask | null>(null);
    const busy = ref(false);

    const work = computed(() =>
        options.base.value
            ? {
                  width: options.base.value.width,
                  height: options.base.value.height,
              }
            : null,
    );

    // The photo made again at another size: what was chosen no longer fits it
    watch(work, (now) => {
        if (
            mask.value &&
            (!now ||
                now.width !== mask.value.width ||
                now.height !== mask.value.height)
        ) {
            mask.value = null;
        }
    });

    const has = computed(() => !isEmpty(mask.value));

    /** The layer things are done to, or none for the photo itself. */
    const target = computed<Layer | null>(
        () =>
            options.layers.value?.items.find(
                (layer) => layer.id === options.chosen.value,
            ) ?? null,
    );

    /** What is seen, at the selection's size: what the wand and colours look at. */
    let seen: { key: string; pixels: ImageData } | null = null;
    const seenPixels = async () => {
        const base = options.base.value!;
        const layers = options.layers.value;
        const key = JSON.stringify(layers) + base.width;

        if (seen?.key !== key) {
            const drawn = layers ? await flatten(base, layers) : base;
            const context = drawn.getContext('2d', {
                willReadFrequently: true,
            })!;
            seen = {
                key,
                pixels: context.getImageData(0, 0, drawn.width, drawn.height),
            };
        }

        return seen.pixels;
    };

    /** What a selection tool drew, put with what was chosen. */
    const take = async (drawn: Drawn, override: Combine | null) => {
        const size = work.value;

        if (!size) {
            return;
        }

        const { width, height } = size;
        let shape: Mask;

        switch (drawn.kind) {
            case 'box':
                shape = boxMask(width, height, drawn.from, drawn.to);
                break;
            case 'ellipse':
                shape = ellipseMask(width, height, drawn.from, drawn.to);
                break;
            case 'lasso':
            case 'polygon':
                shape = polygonMask(width, height, drawn.points);
                break;
            case 'wand':
                shape = wandMask(
                    await seenPixels(),
                    drawn.at.x,
                    drawn.at.y,
                    tolerance.value,
                    touching.value,
                );
                break;
            default:
                shape = colourOf(await seenPixels(), drawn.at);
        }

        const made = combine(mask.value, shape, override ?? how.value);
        mask.value = isEmpty(made) ? null : made;
    };

    const colourOf = (pixels: ImageData, at: { x: number; y: number }) => {
        const n = (Math.floor(at.y) * pixels.width + Math.floor(at.x)) * 4;

        return colourMask(
            pixels,
            Array.from(pixels.data.slice(n, n + 4)),
            tolerance.value,
        );
    };

    // ---- changing what is chosen

    const all = () => {
        if (work.value) {
            mask.value = fullMask(work.value.width, work.value.height);
        }
    };
    const none = () => {
        mask.value = null;
    };
    const flip = () => {
        if (work.value) {
            mask.value = mask.value
                ? invert(mask.value)
                : fullMask(work.value.width, work.value.height);
        }
    };
    /** In the selection's pixels: the photo's, scaled to the size it is chosen at. */
    const inWork = (pixels: number) =>
        options.layers.value && work.value
            ? (pixels * work.value.width) / options.layers.value.size.width
            : pixels;
    const grow = (by: number) => {
        if (mask.value) {
            mask.value = growMask(mask.value, inWork(by));
        }
    };
    const feather = (by: number) => {
        if (mask.value) {
            mask.value = featherMask(mask.value, inWork(by));
        }
    };

    // ---- doing something with it

    const named = () =>
        options.photoName.value.replace(/\.[a-z0-9]+$/i, '') || 'Photo';

    /** A canvas kept in the Drive as a PNG, answered with its address. */
    const keep = async (canvas: HTMLCanvasElement, name: string) => {
        const blob = await new Promise<Blob | null>((resolve) =>
            canvas.toBlob(resolve, 'image/png'),
        );

        if (!blob) {
            throw new Error('The picture couldn’t be made.');
        }

        const file = await savePhotoPart(blob, name);

        return `/drive/files/${file.ref_id}`;
    };

    /** A mask as kept: see-through where hidden. */
    const keepMask = (made: Mask, of: string) =>
        keep(maskToCanvas(made), `Mask hiding part of ${of}`);

    /** A layer's mask (or the photo's) as it is now: all shown when it has none. */
    const maskNow = async (src: string | undefined) => {
        const size = work.value!;

        return src
            ? maskOf(await loadPicture(src), size.width, size.height)
            : fullMask(size.width, size.height);
    };

    /** Something done with what is chosen, one at a time, said when it can't be. */
    const doing = async (what: () => Promise<void>) => {
        if (!has.value || !options.layers.value) {
            toast.message('Choose part of the photo first.');

            return;
        }

        busy.value = true;

        try {
            await what();
            options.record();
        } catch (thrown) {
            toast.error((thrown as Error).message);
        } finally {
            busy.value = false;
        }
    };

    /** The layer (or the photo) given a new mask, kept in the Drive. */
    const remask = async (change: (now: Mask) => Mask) => {
        const layers = options.layers.value!;
        const layer = target.value;
        const now = await maskNow(layer ? layer.mask : layers.photoMask);
        const made = change(now);
        const src = await keepMask(made, layer ? layer.name : named());

        options.setLayers(
            layer
                ? {
                      ...layers,
                      items: layers.items.map((each) =>
                          each.id === layer.id
                              ? ({ ...each, mask: src } as Layer)
                              : each,
                      ),
                  }
                : { ...layers, photoMask: src },
        );
    };

    /** What is chosen hidden on the chosen layer, or on the photo. */
    const hide = () =>
        doing(() => remask((now) => combine(now, mask.value!, 'subtract')));

    /** Only what is chosen kept showing. */
    const keepOnly = () =>
        doing(() => remask((now) => combine(now, mask.value!, 'intersect')));

    /** The chosen layer's mask taken off, or the photo's: all of it shows again. */
    const unmask = () => {
        const layers = options.layers.value;
        const layer = target.value;

        if (!layers) {
            return;
        }

        if (layer) {
            options.setLayers({
                ...layers,
                items: layers.items.map((each) => {
                    if (each.id !== layer.id) {
                        return each;
                    }

                    const { mask: _gone, ...rest } = each;

                    return rest as Layer;
                }),
            });
        } else {
            const { photoMask: _gone, ...rest } = layers;
            options.setLayers(rest);
        }

        options.record();
    };

    /**
     * What is chosen as a picture layer of its own, above the layer it came
     * from (or the photo): a picture of `canvas`'s pixels there, cut to the
     * selection's box.
     */
    const asLayer = async (canvas: HTMLCanvasElement, name: string) => {
        const layers = options.layers.value!;
        const chosen = mask.value!;
        const box = boundsOf(chosen)!;
        const size = work.value!;
        const across = canvas.width / size.width;
        const down = canvas.height / size.height;

        // Only what is chosen of it, see-through elsewhere
        const cut = document.createElement('canvas');
        cut.width = canvas.width;
        cut.height = canvas.height;
        const context = cut.getContext('2d')!;
        context.drawImage(canvas, 0, 0);
        context.globalCompositeOperation = 'destination-in';
        context.drawImage(maskToCanvas(chosen), 0, 0, cut.width, cut.height);

        const part = document.createElement('canvas');
        part.width = Math.max(1, Math.ceil(box.width * across));
        part.height = Math.max(1, Math.ceil(box.height * down));
        part.getContext('2d')!.drawImage(
            cut,
            Math.floor(box.x * across),
            Math.floor(box.y * down),
            part.width,
            part.height,
            0,
            0,
            part.width,
            part.height,
        );

        const src = await keep(part, name);
        const toLayers = layers.size.width / size.width;
        const scale = layers.size.width / canvas.width;
        const made = {
            ...newPicture(layers.size, src, name),
            x: (box.x + box.width / 2) * toLayers,
            y: (box.y + box.height / 2) * toLayers,
            scaleX: scale,
            scaleY: scale,
        };
        const at = target.value
            ? layers.items.findIndex((each) => each.id === target.value!.id) + 1
            : 0;

        options.setLayers({
            ...layers,
            items: [
                ...layers.items.slice(0, at),
                made,
                ...layers.items.slice(at),
            ],
        });
        options.chosen.value = made.id;
    };

    /** The pixels of what things are done to: the chosen layer alone, or the photo. */
    const source = async () => {
        const layers = options.layers.value!;
        const layer = target.value;

        if (!layer) {
            return photoOf(await options.fullPhoto(), layers);
        }

        const scale = Math.min(
            1,
            MOST_SIDE / Math.max(layers.size.width, layers.size.height),
        );

        return drawnAlone(layer, layers.size, scale);
    };

    /** What is chosen copied to a layer of its own; `cut`, and hidden where it was. */
    const copyOut = (cut = false) =>
        doing(async () => {
            const from = target.value;
            const name = `${from ? from.name : named()} (part)`;
            const chosen = mask.value!;
            const pixels = await source();

            // Hidden from where it came first: the new layer is then chosen
            if (cut) {
                await remask((now) => combine(now, chosen, 'subtract'));
            }

            await asLayer(pixels, name);
        });

    /** What is chosen filled with a colour, as a layer of its own. */
    const fill = (colour: string) =>
        doing(async () => {
            const layers = options.layers.value!;
            const scale = Math.min(
                1,
                MOST_SIDE / Math.max(layers.size.width, layers.size.height),
            );
            const canvas = document.createElement('canvas');
            canvas.width = Math.round(layers.size.width * scale);
            canvas.height = Math.round(layers.size.height * scale);
            const context = canvas.getContext('2d')!;
            context.fillStyle = colour;
            context.fillRect(0, 0, canvas.width, canvas.height);
            await asLayer(canvas, 'Fill');
        });

    return {
        tool,
        how,
        tolerance,
        touching,
        mask,
        busy,
        has,
        target,
        take,
        all,
        none,
        flip,
        grow,
        feather,
        hide,
        keepOnly,
        unmask,
        copyOut,
        fill,
    };
}
