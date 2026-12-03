<script setup lang="ts">
import { useElementSize } from '@vueuse/core';
import { Canvas, FabricImage, FabricObject, Textbox } from 'fabric';
import {
    computed,
    nextTick,
    onBeforeUnmount,
    onMounted,
    ref,
    shallowRef,
    watch,
} from 'vue';
import { changed, fitPicture } from '@/lib/graphic/layers';
import type { Layer, Layers } from '@/lib/graphic/layers';
import {
    followObject,
    haloOf,
    lookOf,
    maskFrom,
    objectOf,
    photoOf,
    placeFrom,
    placeHalo,
    placeOn,
} from '@/lib/graphic/fabric';
import { hasStyle } from '@/lib/graphic/layers';
import type { PaintKeys, PaintPoint, PaintTool } from '@/lib/graphic/paint';
import type {
    Combine,
    Drawn,
    Mask,
    Point,
    SelectTool,
} from '@/lib/graphic/selection';
import PaintOverlay from './PaintOverlay.vue';
import SelectionOverlay from './SelectionOverlay.vue';

// The photo with its layers over it, as Fabric draws them: chosen, dragged,
// turned and stretched by their handles, words typed into where they are.
// The developed photo lies under them all and is not chosen here. What is
// changed is said back as the layers are kept (update:layers), and once a
// change has come to rest (settle), for undo.

const props = defineProps<{
    /** The photo as developed, at the size it is shown at or larger. */
    base: HTMLCanvasElement;
    layers: Layers;
    /** How much larger than fitting the stage it is shown: 1 fits. */
    zoom?: number;
    /** A selection tool in hand: the layers wait while it is. */
    selectTool?: SelectTool | null;
    /** What is chosen of the photo, in the base's pixels. */
    selection?: Mask | null;
    /** A paint tool in hand: the layers wait while it is. */
    paintTool?: PaintTool | null;
    /** The brush's radius, in the base's pixels. */
    brushRadius?: number;
    /** Where the clone stamp copies from. */
    paintMarker?: Point | null;
}>();
const chosen = defineModel<string | null>('chosen', { default: null });
const emit = defineEmits<{
    'update:layers': [layers: Layers];
    settle: [];
    /** Screen pixels to a photo's pixel when it fits the stage. */
    fit: [scale: number];
    /** A selection tool has drawn something. */
    drawn: [drawn: Drawn, how: Combine | null];
    /** A paint tool is at work: pressed, moved, let go. */
    stroke: [
        phase: 'down' | 'move' | 'up',
        points: PaintPoint[],
        keys: PaintKeys,
    ];
}>();

// Handles in the app's colour, round, a finger's size on a touch screen
Object.assign(FabricObject.ownDefaults, {
    borderColor: '#7c3aed',
    borderScaleFactor: 1.5,
    cornerColor: '#ffffff',
    cornerStrokeColor: '#7c3aed',
    cornerStyle: 'circle',
    cornerSize: 11,
    touchCornerSize: 28,
    transparentCorners: false,
    padding: 4,
});

const box = ref<HTMLElement>();
const element = ref<HTMLCanvasElement>();
const { width: boxWidth, height: boxHeight } = useElementSize(box);
const canvas = shallowRef<Canvas | null>(null);

/**
 * Each layer's object and what it looked like when made; its style's halo
 * under it, and what that was made from.
 */
const objects = new Map<
    string,
    {
        object: FabricObject;
        look: string;
        halo?: FabricObject | null;
        haloKey?: string;
    }
>();
const idOf = new WeakMap<FabricObject, string>();

const fitScale = computed(() =>
    Math.max(
        0.01,
        Math.min(
            (boxWidth.value - 32) / props.layers.size.width,
            (boxHeight.value - 32) / props.layers.size.height,
        ),
    ),
);
watch(fitScale, (scale) => emit('fit', scale), { immediate: true });
const scale = computed(() => fitScale.value * Math.max(1, props.zoom ?? 1));

/** The canvas as large as it is shown, its pixels the photo's at that scale. */
const resize = () => {
    const now = canvas.value;

    if (!now) {
        return;
    }

    now.setDimensions({
        width: Math.round(props.layers.size.width * scale.value),
        height: Math.round(props.layers.size.height * scale.value),
    });
    now.setZoom(scale.value);
    now.requestRenderAll();
};

// ---- what is being painted, shown as it is painted

/** Canvases standing in for a layer's picture, or its mask ('photo': the photo's own), while they are painted. */
const livePictures = new Map<string, HTMLCanvasElement>();
const liveMasks = new Map<string, HTMLCanvasElement>();
/** The photo with its mask as it is being painted, drawn again as it changes. */
let liveBase: HTMLCanvasElement | null = null;
let liveFiltered: HTMLCanvasElement | null = null;

const showPicture = (id: string, element: HTMLCanvasElement) => {
    const object = objects.get(id)?.object;

    if (object instanceof FabricImage) {
        object.setElement(element);
        object.set({ dirty: true });
    }
};

const showMask = (id: string, element: HTMLCanvasElement) => {
    const object = objects.get(id)?.object;

    if (object) {
        object.clipPath = maskFrom(element, props.layers.size);
        object.set({ dirty: true });
    }
};

/** A canvas shown as a layer's picture while it is painted; none puts the layer's own back. */
const livePicture = (id: string, element: HTMLCanvasElement | null) => {
    if (element) {
        livePictures.set(id, element);
        showPicture(id, element);
    } else {
        livePictures.delete(id);
    }
};

/** A canvas shown as a layer's mask (or the photo's, for null) while it is painted. */
const liveMask = (id: string | null, element: HTMLCanvasElement | null) => {
    const key = id ?? 'photo';

    if (!element) {
        liveMasks.delete(key);

        if (!id) {
            void setBase();
        }

        return;
    }

    liveMasks.set(key, element);

    if (id) {
        showMask(id, element);
    } else {
        void setBase();
    }
};

/** What is being painted drawn again, as it is now. */
const repaint = () => {
    const now = canvas.value;

    if (!now) {
        return;
    }

    for (const id of livePictures.keys()) {
        objects.get(id)?.object.set({ dirty: true });
    }

    for (const id of liveMasks.keys()) {
        const object = objects.get(id)?.object;

        if (object) {
            object.set({ dirty: true });
            object.clipPath?.set({ dirty: true });
        }
    }

    const photoMask = liveMasks.get('photo');

    if (liveBase && photoMask) {
        const context = liveBase.getContext('2d')!;
        context.globalCompositeOperation = 'copy';
        context.drawImage(liveFiltered ?? props.base, 0, 0);
        context.globalCompositeOperation = 'destination-in';
        context.drawImage(photoMask, 0, 0, liveBase.width, liveBase.height);
        context.globalCompositeOperation = 'source-over';
        now.backgroundImage?.set({ dirty: true });
    }

    now.requestRenderAll();
};

/** Once the layers as given are all on the canvas. */
const settled = () => reconciling;

defineExpose({ livePicture, liveMask, repaint, settled });

/** How many times the photo has been drawn: only the last asked for is shown. */
let drawing = 0;

const setBase = async () => {
    const now = canvas.value;

    if (!now) {
        return;
    }

    const mine = ++drawing;
    const painting = liveMasks.get('photo');
    // The photo with its filters, under a mask being painted
    const filtered = painting
        ? await photoOf(props.base, props.layers, null)
        : null;
    const masked = painting
        ? await photoOf(props.base, props.layers, painting)
        : null;
    const photo = masked ?? (await photoOf(props.base, props.layers));

    // Asked for again meanwhile: a mask slow to load is not drawn over a newer one
    if (mine !== drawing) {
        return;
    }

    liveFiltered = filtered;
    liveBase = masked;
    now.backgroundImage = new FabricImage(photo, {
        originX: 'left',
        originY: 'top',
        left: 0,
        top: 0,
        scaleX: props.layers.size.width / props.base.width,
        scaleY: props.layers.size.height / props.base.height,
    });
    now.requestRenderAll();
};

/** How many layers are drawn now: a picture is drawn once it has loaded. */
const drawnCount = ref(0);

/** Layers as kept, made the objects on the canvas: added, changed, taken away, in order. */
let reconciling = Promise.resolve();
/** The photo's pixels to each of its own, as the stage shows it: what halos are made at. */
const detail = () => props.base.width / props.layers.size.width;

/** What a layer's halo is made from: its look, its size, and how finely it is shown. */
const haloKeyOf = (layer: Layer) =>
    hasStyle(layer)
        ? `${lookOf(layer)}:${JSON.stringify(layer.style)}:${Math.abs(layer.scaleX).toFixed(4)}:${detail().toFixed(4)}`
        : '';

/**
 * Layers as kept, made the objects on the canvas: added, changed, taken
 * away, in order, each with its style's halo under it. Asked again while it
 * works, it works once more after, on the layers as they are then.
 */
let waiting = false;
const reconcile = () => {
    if (waiting) {
        return;
    }

    waiting = true;
    reconciling = reconciling.then(async () => {
        waiting = false;
        const now = canvas.value;

        if (!now) {
            return;
        }

        // An object made again is not the layer let go of: it stays chosen
        quiet = true;

        try {
            await reconcileNow(now);
        } finally {
            quiet = false;
        }
    });
};

const reconcileNow = async (now: Canvas) => {
    {
        const wanted = new Set(props.layers.items.map((layer) => layer.id));

        for (const [id, { object, halo }] of objects) {
            if (!wanted.has(id)) {
                now.remove(object);

                if (halo) {
                    now.remove(halo);
                }

                objects.delete(id);
            }
        }

        for (const layer of props.layers.items) {
            let had = objects.get(layer.id);
            const look = lookOf(layer);

            if (had && had.look === look) {
                placeOn(had.object, layer);
            } else {
                const made = await objectOf(layer, props.layers.size);
                idOf.set(made, layer.id);

                if (had) {
                    now.remove(had.object);
                }

                now.add(made);
                had = { ...had, object: made, look };
                objects.set(layer.id, had);

                // Still being painted: what is painted shows, not what was kept
                const painting = livePictures.get(layer.id);
                const masking = liveMasks.get(layer.id);

                if (painting) {
                    showPicture(layer.id, painting);
                }

                if (masking) {
                    showMask(layer.id, masking);
                }

                // A picture just added is fitted inside half the photo, once its size is known
                if (layer.kind === 'picture' && !layer.scaleX) {
                    const fitted = fitPicture(props.layers.size, {
                        width: made.width ?? 1,
                        height: made.height ?? 1,
                    });
                    tell(layer.id, { scaleX: fitted, scaleY: fitted });
                    made.set({ scaleX: fitted, scaleY: fitted });
                    emit('settle');
                }
            }

            // Its style: made again when what it is made from changes, else moved
            const haloKey = haloKeyOf(layer);

            if (had.haloKey !== haloKey) {
                const halo = haloKey
                    ? await haloOf(
                          had.object,
                          layer,
                          props.layers.size,
                          detail(),
                      )
                    : null;

                if (had.halo) {
                    now.remove(had.halo);
                }

                if (halo) {
                    now.add(halo);
                }

                had.halo = halo;
                had.haloKey = haloKey;
            } else if (had.halo) {
                placeHalo(had.halo, layer);
            }

            had.halo?.set({ opacity: layer.opacity, visible: !layer.hidden });
        }

        // In the order they are kept, the first at the bottom: each halo under its layer
        const order = props.layers.items.flatMap((layer) => {
            const had = objects.get(layer.id);

            return had ? [...(had.halo ? [had.halo] : []), had.object] : [];
        });
        order.forEach((object, at) => {
            if (now.getObjects().indexOf(object) !== at) {
                now.moveObjectTo(object, at);
            }
        });

        // A tool in hand: the layer it works on is not shown chosen on the canvas
        const chosenObject =
            chosen.value && !props.selectTool && !props.paintTool
                ? objects.get(chosen.value)?.object
                : null;

        if (chosenObject && now.getActiveObject() !== chosenObject) {
            if (chosenObject.selectable && chosenObject.visible) {
                now.setActiveObject(chosenObject);
            }
        } else if (!chosenObject && now.getActiveObject()) {
            letGo(now);
        }

        drawnCount.value = objects.size;
        now.requestRenderAll();
    }
};

/** A layer's halo kept with it while it is dragged, turned or stretched. */
const follow = (object: FabricObject | undefined) => {
    const id = object ? idOf.get(object) : undefined;
    const halo = id ? objects.get(id)?.halo : null;

    if (object && halo) {
        followObject(halo, object);
    }
};

/** Let go of on the canvas by the stage itself, not by a click: the layer stays chosen. */
let quiet = false;
const letGo = (now: Canvas) => {
    const was = quiet;
    quiet = true;
    now.discardActiveObject();
    quiet = was;
};

/** One layer changed as the canvas says, kept. */
const tell = (id: string, change: Partial<Layer>) => {
    emit('update:layers', {
        ...props.layers,
        items: props.layers.items.map((layer) =>
            layer.id === id ? changed(layer, change) : layer,
        ),
    });
};

const told = (object: FabricObject | undefined, settle: boolean) => {
    const id = object ? idOf.get(object) : undefined;

    if (!object || !id) {
        return;
    }

    const change = placeFrom(object);
    const layer = props.layers.items.find((each) => each.id === id);

    // Words: what is typed, and their width; kept as made, so not made again
    if (layer && object instanceof Textbox) {
        objects.set(id, {
            object,
            look: lookOf({ ...layer, ...change } as Layer),
        });
    }

    tell(id, change);

    if (settle) {
        emit('settle');
    }
};

onMounted(() => {
    const made = new Canvas(element.value!, {
        preserveObjectStacking: true,
        // One at a time, as the list chooses them
        selection: false,
        controlsAboveOverlay: true,
        uniformScaling: true,
        enableRetinaScaling: true,
    });
    canvas.value = made;

    made.on('selection:created', (event) => {
        chosen.value = idOf.get(event.selected[0]) ?? null;
    });
    made.on('selection:updated', (event) => {
        chosen.value = idOf.get(event.selected[0]) ?? null;
    });
    made.on('selection:cleared', () => {
        if (!quiet) {
            chosen.value = null;
        }
    });
    made.on('object:moving', (event) => follow(event.target));
    made.on('object:scaling', (event) => follow(event.target));
    made.on('object:rotating', (event) => follow(event.target));
    made.on('object:modified', (event) => told(event.target, true));
    made.on('text:changed', (event) => told(event.target, false));
    made.on('text:editing:exited', (event) => told(event.target, true));

    resize();
    void setBase();
    reconcile();
});

onBeforeUnmount(() => {
    void canvas.value?.dispose();
    canvas.value = null;
    objects.clear();
});

watch(scale, async () => {
    resize();
    await nextTick();
});
watch(
    () => [
        props.base,
        props.layers.photoMask,
        JSON.stringify(props.layers.photoFilters ?? null),
    ],
    setBase,
);

// While a selection or paint tool is in hand the layers are not chosen or moved
watch(
    () => props.selectTool || props.paintTool,
    (tool) => {
        if (canvas.value) {
            canvas.value.skipTargetFind = !!tool;
            letGo(canvas.value);
            canvas.value.requestRenderAll();
            // Put down again: the chosen layer shows chosen
            reconcile();
        }
    },
);

/** "Show again" in hand over a photo with part of it hidden. */
const ghosted = computed(
    () =>
        props.paintTool === 'restore' &&
        !chosen.value &&
        !!props.layers.photoMask,
);
const ghost = ref<HTMLCanvasElement>();
watch([ghost, () => props.base], ([shownOn, base]) => {
    if (shownOn) {
        shownOn.width = base.width;
        shownOn.height = base.height;
        shownOn.getContext('2d')!.drawImage(base, 0, 0);
    }
});

/** The canvas's size on screen, for the selection drawn over it. */
const shown = computed(() => ({
    width: Math.round(props.layers.size.width * scale.value),
    height: Math.round(props.layers.size.height * scale.value),
}));
watch(
    () => props.layers.size,
    () => {
        resize();
        void setBase();
    },
);
watch(() => props.layers.items, reconcile, { deep: true });
watch(chosen, reconcile);

// Zoomed, what was in the middle stays in the middle
watch(
    () => props.zoom ?? 1,
    async () => {
        const scroller = box.value;

        if (!scroller) {
            return;
        }

        const across =
            (scroller.scrollLeft + scroller.clientWidth / 2) /
            scroller.scrollWidth;
        const down =
            (scroller.scrollTop + scroller.clientHeight / 2) /
            scroller.scrollHeight;
        await nextTick();
        scroller.scrollLeft =
            across * scroller.scrollWidth - scroller.clientWidth / 2;
        scroller.scrollTop =
            down * scroller.scrollHeight - scroller.clientHeight / 2;
    },
    { flush: 'pre' },
);
</script>

<template>
    <div
        ref="box"
        class="relative flex size-full"
        :class="(zoom ?? 1) > 1 ? 'overflow-auto' : 'overflow-hidden'"
        data-test="graphic-stage"
        :data-drawn="drawnCount"
    >
        <div class="m-auto shrink-0 p-4">
            <div
                class="relative bg-[repeating-conic-gradient(#e5e5e5_0%_25%,#fff_0%_50%)] bg-[length:16px_16px] shadow-sm"
            >
                <!-- What is hidden of the photo, faint, to see where to brush it back -->
                <canvas
                    v-if="ghosted"
                    ref="ghost"
                    class="pointer-events-none absolute inset-0 size-full opacity-30"
                    data-test="photo-ghost"
                />
                <canvas ref="element" />
                <SelectionOverlay
                    :width="shown.width"
                    :height="shown.height"
                    :work="{ width: base.width, height: base.height }"
                    :tool="selectTool ?? null"
                    :selection="selection ?? null"
                    class="z-10"
                    @drawn="(drawn, how) => emit('drawn', drawn, how)"
                />
                <PaintOverlay
                    v-if="paintTool"
                    :width="shown.width"
                    :height="shown.height"
                    :work="{ width: base.width, height: base.height }"
                    :tool="paintTool"
                    :radius="brushRadius ?? 10"
                    :marker="paintMarker ?? null"
                    class="z-20"
                    @stroke="
                        (phase, points, keys) =>
                            emit('stroke', phase, points, keys)
                    "
                />
            </div>
        </div>
    </div>
</template>
