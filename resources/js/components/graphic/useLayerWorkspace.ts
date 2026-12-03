import {
    Bandage,
    Brush,
    Circle,
    Droplet,
    Eraser,
    Eye,
    Fingerprint,
    Lasso,
    MoonStar,
    MousePointer2,
    PaintBucket,
    Palette,
    Pentagon,
    Pipette,
    Rainbow,
    ScanEye,
    Square,
    Stamp,
    SunMedium,
    Triangle,
    Wand2,
} from '@lucide/vue';
import { useEventListener } from '@vueuse/core';
import { computed, ref, shallowRef, watch } from 'vue';
import type { Component, Ref } from 'vue';
import { drawEffect } from '@/lib/graphic/effects';
import type { Effect } from '@/lib/graphic/effects';
import { newFilter } from '@/lib/graphic/filters';
import type { Filter } from '@/lib/graphic/filters';
import { copyOf } from '@/lib/graphic/layers';
import type { Layer, Layers } from '@/lib/graphic/layers';
import type { PaintTool } from '@/lib/graphic/paint';
import type { SelectTool } from '@/lib/graphic/selection';
import { usePaint } from './usePaint';
import type { PaintStage } from './usePaint';
import { useCutout } from './useCutout';
import { useSelection } from './useSelection';

/** A tool over the picture while its layers are out: moving them, choosing part of it, or painting. */
export type Hand =
    | { kind: 'move' }
    | { kind: 'select'; id: SelectTool }
    | { kind: 'paint'; id: PaintTool };

/**
 * Layers over a picture, worked on: what is chosen of it (useSelection),
 * painting on it (usePaint), the tools in hand and their keys, effects and
 * filters, pasting a picture onto it -- the photo editor's Layers tool and
 * the design editor's page alike. `base` is the picture under the layers at
 * the size they are worked on; `active` says whether keys and pasting are
 * the workspace's now.
 */
export function useLayerWorkspace(options: {
    base: Ref<HTMLCanvasElement | null>;
    layers: Ref<Layers | null>;
    setLayers: (layers: Layers) => void;
    record: (name?: string) => void;
    /** What says how the picture under the layers lies: its crop and turns. */
    lie?: () => string;
    /** Its name, to name what is made from it. */
    name: Ref<string>;
    /** The picture under the layers at the size it is saved. */
    fullPhoto: () => Promise<HTMLCanvasElement>;
    active: () => boolean;
}) {
    const { layers, setLayers } = options;
    const chosenLayer = ref<string | null>(null);
    /** The layers list, to upload a pasted picture through. */
    const panel = shallowRef<{
        upload: (file: File) => unknown;
    } | null>(null);

    /** Filters on the photo itself. */
    const photoFilters = computed<Filter[] | undefined>({
        get: () => layers.value?.photoFilters,
        set: (filters) => {
            if (!layers.value) {
                return;
            }

            const { photoFilters: _gone, ...rest } = layers.value;
            setLayers(
                filters?.length ? { ...rest, photoFilters: filters } : rest,
            );
        },
    });

    /**
     * An effect from the shelf: an overlay drawn at the photo's working size and
     * laid over everything as a paint layer, or a look put on the photo itself.
     */
    const addEffect = async (effect: Effect) => {
        const base = options.base.value;

        if (!base || !layers.value) {
            return;
        }

        if (effect.filter) {
            photoFilters.value = [
                ...(photoFilters.value ?? []),
                newFilter(effect.filter.kind, effect.filter),
            ];
            chosenLayer.value = null;
            options.record();

            return;
        }

        await paint.addCanvas(
            drawEffect(
                effect,
                base.width,
                base.height,
                Math.floor(Math.random() * 1e9),
            ),
            {
                name: effect.label,
                blend: effect.blend ?? 'normal',
                opacity: effect.opacity ?? 1,
            },
        );
    };

    const layerItems = computed<Layer[]>({
        get: () => layers.value?.items ?? [],
        set: (items) => layers.value && setLayers({ ...layers.value, items }),
    });

    // ---- choosing part of it ----

    const selection = useSelection({
        base: options.base,
        layers,
        setLayers,
        chosen: chosenLayer,
        record: () => options.record(),
        fullPhoto: options.fullPhoto,
        photoName: options.name,
    });

    // ---- painting on it ----

    const stage = shallowRef<PaintStage | null>(null);

    const paint = usePaint({
        base: options.base,
        layers,
        setLayers,
        chosen: chosenLayer,
        record: () => options.record(),
        selection: selection.mask,
        stage: () => stage.value,
        photoName: options.name,
    });

    // ---- its background removed ----

    const cutout = useCutout({
        base: options.base,
        layers,
        setLayers,
        record: (name) => options.record(name),
        lie: options.lie,
        idle: paint.idle,
    });

    // One tool in hand at a time: choosing, or painting
    watch(selection.tool, (now) => now && (paint.tool.value = null));
    watch(paint.tool, (now) => now && (selection.tool.value = null));

    /** A tool over the photo while its layers are out: moving them, choosing part of it, or painting. */
    type Hand =
        | { kind: 'move' }
        | { kind: 'select'; id: SelectTool }
        | { kind: 'paint'; id: PaintTool };

    const handTools: {
        hand: Hand;
        label: string;
        /** Its key, and whether Shift goes with it; none for some. */
        key?: string;
        shift?: boolean;
        icon: Component;
        /** The first of a group, set apart from the one above. */
        group?: boolean;
    }[] = [
        {
            hand: { kind: 'move' },
            label: 'Move layers',
            key: 'v',
            icon: MousePointer2,
        },
        {
            hand: { kind: 'select', id: 'box' },
            label: 'Choose a box',
            key: 'm',
            icon: Square,
            group: true,
        },
        {
            hand: { kind: 'select', id: 'ellipse' },
            label: 'Choose an ellipse',
            key: 'm',
            shift: true,
            icon: Circle,
        },
        {
            hand: { kind: 'select', id: 'lasso' },
            label: 'Choose by drawing round it',
            key: 'l',
            icon: Lasso,
        },
        {
            hand: { kind: 'select', id: 'polygon' },
            label: 'Choose by clicking round it',
            key: 'p',
            icon: Pentagon,
        },
        {
            hand: { kind: 'select', id: 'wand' },
            label: 'Magic wand: what is alike',
            key: 'w',
            icon: Wand2,
        },
        {
            hand: { kind: 'select', id: 'colour' },
            label: 'Choose a colour',
            key: 'c',
            icon: Palette,
        },
        {
            hand: { kind: 'paint', id: 'brush' },
            label: 'Brush',
            key: 'b',
            icon: Brush,
            group: true,
        },
        {
            hand: { kind: 'paint', id: 'eraser' },
            label: 'Eraser',
            key: 'e',
            icon: Eraser,
        },
        {
            hand: { kind: 'paint', id: 'restore' },
            label: 'Show again what is hidden',
            key: 'e',
            shift: true,
            icon: Eye,
        },
        {
            hand: { kind: 'paint', id: 'bucket' },
            label: 'Paint bucket',
            key: 'g',
            icon: PaintBucket,
        },
        {
            hand: { kind: 'paint', id: 'gradient' },
            label: 'Gradient',
            key: 'g',
            shift: true,
            icon: Rainbow,
        },
        {
            hand: { kind: 'paint', id: 'eyedropper' },
            label: 'Eyedropper',
            key: 'i',
            icon: Pipette,
        },
        {
            hand: { kind: 'paint', id: 'clone' },
            label: 'Clone stamp',
            key: 's',
            icon: Stamp,
            group: true,
        },
        {
            hand: { kind: 'paint', id: 'heal' },
            label: 'Spot healing',
            key: 'j',
            icon: Bandage,
        },
        {
            hand: { kind: 'paint', id: 'redeye' },
            label: 'Red eye',
            key: 'j',
            shift: true,
            icon: ScanEye,
        },
        {
            hand: { kind: 'paint', id: 'dodge' },
            label: 'Dodge: lighten',
            key: 'o',
            icon: SunMedium,
        },
        {
            hand: { kind: 'paint', id: 'burn' },
            label: 'Burn: darken',
            key: 'o',
            shift: true,
            icon: MoonStar,
        },
        {
            hand: { kind: 'paint', id: 'blur' },
            label: 'Blur',
            key: 'r',
            icon: Droplet,
        },
        {
            hand: { kind: 'paint', id: 'sharpen' },
            label: 'Sharpen',
            key: 'r',
            shift: true,
            icon: Triangle,
        },
        {
            hand: { kind: 'paint', id: 'smudge' },
            label: 'Smudge',
            icon: Fingerprint,
        },
    ];

    const holding = (hand: Hand) =>
        hand.kind === 'move'
            ? !selection.tool.value && !paint.tool.value
            : hand.kind === 'select'
              ? selection.tool.value === hand.id
              : paint.tool.value === hand.id;

    const takeUp = (hand: Hand) => {
        selection.tool.value = hand.kind === 'select' ? hand.id : null;
        paint.tool.value = hand.kind === 'paint' ? hand.id : null;
    };

    const keyName = (each: (typeof handTools)[number]) =>
        each.key
            ? `${each.shift ? 'Shift+' : ''}${each.key.toUpperCase()}`
            : '';

    const testId = (hand: Hand) =>
        hand.kind === 'paint'
            ? `paint-tool-${hand.id}`
            : `select-tool-${hand.kind === 'select' ? hand.id : 'move'}`;

    /**
     * Keys for what is chosen of the photo: Ctrl+A all, Ctrl+D none, Ctrl+Shift+I
     * the rest; with something chosen, Delete hides it and Ctrl+J copies it to a
     * layer (with Shift, cuts it); a tool's letter takes it up.
     */
    const selectionKey = (
        event: KeyboardEvent,
        command: boolean,
        key: string,
    ) => {
        const down = event.type === 'keydown';
        const act = (what: () => unknown) => {
            event.preventDefault();

            if (down) {
                void what();
            }

            return true;
        };

        if (command && key === 'a') {
            return act(selection.all);
        }

        if (command && key === 'd') {
            return act(selection.none);
        }

        if (command && event.shiftKey && key === 'i') {
            return act(selection.flip);
        }

        if (selection.has.value && (key === 'delete' || key === 'backspace')) {
            return act(selection.hide);
        }

        if (selection.has.value && command && key === 'j') {
            return act(() => selection.copyOut(event.shiftKey));
        }

        const picked = handTools.find(
            (each) => each.key === key && !!each.shift === event.shiftKey,
        );

        if (picked && !command && !event.altKey) {
            return act(() => takeUp(picked.hand));
        }

        return false;
    };

    /** The chosen layer moved by the arrow keys: a pixel, or ten with Shift. */
    const nudge = (key: string, far: boolean) => {
        const step = far ? 10 : 1;
        const by = {
            arrowleft: [-step, 0],
            arrowright: [step, 0],
            arrowup: [0, -step],
            arrowdown: [0, step],
        }[key];

        if (!by) {
            return false;
        }

        layerItems.value = layerItems.value.map((layer) =>
            layer.id === chosenLayer.value && !layer.locked
                ? { ...layer, x: layer.x + by[0], y: layer.y + by[1] }
                : layer,
        );

        return true;
    };

    /** Keys for the chosen layer: Delete takes it away, Ctrl+J copies it, arrows move it. */
    const layerKey = (event: KeyboardEvent, command: boolean, key: string) => {
        const typing = (event.target as HTMLElement | null)?.closest?.(
            'input, textarea, select, [contenteditable="true"]',
        );

        if (!options.active() || typing) {
            return false;
        }

        if (paint.key(event, key) || selectionKey(event, command, key)) {
            return true;
        }

        if (!chosenLayer.value) {
            return false;
        }

        const chosen = layerItems.value.find(
            (layer) => layer.id === chosenLayer.value,
        );

        if (!chosen) {
            return false;
        }

        const down = event.type === 'keydown';

        if (key === 'delete' || key === 'backspace') {
            event.preventDefault();

            if (down) {
                layerItems.value = layerItems.value.filter(
                    (layer) => layer.id !== chosen.id,
                );
                chosenLayer.value = null;
                options.record();
            }

            return true;
        }

        if (command && key === 'j') {
            event.preventDefault();

            if (down && layers.value) {
                const made = copyOf(chosen, layers.value.size);
                layerItems.value = [...layerItems.value, made];
                chosenLayer.value = made.id;
                options.record();
            }

            return true;
        }

        if (key.startsWith('arrow')) {
            event.preventDefault();

            if (down) {
                nudge(key, event.shiftKey);
            } else {
                options.record();
            }

            return true;
        }

        return false;
    };

    // A picture pasted while the layers are out is laid over the photo
    useEventListener(window, 'paste', (event: ClipboardEvent) => {
        if (!options.active()) {
            return;
        }

        const picture = [...(event.clipboardData?.files ?? [])].find((file) =>
            file.type.startsWith('image/'),
        );

        if (picture) {
            event.preventDefault();
            panel.value?.upload(picture);
        }
    });
    return {
        chosen: chosenLayer,
        stage,
        panel,
        selection,
        paint,
        cutout,
        photoFilters,
        layerItems,
        addEffect,
        handTools,
        holding,
        takeUp,
        keyName,
        testId,
        /** A key for the layers: true when it was theirs. */
        key: layerKey,
    };
}
