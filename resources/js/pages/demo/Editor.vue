<script setup lang="ts">
import { Head } from '@inertiajs/vue3';
import {
    Blend,
    Brush,
    ChevronDown,
    Circle,
    Copy,
    Crop,
    Droplet,
    Eraser,
    Eye,
    EyeOff,
    FileImage,
    Film,
    Grid2x2,
    Hand,
    Image as ImageIcon,
    LayoutTemplate,
    Lock,
    Move,
    PaintBucket,
    Palette,
    Pipette,
    Plus,
    Redo2,
    Scissors,
    Shapes,
    Sparkles,
    Square,
    Stamp,
    SunMedium,
    Tag,
    Type,
    Undo2,
    Upload,
    Wand2,
    ZoomIn,
    Lasso,
    Layers,
    History,
    SlidersHorizontal,
    Smile,
    Frame,
    Images,
    Clapperboard,
} from '@lucide/vue';
import type { Component } from 'vue';
import { useEventListener } from '@vueuse/core';
import { computed, ref } from 'vue';

// A demo of the photo and design editor asked for on 2026-11-28 -- full
// page, Photoshop and PhotoScape X and Canva in one -- to cut what doesn't
// matter before it is built. Nothing here edits anything: it shows what
// each part would be, and which phase of .plan/graphics/plan.md builds it.

type Mode = 'photo' | 'design';
const mode = ref<Mode>('photo');
const showPhases = ref(true);
const starting = ref(false);

// ---- the menus ----

type Item = { label: string; phase: number; note?: string };
const menus: Record<string, Item[]> = {
    File: [
        { label: 'New design…', phase: 6, note: 'sizes, templates' },
        { label: 'Open from Drive…', phase: 1 },
        { label: 'Save', phase: 2, note: 'layered file + picture' },
        { label: 'Save as a copy', phase: 2 },
        { label: 'Export PNG / JPG / WebP', phase: 1 },
        { label: 'Export PDF', phase: 6 },
        { label: 'Export PSD (Photoshop)', phase: 6 },
        { label: 'Send to the Planner', phase: 6 },
    ],
    Edit: [
        { label: 'Undo / Redo', phase: 1 },
        { label: 'Cut / Copy / Paste', phase: 3 },
        { label: 'Paste as a new layer', phase: 2 },
        { label: 'Fill selection…', phase: 3 },
        { label: 'Free transform', phase: 2 },
        {
            label: 'Content-aware fill',
            phase: 4,
            note: 'heal over a selection',
        },
    ],
    Image: [
        {
            label: 'Develop… (crop, light, colour, detail, looks)',
            phase: 1,
            note: 'today’s editor',
        },
        { label: 'Canvas size…', phase: 2 },
        { label: 'Picture size…', phase: 1 },
        { label: 'Turn and flip', phase: 1 },
        { label: 'Straighten', phase: 1 },
        { label: 'Trim edges', phase: 2 },
    ],
    Layer: [
        { label: 'New layer / paint layer', phase: 2 },
        {
            label: 'New adjustment layer',
            phase: 2,
            note: 'levels, curves, HSL, …',
        },
        { label: 'Duplicate / Delete', phase: 2 },
        { label: 'Group / Ungroup', phase: 2 },
        { label: 'Add mask', phase: 3 },
        { label: 'Layer style (shadow, stroke, glow)', phase: 5 },
        { label: 'Merge down / Flatten', phase: 2 },
    ],
    Select: [
        { label: 'All / Deselect / Invert', phase: 3 },
        { label: 'Subject (AI)', phase: 7, note: 'same model as cut-out' },
        { label: 'Colour range…', phase: 3 },
        { label: 'Feather / Grow / Shrink', phase: 3 },
    ],
    Filter: [
        { label: 'Blur (gaussian, motion, radial, lens)', phase: 5 },
        { label: 'Sharpen / Unsharp mask', phase: 5 },
        { label: 'Noise (add, reduce)', phase: 5 },
        { label: 'Pixelate / Mosaic', phase: 5 },
        { label: 'Distort (liquify, twirl, bulge)', phase: 5 },
        { label: 'Stylize (emboss, outline, posterize)', phase: 5 },
        { label: 'Vignette / Film grain', phase: 5 },
    ],
    Extras: [
        { label: 'Remove background', phase: 7, note: 'local model' },
        { label: 'Collage…', phase: 7 },
        { label: 'Combine side by side…', phase: 7 },
        { label: 'Batch edit…', phase: 7 },
        { label: 'Make a GIF…', phase: 7 },
        { label: 'Frames', phase: 7 },
        { label: 'Stickers', phase: 7 },
        { label: 'Red eye', phase: 4 },
    ],
    View: [
        { label: 'Zoom in / out / Fit / 100%', phase: 1 },
        { label: 'Rulers and guides', phase: 2 },
        { label: 'Grid and snapping', phase: 2 },
        { label: 'Hold \\ to compare with the original', phase: 1 },
    ],
};
const menuOpen = ref<string | null>(null);

// ---- the tools ----

type Tool = {
    id: string;
    label: string;
    icon: Component;
    phase: number;
    options: string[];
};
const photoTools: Tool[] = [
    {
        id: 'move',
        label: 'Move',
        icon: Move,
        phase: 2,
        options: [
            'Auto-pick layer',
            'Show handles',
            'Align ⟷ ⟺ ↕',
            'Spread evenly',
        ],
    },
    {
        id: 'marquee',
        label: 'Box / ellipse select',
        icon: Square,
        phase: 3,
        options: [
            'New · Add · Take away · Cross',
            'Feather 0 px',
            'Ratio: free',
        ],
    },
    {
        id: 'lasso',
        label: 'Lasso',
        icon: Lasso,
        phase: 3,
        options: ['Freehand · Polygon · Magnetic', 'Feather 0 px'],
    },
    {
        id: 'wand',
        label: 'Magic wand',
        icon: Wand2,
        phase: 3,
        options: [
            'Tolerance 32',
            'Touching only',
            'All layers',
            'Select subject (AI)',
        ],
    },
    {
        id: 'crop',
        label: 'Crop',
        icon: Crop,
        phase: 1,
        options: [
            'Ratio: free · 1:1 · 4:5 · 16:9 · 9:16',
            'Straighten',
            'Turn ⟲ ⟳',
            'Flip',
        ],
    },
    {
        id: 'eyedropper',
        label: 'Eyedropper',
        icon: Pipette,
        phase: 4,
        options: ['Sample: point · 3×3 · 5×5', 'This layer · All layers'],
    },
    {
        id: 'heal',
        label: 'Spot heal',
        icon: Sparkles,
        phase: 4,
        options: ['Size 40 px', 'Content-aware', 'Red eye'],
    },
    {
        id: 'brush',
        label: 'Brush',
        icon: Brush,
        phase: 4,
        options: [
            'Size 24 px',
            'Hardness 80%',
            'Opacity 100%',
            'Flow 100%',
            'Pen pressure',
        ],
    },
    {
        id: 'clone',
        label: 'Clone stamp',
        icon: Stamp,
        phase: 4,
        options: ['Alt+click to pick the source', 'Aligned', 'Size 40 px'],
    },
    {
        id: 'eraser',
        label: 'Eraser',
        icon: Eraser,
        phase: 4,
        options: ['Size 24 px', 'Hardness 80%', 'Background eraser'],
    },
    {
        id: 'fill',
        label: 'Gradient / bucket',
        icon: PaintBucket,
        phase: 4,
        options: ['Linear · Radial · Angle', 'Tolerance 32', 'Opacity 100%'],
    },
    {
        id: 'dodge',
        label: 'Dodge / burn / sponge',
        icon: SunMedium,
        phase: 4,
        options: ['Range: midtones', 'Strength 50%'],
    },
    {
        id: 'blur',
        label: 'Blur / sharpen / smudge',
        icon: Droplet,
        phase: 4,
        options: ['Strength 50%', 'Size 30 px'],
    },
    {
        id: 'text',
        label: 'Text',
        icon: Type,
        phase: 2,
        options: [
            'Font: Inter · Sarabun · Kanit · …',
            'Size 64',
            'Bold · Italic',
            'Align',
            'Line height',
            'Curved text',
        ],
    },
    {
        id: 'shape',
        label: 'Shapes and lines',
        icon: Shapes,
        phase: 2,
        options: [
            'Box · Ellipse · Line · Arrow · Star · Polygon',
            'Fill',
            'Stroke 4 px',
            'Corners 12',
        ],
    },
    {
        id: 'mark',
        label: 'Marks (numbers, labels, arrows)',
        icon: Tag,
        phase: 1,
        options: ['Number · Label · Arrow', 'Colour', 'Key below / beside'],
    },
    {
        id: 'hide',
        label: 'Hide (blur, pixelate, black box)',
        icon: EyeOff,
        phase: 1,
        options: ['Blur · Pixelate · Black box'],
    },
    {
        id: 'hand',
        label: 'Hand',
        icon: Hand,
        phase: 1,
        options: ['Space to hold', 'Fit · 100%'],
    },
    {
        id: 'zoom',
        label: 'Zoom',
        icon: ZoomIn,
        phase: 1,
        options: ['Click in · Alt+click out', 'Scroll with Ctrl'],
    },
];
const tool = ref('text');
const toolNow = computed(
    () => photoTools.find((each) => each.id === tool.value) ?? photoTools[0],
);

// ---- design (Canva) side ----

type DesignTab =
    | 'templates'
    | 'elements'
    | 'text'
    | 'photos'
    | 'uploads'
    | 'brand'
    | 'resize';
const designTabs: { id: DesignTab; label: string; icon: Component }[] = [
    { id: 'templates', label: 'Templates', icon: LayoutTemplate },
    { id: 'elements', label: 'Elements', icon: Shapes },
    { id: 'text', label: 'Text', icon: Type },
    { id: 'photos', label: 'Drive', icon: Images },
    { id: 'uploads', label: 'Uploads', icon: Upload },
    { id: 'brand', label: 'Brand kit', icon: Palette },
    { id: 'resize', label: 'Resize', icon: Copy },
];
const designTab = ref<DesignTab>('templates');

const sizes = [
    { label: 'Instagram post', size: '1080 × 1080' },
    { label: 'Instagram portrait', size: '1080 × 1350' },
    { label: 'Instagram / Facebook story', size: '1080 × 1920' },
    { label: 'Facebook post', size: '1200 × 630' },
    { label: 'LinkedIn post', size: '1200 × 627' },
    { label: 'Threads', size: '1080 × 1350' },
    { label: 'YouTube thumbnail', size: '1280 × 720' },
    { label: 'Slide 16:9', size: '1920 × 1080' },
    { label: 'A4 poster', size: '210 × 297 mm' },
    { label: 'Custom size', size: 'any' },
];
const templates = [
    { label: 'Launch', tint: 'from-violet-600/80 to-fuchsia-500/40' },
    { label: 'New feature', tint: 'from-sky-600/80 to-indigo-700/30' },
    { label: 'Quote', tint: 'from-amber-500/70 to-orange-700/40' },
    { label: 'How-to steps', tint: 'from-emerald-700/80 to-teal-900/30' },
    { label: 'Event', tint: 'from-rose-600/80 to-red-800/30' },
    { label: 'Sale', tint: 'from-yellow-400/80 to-lime-600/30' },
    { label: 'Before / after', tint: 'from-slate-700/70 to-slate-900/30' },
    { label: 'Carousel', tint: 'from-cyan-500/70 to-blue-800/40' },
];
const elements = [
    'Shapes',
    'Lines and arrows',
    'Stickers',
    'Icons',
    'Frames (photo masks)',
    'Photo grids',
    'Charts',
    'Gradients',
];
const textStyles = [
    'Add a heading',
    'Add a subheading',
    'Add body text',
    'Thai heading (Kanit)',
    'Text in a pill',
    'Curved text',
];

// ---- right panels ----

type Panel = 'properties' | 'develop' | 'history';
const panel = ref<Panel>('develop');
const develop = ref({
    exposure: 0,
    contrast: 12,
    highlights: -20,
    shadows: 18,
    warmth: 6,
    saturation: 10,
    sharpen: 30,
});

type DemoLayer = {
    id: string;
    name: string;
    kind: string;
    icon: Component;
    visible: boolean;
    locked: boolean;
    blend: string;
    opacity: number;
};
const layers = ref<DemoLayer[]>([
    {
        id: 'title',
        name: 'Plan it. Post it.',
        kind: 'Text',
        icon: Type,
        visible: true,
        locked: false,
        blend: 'Normal',
        opacity: 100,
    },
    {
        id: 'badge',
        name: 'Badge',
        kind: 'Shape',
        icon: Circle,
        visible: true,
        locked: false,
        blend: 'Normal',
        opacity: 100,
    },
    {
        id: 'paint',
        name: 'Sun glow (paint)',
        kind: 'Paint',
        icon: Brush,
        visible: true,
        locked: false,
        blend: 'Screen',
        opacity: 45,
    },
    {
        id: 'curves',
        name: 'Curves',
        kind: 'Adjustment',
        icon: SlidersHorizontal,
        visible: true,
        locked: false,
        blend: 'Normal',
        opacity: 100,
    },
    {
        id: 'photo',
        name: 'Photo',
        kind: 'Photo (Develop)',
        icon: ImageIcon,
        visible: true,
        locked: true,
        blend: 'Normal',
        opacity: 100,
    },
]);
const chosen = ref('title');
const chosenLayer = computed(() =>
    layers.value.find((each) => each.id === chosen.value),
);
const blends = [
    'Normal',
    'Multiply',
    'Screen',
    'Overlay',
    'Soft light',
    'Hard light',
    'Colour dodge',
    'Colour burn',
    'Darken',
    'Lighten',
    'Difference',
    'Hue',
    'Saturation',
    'Colour',
    'Luminosity',
];
const history = [
    'Opened Photo',
    'Develop: light',
    'Added Curves',
    'Painted Glow',
    'Added Badge',
    'Typed “Plan it. Post it.”',
];

// ---- things on the canvas, dragged about ----

const spots = ref<Record<string, { x: number; y: number }>>({
    title: { x: 6, y: 7 },
    badge: { x: 72, y: 66 },
});
let dragging: {
    id: string;
    x: number;
    y: number;
    from: { x: number; y: number };
    box: DOMRect;
} | null = null;
const grab = (id: string, event: PointerEvent) => {
    chosen.value = id;
    const box = (
        event.currentTarget as HTMLElement
    ).parentElement!.getBoundingClientRect();
    dragging = {
        id,
        x: event.clientX,
        y: event.clientY,
        from: { ...spots.value[id] },
        box,
    };
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
};
const drag = (event: PointerEvent) => {
    if (!dragging) {
        return;
    }

    spots.value[dragging.id] = {
        x:
            dragging.from.x +
            ((event.clientX - dragging.x) / dragging.box.width) * 100,
        y:
            dragging.from.y +
            ((event.clientY - dragging.y) / dragging.box.height) * 100,
    };
};
const drop = () => {
    dragging = null;
};

const shown = (id: string) =>
    layers.value.find((each) => each.id === id)?.visible ?? true;

// ---- the real photo, and what Develop, the looks and the layers do to it ----

// Free photos from Unsplash (by way of picsum.photos), kept in public/demo/editor
const PHOTOS: Record<string, { src: string; by: string }> = {
    road: { src: '/demo/editor/road.jpg', by: 'Andrew Ridley' },
    fjord: { src: '/demo/editor/fjord.jpg', by: 'Unsplash' },
    snow: { src: '/demo/editor/snow.jpg', by: 'Unsplash' },
    river: { src: '/demo/editor/river.jpg', by: 'Unsplash' },
};
const photo = ref('road');
const comparing = ref(false);

useEventListener(window, 'keydown', (event: KeyboardEvent) => {
    if (event.key === '\\') {
        comparing.value = true;
    }
});
useEventListener(window, 'keyup', (event: KeyboardEvent) => {
    if (event.key === '\\') {
        comparing.value = false;
    }
});

const LOOKS: Record<string, Partial<typeof develop.value>> = {
    Original: {
        exposure: 0,
        contrast: 0,
        highlights: 0,
        shadows: 0,
        warmth: 0,
        saturation: 0,
        sharpen: 0,
    },
    Vivid: {
        exposure: 4,
        contrast: 22,
        highlights: -15,
        shadows: 15,
        warmth: 4,
        saturation: 40,
        sharpen: 35,
    },
    Warm: {
        exposure: 4,
        contrast: 10,
        highlights: -10,
        shadows: 10,
        warmth: 45,
        saturation: 12,
        sharpen: 20,
    },
    Cool: {
        exposure: 0,
        contrast: 12,
        highlights: -10,
        shadows: 8,
        warmth: -45,
        saturation: 5,
        sharpen: 20,
    },
    Mono: {
        exposure: 2,
        contrast: 30,
        highlights: -10,
        shadows: 10,
        warmth: 0,
        saturation: -100,
        sharpen: 30,
    },
    Film: {
        exposure: 6,
        contrast: -12,
        highlights: -25,
        shadows: 30,
        warmth: 18,
        saturation: -20,
        sharpen: 0,
    },
};
const look = ref('');
const takeLook = (name: string) => {
    look.value = name;
    develop.value = { ...develop.value, ...LOOKS[name] };
};

// Develop's sliders as the browser's own filters -- close to what the real one does to pixels
const photoFilter = computed(() => {
    if (comparing.value) {
        return 'none';
    }

    const d = develop.value;
    const light = 1 + d.exposure / 100 + d.shadows / 1200 + d.highlights / 350;

    return [
        `brightness(${light.toFixed(3)})`,
        `contrast(${(1 + d.contrast / 100).toFixed(3)})`,
        `saturate(${(1 + d.saturation / 100).toFixed(3)})`,
        d.warmth > 0 ? `sepia(${(d.warmth / 150).toFixed(3)})` : '',
        d.warmth < 0 ? `hue-rotate(${(d.warmth * 0.25).toFixed(1)}deg)` : '',
        d.sharpen > 0 ? 'url(#demo-sharpen)' : '',
    ].join(' ');
});
const sharpenKernel = computed(() => {
    const a = develop.value.sharpen / 250;

    return `0 ${-a} 0 ${-a} ${1 + 4 * a} ${-a} 0 ${-a} 0`;
});

const BLEND_CSS: Record<string, string> = {
    Normal: 'normal',
    Multiply: 'multiply',
    Screen: 'screen',
    Overlay: 'overlay',
    'Soft light': 'soft-light',
    'Hard light': 'hard-light',
    'Colour dodge': 'color-dodge',
    'Colour burn': 'color-burn',
    Darken: 'darken',
    Lighten: 'lighten',
    Difference: 'difference',
    Hue: 'hue',
    Saturation: 'saturation',
    Colour: 'color',
    Luminosity: 'luminosity',
};

/** A layer's opacity and blend, as the canvas draws it. */
const layerStyle = (id: string) => {
    const layer = layers.value.find((each) => each.id === id);

    return layer
        ? {
              opacity: layer.opacity / 100,
              mixBlendMode: BLEND_CSS[layer.blend] as never,
          }
        : {};
};

const curves = ref(8);
const pages = ref(3);
</script>

<template>
    <Head title="Editor demo" />
    <div
        class="flex h-[calc(100dvh-4rem)] min-h-0 flex-col bg-neutral-900 text-[13px] text-neutral-200"
        @click="menuOpen = null"
    >
        <!-- Menus, the mode, saving -->
        <div
            class="flex h-10 shrink-0 items-center gap-1 border-b border-neutral-800 px-2"
        >
            <button
                type="button"
                class="mr-1 rounded px-2 py-1 font-semibold text-white hover:bg-neutral-800"
                @click.stop="starting = true"
            >
                Start
            </button>
            <div v-for="(items, name) in menus" :key="name" class="relative">
                <button
                    type="button"
                    class="rounded px-2 py-1 hover:bg-neutral-800"
                    :class="menuOpen === name && 'bg-neutral-800'"
                    @click.stop="menuOpen = menuOpen === name ? null : name"
                >
                    {{ name }}
                </button>
                <div
                    v-if="menuOpen === name"
                    class="bg-neutral-850 absolute top-8 left-0 z-30 w-80 rounded-md border border-neutral-700 bg-neutral-800 p-1 shadow-xl"
                    @click.stop
                >
                    <div
                        v-for="item in items"
                        :key="item.label"
                        class="flex items-center gap-2 rounded px-2 py-1.5 hover:bg-neutral-700"
                    >
                        <span class="flex-1">{{ item.label }}</span>
                        <span
                            v-if="item.note"
                            class="text-[11px] text-neutral-400"
                            >{{ item.note }}</span
                        >
                        <span
                            v-if="showPhases"
                            class="rounded bg-violet-600/30 px-1.5 text-[10px] text-violet-200"
                            >P{{ item.phase }}</span
                        >
                    </div>
                </div>
            </div>

            <div class="ml-auto flex items-center gap-2">
                <label
                    class="flex items-center gap-1.5 text-xs text-neutral-400"
                >
                    <input
                        v-model="showPhases"
                        type="checkbox"
                        class="accent-violet-500"
                    />
                    Show phases
                </label>
                <div class="flex rounded-md bg-neutral-800 p-0.5">
                    <button
                        v-for="each in ['photo', 'design'] as Mode[]"
                        :key="each"
                        type="button"
                        class="rounded px-3 py-1 capitalize"
                        :class="
                            mode === each
                                ? 'bg-violet-600 text-white'
                                : 'text-neutral-400 hover:text-white'
                        "
                        @click="mode = each"
                    >
                        {{
                            each === 'photo'
                                ? 'Photo (Photoshop)'
                                : 'Design (Canva)'
                        }}
                    </button>
                </div>
                <button
                    type="button"
                    class="rounded p-1.5 hover:bg-neutral-800"
                    aria-label="Undo"
                >
                    <Undo2 class="size-4" />
                </button>
                <button
                    type="button"
                    class="rounded p-1.5 hover:bg-neutral-800"
                    aria-label="Redo"
                >
                    <Redo2 class="size-4" />
                </button>
                <span
                    class="rounded bg-neutral-800 px-2 py-1 text-xs tabular-nums"
                    >62%</span
                >
                <button
                    type="button"
                    class="rounded-md bg-violet-600 px-3 py-1 font-medium text-white hover:bg-violet-500"
                >
                    Save
                </button>
            </div>
        </div>

        <!-- What the tool in hand is set to (photo mode) -->
        <div
            v-if="mode === 'photo'"
            class="flex h-9 shrink-0 items-center gap-3 border-b border-neutral-800 px-3 text-xs"
        >
            <component :is="toolNow.icon" class="size-4 text-violet-300" />
            <span class="font-medium text-white">{{ toolNow.label }}</span>
            <span
                v-for="option in toolNow.options"
                :key="option"
                class="rounded border border-neutral-700 px-2 py-0.5 text-neutral-300"
                >{{ option }}</span
            >
            <span
                v-if="showPhases"
                class="ml-auto rounded bg-violet-600/30 px-1.5 text-[10px] text-violet-200"
                >P{{ toolNow.phase }}</span
            >
        </div>

        <div class="flex min-h-0 flex-1">
            <!-- Tools (photo) or Canva's side panel (design) -->
            <div
                v-if="mode === 'photo'"
                class="flex w-12 shrink-0 flex-col items-center gap-0.5 overflow-y-auto border-r border-neutral-800 py-2"
            >
                <button
                    v-for="each in photoTools"
                    :key="each.id"
                    type="button"
                    class="relative rounded-md p-2"
                    :class="
                        tool === each.id
                            ? 'bg-violet-600 text-white'
                            : 'text-neutral-400 hover:bg-neutral-800 hover:text-white'
                    "
                    :title="`${each.label}${showPhases ? ` (phase ${each.phase})` : ''}`"
                    @click="tool = each.id"
                >
                    <component :is="each.icon" class="size-4" />
                    <span
                        v-if="showPhases"
                        class="absolute -right-0.5 -bottom-0.5 rounded bg-neutral-700 px-0.5 text-[8px] leading-tight text-neutral-300"
                        >{{ each.phase }}</span
                    >
                </button>
                <div class="mt-auto flex flex-col items-center gap-1 pt-2">
                    <div class="relative size-8">
                        <span
                            class="absolute top-0 left-0 size-5 rounded border border-neutral-500 bg-violet-500"
                        />
                        <span
                            class="absolute right-0 bottom-0 size-5 rounded border border-neutral-500 bg-white"
                        />
                    </div>
                </div>
            </div>
            <template v-else>
                <div
                    class="flex w-16 shrink-0 flex-col items-center gap-1 border-r border-neutral-800 py-2"
                >
                    <button
                        v-for="each in designTabs"
                        :key="each.id"
                        type="button"
                        class="flex w-14 flex-col items-center gap-0.5 rounded-md py-1.5 text-[10px]"
                        :class="
                            designTab === each.id
                                ? 'bg-neutral-800 text-white'
                                : 'text-neutral-400 hover:text-white'
                        "
                        @click="designTab = each.id"
                    >
                        <component :is="each.icon" class="size-4" />
                        {{ each.label }}
                    </button>
                </div>
                <div
                    class="w-72 shrink-0 overflow-y-auto border-r border-neutral-800 p-3"
                >
                    <p
                        class="mb-2 flex items-center justify-between text-xs font-medium text-white"
                    >
                        {{
                            designTabs.find((each) => each.id === designTab)
                                ?.label
                        }}
                        <span
                            v-if="showPhases"
                            class="rounded bg-violet-600/30 px-1.5 text-[10px] text-violet-200"
                            >P6</span
                        >
                    </p>
                    <div
                        v-if="designTab === 'templates'"
                        class="grid grid-cols-2 gap-2"
                    >
                        <div
                            v-for="(each, at) in templates"
                            :key="each.label"
                            class="relative aspect-square overflow-hidden rounded-md"
                        >
                            <img
                                :src="Object.values(PHOTOS)[at % 4].src"
                                alt=""
                                class="absolute inset-0 size-full object-cover"
                            />
                            <div
                                class="absolute inset-0 flex items-end bg-gradient-to-t p-2 text-xs font-semibold text-white"
                                :class="each.tint"
                            >
                                {{ each.label }}
                            </div>
                        </div>
                    </div>
                    <div
                        v-else-if="designTab === 'elements'"
                        class="grid gap-2"
                    >
                        <div
                            v-for="each in elements"
                            :key="each"
                            class="rounded-md bg-neutral-800 px-3 py-3"
                        >
                            {{ each }}
                        </div>
                    </div>
                    <div v-else-if="designTab === 'text'" class="grid gap-2">
                        <div
                            v-for="(each, at) in textStyles"
                            :key="each"
                            class="rounded-md bg-neutral-800 px-3 py-2"
                            :class="
                                at === 0
                                    ? 'text-lg font-bold'
                                    : at === 1
                                      ? 'font-semibold'
                                      : ''
                            "
                        >
                            {{ each }}
                        </div>
                    </div>
                    <div
                        v-else-if="designTab === 'photos'"
                        class="grid grid-cols-3 gap-1.5"
                    >
                        <button
                            v-for="(each, key) in PHOTOS"
                            :key="key"
                            type="button"
                            class="aspect-square overflow-hidden rounded ring-violet-500"
                            :class="photo === key && 'ring-2'"
                            :title="`Use it as the photo (by ${each.by})`"
                            @click="photo = key"
                        >
                            <img
                                :src="each.src"
                                alt=""
                                class="size-full object-cover"
                            />
                        </button>
                    </div>
                    <div
                        v-else-if="designTab === 'uploads'"
                        class="rounded-md border border-dashed border-neutral-600 p-6 text-center text-neutral-400"
                    >
                        Drop pictures here, or paste
                    </div>
                    <div v-else-if="designTab === 'brand'" class="grid gap-3">
                        <div>
                            <p class="mb-1 text-xs text-neutral-400">
                                The project’s colours
                            </p>
                            <div class="flex gap-1.5">
                                <span
                                    v-for="c in [
                                        'bg-violet-600',
                                        'bg-fuchsia-500',
                                        'bg-neutral-900',
                                        'bg-white',
                                        'bg-amber-400',
                                    ]"
                                    :key="c"
                                    class="size-7 rounded border border-neutral-600"
                                    :class="c"
                                />
                            </div>
                        </div>
                        <div>
                            <p class="mb-1 text-xs text-neutral-400">Fonts</p>
                            <p class="text-lg font-bold">
                                Heading · Inter Bold
                            </p>
                            <p>Body · Sarabun</p>
                        </div>
                        <div>
                            <p class="mb-1 text-xs text-neutral-400">Logos</p>
                            <div
                                class="flex h-12 items-center justify-center rounded bg-neutral-800 font-bold text-white"
                            >
                                ZyrenN
                            </div>
                        </div>
                    </div>
                    <div v-else class="grid gap-1.5">
                        <p class="text-xs text-neutral-400">
                            Make it again at other sizes: everything rearranged
                            to fit.
                        </p>
                        <label
                            v-for="each in sizes.slice(0, 7)"
                            :key="each.label"
                            class="flex items-center gap-2 rounded bg-neutral-800 px-2 py-1.5"
                        >
                            <input type="checkbox" class="accent-violet-500" />
                            {{ each.label }}
                            <span
                                class="ml-auto text-[11px] text-neutral-400"
                                >{{ each.size }}</span
                            >
                        </label>
                    </div>
                </div>
            </template>

            <!-- The canvas -->
            <div class="relative flex min-w-0 flex-1 flex-col">
                <div
                    class="flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-[repeating-conic-gradient(#262626_0%_25%,#1f1f1f_0%_50%)] bg-[length:24px_24px] p-6"
                    @pointermove="drag"
                    @pointerup="drop"
                >
                    <div
                        class="relative aspect-square h-full max-h-[560px] overflow-hidden rounded-sm shadow-2xl"
                        @click="chosen = 'photo'"
                    >
                        <!-- The photo, with Develop on it; held \\ shows it as it was -->
                        <img
                            v-if="shown('photo')"
                            :src="PHOTOS[photo].src"
                            alt=""
                            draggable="false"
                            class="absolute inset-0 size-full object-cover select-none"
                            :style="{
                                filter: photoFilter,
                                ...layerStyle('photo'),
                            }"
                        />
                        <svg class="absolute size-0" aria-hidden="true">
                            <filter id="demo-sharpen">
                                <feConvolveMatrix
                                    order="3"
                                    :kernelMatrix="sharpenKernel"
                                    preserveAlpha="true"
                                />
                            </filter>
                        </svg>
                        <!-- An adjustment layer: changes what is under it, as Curves does -->
                        <div
                            v-if="shown('curves') && !comparing"
                            class="pointer-events-none absolute inset-0"
                            :style="{
                                backdropFilter: `contrast(${1 + curves / 100}) saturate(${1 + curves / 200})`,
                                opacity: layerStyle('curves').opacity,
                            }"
                        />
                        <div
                            v-if="shown('paint') && !comparing"
                            class="pointer-events-none absolute -top-[20%] -right-[15%] size-[75%] rounded-full bg-[radial-gradient(circle,rgba(255,200,120,0.7),rgba(255,160,70,0.25)_40%,transparent_65%)]"
                            :style="layerStyle('paint')"
                        />
                        <div
                            v-if="shown('badge')"
                            class="absolute flex size-20 cursor-move items-center justify-center rounded-full bg-white text-center text-[11px] leading-tight font-bold text-violet-700 shadow-lg"
                            :class="
                                chosen === 'badge' &&
                                'ring-2 ring-sky-400 ring-offset-2 ring-offset-transparent'
                            "
                            :style="{
                                left: `${spots.badge.x}%`,
                                top: `${spots.badge.y}%`,
                                ...layerStyle('badge'),
                            }"
                            @pointerdown.stop="grab('badge', $event)"
                            @click.stop
                        >
                            NEW<br />Planner
                        </div>
                        <div
                            v-if="shown('title')"
                            class="absolute cursor-move px-2 leading-none font-black tracking-tight text-neutral-900"
                            :class="
                                chosen === 'title' &&
                                'outline-2 outline-sky-400 outline-dashed'
                            "
                            :style="{
                                left: `${spots.title.x}%`,
                                top: `${spots.title.y}%`,
                                ...layerStyle('title'),
                            }"
                            @pointerdown.stop="grab('title', $event)"
                            @click.stop
                        >
                            <span class="block text-[2.6rem]">Plan it.</span>
                            <span class="block text-[2.6rem] text-violet-700"
                                >Post it.</span
                            >
                            <span
                                class="mt-2 block text-sm font-semibold tracking-normal text-neutral-700"
                                >The ZyrenN Planner is here</span
                            >
                            <template v-if="chosen === 'title'">
                                <span
                                    v-for="corner in [
                                        '-top-1 -left-1',
                                        '-top-1 -right-1',
                                        '-bottom-1 -left-1',
                                        '-bottom-1 -right-1',
                                    ]"
                                    :key="corner"
                                    class="absolute size-2 border border-sky-400 bg-white"
                                    :class="corner"
                                />
                                <span
                                    class="absolute -top-6 left-1/2 size-2 -translate-x-1/2 rounded-full border border-sky-400 bg-white"
                                />
                            </template>
                        </div>
                    </div>
                </div>
                <!-- Pages (design) / what it is (photo) -->
                <div
                    class="flex h-9 shrink-0 items-center gap-2 border-t border-neutral-800 px-3 text-xs text-neutral-400"
                >
                    <template v-if="mode === 'design'">
                        <span
                            v-for="n in pages"
                            :key="n"
                            class="flex h-6 w-6 items-center justify-center rounded border"
                            :class="
                                n === 1
                                    ? 'border-violet-500 text-white'
                                    : 'border-neutral-700'
                            "
                            >{{ n }}</span
                        >
                        <button
                            type="button"
                            class="flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-neutral-800"
                            @click="pages++"
                        >
                            <Plus class="size-3" /> Page
                        </button>
                        <span class="ml-2"
                            >Pages go out as one carousel post</span
                        >
                        <span
                            v-if="showPhases"
                            class="rounded bg-violet-600/30 px-1.5 text-[10px] text-violet-200"
                            >P6</span
                        >
                    </template>
                    <template v-else>
                        <span>1080 × 1080 px</span>
                        <span>·</span>
                        <span>sRGB 8-bit</span>
                        <span>·</span>
                        <span>5 layers</span>
                    </template>
                    <span class="ml-auto"
                        >Hold
                        <kbd class="rounded bg-neutral-800 px-1">\</kbd> to
                        compare</span
                    >
                </div>
            </div>

            <!-- Panels -->
            <div
                class="flex w-72 shrink-0 flex-col border-l border-neutral-800"
            >
                <div class="flex shrink-0 border-b border-neutral-800">
                    <button
                        v-for="each in [
                            ['develop', 'Develop', SlidersHorizontal],
                            ['properties', 'Properties', Blend],
                            ['history', 'History', History],
                        ] as const"
                        :key="each[0]"
                        type="button"
                        class="flex flex-1 items-center justify-center gap-1 py-2 text-xs"
                        :class="
                            panel === each[0]
                                ? 'border-b-2 border-violet-500 text-white'
                                : 'text-neutral-400'
                        "
                        @click="panel = each[0]"
                    >
                        <component :is="each[2]" class="size-3.5" />
                        {{ each[1] }}
                    </button>
                </div>
                <div class="min-h-0 flex-1 overflow-y-auto p-3">
                    <div v-if="panel === 'develop'" class="grid gap-2.5">
                        <p
                            class="flex items-center justify-between text-xs text-neutral-400"
                        >
                            The photo layer, as today’s editor does it
                            <span
                                v-if="showPhases"
                                class="rounded bg-violet-600/30 px-1.5 text-[10px] text-violet-200"
                                >P1</span
                            >
                        </p>
                        <div class="flex gap-1">
                            <button
                                v-for="name in Object.keys(LOOKS)"
                                :key="name"
                                type="button"
                                class="rounded px-1.5 py-0.5 text-[11px]"
                                :class="
                                    look === name
                                        ? 'bg-violet-600 text-white'
                                        : 'bg-neutral-800 hover:bg-neutral-700'
                                "
                                @click="takeLook(name)"
                            >
                                {{ name }}
                            </button>
                        </div>
                        <button
                            type="button"
                            class="touch-none rounded border border-neutral-700 py-1 text-xs select-none hover:bg-neutral-800"
                            :class="comparing && 'border-violet-500 text-white'"
                            @pointerdown="comparing = true"
                            @pointerup="comparing = false"
                            @pointerleave="comparing = false"
                        >
                            Hold to see the original
                        </button>
                        <label
                            v-for="(value, key) in develop"
                            :key="key"
                            class="grid gap-0.5"
                        >
                            <span class="flex justify-between capitalize"
                                ><span>{{ key }}</span
                                ><span class="text-neutral-400 tabular-nums">{{
                                    value
                                }}</span></span
                            >
                            <input
                                v-model.number="develop[key]"
                                type="range"
                                min="-100"
                                max="100"
                                class="accent-violet-500"
                            />
                        </label>
                        <div
                            class="grid grid-cols-3 gap-1 pt-1 text-center text-[11px]"
                        >
                            <span class="rounded bg-neutral-800 py-1"
                                >Curves</span
                            >
                            <span class="rounded bg-neutral-800 py-1">HSL</span>
                            <span class="rounded bg-neutral-800 py-1"
                                >Levels</span
                            >
                            <span class="rounded bg-neutral-800 py-1"
                                >Detail</span
                            >
                            <span class="rounded bg-neutral-800 py-1"
                                >Histogram</span
                            >
                            <span class="rounded bg-neutral-800 py-1"
                                >Export</span
                            >
                        </div>
                    </div>
                    <div v-else-if="panel === 'properties'" class="grid gap-3">
                        <p class="text-xs text-neutral-400">
                            {{ chosenLayer?.kind }}: {{ chosenLayer?.name }}
                        </p>
                        <div class="grid grid-cols-2 gap-2 text-xs">
                            <span class="rounded bg-neutral-800 px-2 py-1"
                                >X 86</span
                            ><span class="rounded bg-neutral-800 px-2 py-1"
                                >Y 670</span
                            >
                            <span class="rounded bg-neutral-800 px-2 py-1"
                                >W 610</span
                            ><span class="rounded bg-neutral-800 px-2 py-1"
                                >H 72</span
                            >
                            <span class="rounded bg-neutral-800 px-2 py-1"
                                >Turn 0°</span
                            ><span class="rounded bg-neutral-800 px-2 py-1"
                                >Corners 0</span
                            >
                        </div>
                        <label
                            v-if="chosen === 'curves'"
                            class="grid gap-1 text-xs"
                        >
                            <span class="flex justify-between"
                                ><span>S-curve strength</span
                                ><span class="text-neutral-400 tabular-nums">{{
                                    curves
                                }}</span></span
                            >
                            <input
                                v-model.number="curves"
                                type="range"
                                min="-50"
                                max="60"
                                class="accent-violet-500"
                            />
                            <span class="text-neutral-400"
                                >Changes every layer under it, and nothing
                                above.</span
                            >
                        </label>
                        <template v-if="chosen === 'title'">
                            <p class="text-xs text-neutral-400">Text</p>
                            <div class="grid gap-1.5 text-xs">
                                <span
                                    class="flex items-center justify-between rounded bg-neutral-800 px-2 py-1"
                                    >Inter Black <ChevronDown class="size-3"
                                /></span>
                                <span class="rounded bg-neutral-800 px-2 py-1"
                                    >64 px · spacing -2 · line 1.1</span
                                >
                                <span class="rounded bg-neutral-800 px-2 py-1"
                                    >Colour #ffffff · Shadow · Outline</span
                                >
                            </div>
                        </template>
                        <p
                            class="flex items-center justify-between text-xs text-neutral-400"
                        >
                            Layer style
                            <span
                                v-if="showPhases"
                                class="rounded bg-violet-600/30 px-1.5 text-[10px] text-violet-200"
                                >P5</span
                            >
                        </p>
                        <div class="grid grid-cols-2 gap-1 text-[11px]">
                            <span
                                v-for="style in [
                                    'Drop shadow',
                                    'Stroke',
                                    'Outer glow',
                                    'Inner shadow',
                                    'Colour overlay',
                                    'Gradient overlay',
                                ]"
                                :key="style"
                                class="rounded bg-neutral-800 px-2 py-1"
                                >{{ style }}</span
                            >
                        </div>
                    </div>
                    <ol v-else class="grid gap-1">
                        <li
                            v-for="(step, at) in history"
                            :key="step"
                            class="rounded px-2 py-1"
                            :class="
                                at === history.length - 1
                                    ? 'bg-violet-600/30 text-white'
                                    : 'text-neutral-300'
                            "
                        >
                            {{ step }}
                        </li>
                    </ol>
                </div>

                <!-- Layers -->
                <div
                    class="flex h-[46%] shrink-0 flex-col border-t border-neutral-800"
                >
                    <div class="flex shrink-0 items-center gap-2 px-3 py-2">
                        <Layers class="size-3.5" /><span
                            class="font-medium text-white"
                            >Layers</span
                        >
                        <span
                            v-if="showPhases"
                            class="rounded bg-violet-600/30 px-1.5 text-[10px] text-violet-200"
                            >P2</span
                        >
                        <button
                            type="button"
                            class="ml-auto rounded p-1 hover:bg-neutral-800"
                            aria-label="New layer"
                        >
                            <Plus class="size-3.5" />
                        </button>
                    </div>
                    <div
                        v-if="chosenLayer"
                        class="flex shrink-0 gap-2 px-3 pb-2 text-xs"
                    >
                        <select
                            v-model="chosenLayer.blend"
                            class="min-w-0 flex-1 rounded bg-neutral-800 px-1.5 py-1"
                        >
                            <option v-for="blend in blends" :key="blend">
                                {{ blend }}
                            </option>
                        </select>
                        <span
                            class="flex items-center gap-1 rounded bg-neutral-800 px-1.5"
                        >
                            <input
                                v-model.number="chosenLayer.opacity"
                                type="range"
                                min="0"
                                max="100"
                                class="w-16 accent-violet-500"
                            />{{ chosenLayer.opacity }}%
                        </span>
                    </div>
                    <ul class="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
                        <li
                            v-for="layer in layers"
                            :key="layer.id"
                            class="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1.5"
                            :class="
                                chosen === layer.id
                                    ? 'bg-violet-600/30 text-white'
                                    : 'hover:bg-neutral-800'
                            "
                            @click="chosen = layer.id"
                        >
                            <button
                                type="button"
                                class="text-neutral-400 hover:text-white"
                                @click.stop="layer.visible = !layer.visible"
                            >
                                <component
                                    :is="layer.visible ? Eye : EyeOff"
                                    class="size-3.5"
                                />
                            </button>
                            <span
                                class="flex size-7 items-center justify-center rounded bg-neutral-800"
                                ><component :is="layer.icon" class="size-3.5"
                            /></span>
                            <span class="min-w-0 flex-1 truncate">{{
                                layer.name
                            }}</span>
                            <span class="text-[10px] text-neutral-500">{{
                                layer.blend !== 'Normal' ? layer.blend : ''
                            }}</span>
                            <Lock
                                v-if="layer.locked"
                                class="size-3 text-neutral-500"
                            />
                        </li>
                    </ul>
                </div>
            </div>
        </div>

        <!-- Where you start: a size, a photo, or one of the extras -->
        <div
            v-if="starting"
            class="fixed inset-0 z-40 flex items-center justify-center bg-black/60 p-6"
            @click="starting = false"
        >
            <div
                class="max-h-full w-full max-w-4xl overflow-y-auto rounded-xl border border-neutral-700 bg-neutral-900 p-5"
                @click.stop
            >
                <p class="mb-1 text-base font-semibold text-white">
                    Start something
                </p>
                <p class="mb-4 text-xs text-neutral-400">
                    The Media app’s “New”, and File › New design.
                </p>
                <p
                    class="mb-2 flex items-center gap-2 text-xs font-medium text-neutral-300"
                >
                    A design, at a size
                    <span
                        v-if="showPhases"
                        class="rounded bg-violet-600/30 px-1.5 text-[10px] text-violet-200"
                        >P6</span
                    >
                </p>
                <div class="mb-5 grid grid-cols-2 gap-2 sm:grid-cols-5">
                    <div
                        v-for="each in sizes"
                        :key="each.label"
                        class="rounded-md bg-neutral-800 p-2"
                    >
                        <p class="text-xs text-white">{{ each.label }}</p>
                        <p class="text-[11px] text-neutral-400">
                            {{ each.size }}
                        </p>
                    </div>
                </div>
                <p class="mb-2 text-xs font-medium text-neutral-300">Or</p>
                <div class="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    <div
                        v-for="each in [
                            [
                                'Edit a photo',
                                FileImage,
                                1,
                                'From the Drive or your computer',
                            ],
                            [
                                'Remove a background',
                                Scissors,
                                7,
                                'Cut a person or a thing out',
                            ],
                            [
                                'Collage',
                                Grid2x2,
                                7,
                                'Photos in a grid, with borders',
                            ],
                            [
                                'Combine',
                                Frame,
                                7,
                                'Side by side, or one above another',
                            ],
                            [
                                'Batch edit',
                                Copy,
                                7,
                                'One edit or size for many photos',
                            ],
                            ['Make a GIF', Film, 7, 'From several photos'],
                            [
                                'Stickers and frames',
                                Smile,
                                7,
                                'Decorate a photo',
                            ],
                            [
                                'Edit a video',
                                Clapperboard,
                                8,
                                'The video editor, full page',
                            ],
                        ] as const"
                        :key="each[0]"
                        class="flex items-start gap-2 rounded-md bg-neutral-800 p-3"
                    >
                        <component
                            :is="each[1]"
                            class="mt-0.5 size-4 text-violet-300"
                        />
                        <div class="min-w-0 flex-1">
                            <p class="text-white">{{ each[0] }}</p>
                            <p class="text-[11px] text-neutral-400">
                                {{ each[3] }}
                            </p>
                        </div>
                        <span
                            v-if="showPhases"
                            class="rounded bg-violet-600/30 px-1.5 text-[10px] text-violet-200"
                            >P{{ each[2] }}</span
                        >
                    </div>
                </div>
            </div>
        </div>
    </div>
</template>
