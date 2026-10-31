<script setup lang="ts">
import {
    ChevronLeft,
    ChevronRight,
    Download,
    ExternalLink,
    HardDrive,
    Maximize,
    Minus,
    Plus,
    SlidersHorizontal,
    X,
} from '@lucide/vue';
import { useElementSize, useEventListener, useScrollLock } from '@vueuse/core';
import {
    computed,
    defineAsyncComponent,
    nextTick,
    reactive,
    ref,
    watch,
} from 'vue';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useMediaViewer } from '@/composables/useMediaViewer';
import type { EditedPicture } from '@/composables/useMediaViewer';
import VideoPlayer from '@/components/media/VideoPlayer.vue';
import Tip from '@/components/common/Tip.vue';

// Brings Three.js with it, so only once a model is opened
const ModelViewer = defineAsyncComponent(
    () => import('@/components/model/ModelViewer.vue'),
);
const PhotoEditor = defineAsyncComponent(
    () => import('@/components/photo/PhotoEditor.vue'),
);

const { items, index, isOpen, current, close, step, replace } =
    useMediaViewer();

// A picture edited where it is shown: only where whoever opened it may
// change it (the opener gave it a way to keep the edit)
const editing = ref(false);
const editable = computed(
    () => current.value?.type === 'image' && !!current.value.edit,
);

const edited = (picture: EditedPicture) => {
    const item = current.value;

    if (item?.type === 'image' && item.edit) {
        item.edit(picture);
        replace(index.value, picture.src);
    }
};

// Zoom resizes the element rather than CSS-scaling it: a transform: scale()
// stretches a bitmap rasterised at the fitted size, which blurs photos and
// turns vector diagrams into pixels. Real dimensions make the browser redraw
// at every zoom level, from the full-resolution source.
const MIN_SCALE = 0.1;
// Photos can go to 8x their own pixels; diagrams are vectors and stay sharp
const MAX_ACTUAL = 8;

const view = reactive({ scale: 1, x: 0, y: 0 });
const stage = ref<HTMLElement | null>(null);
const content = ref<HTMLElement | null>(null);
const stageSize = useElementSize(stage);

// The item's own size: image pixels, or a diagram's viewBox
const natural = reactive({ width: 0, height: 0 });

// Padding around a diagram's card (p-6 on each side)
const CARD_PADDING = 48;

// Scale at which the whole item fits the stage. Photos are never enlarged to
// fit; diagrams are, since they have no pixels to lose.
const fit = computed(() => {
    if (!natural.width || !natural.height || !stageSize.width.value) {
        return 1;
    }

    const padding = current.value?.type === 'svg' ? CARD_PADDING : 0;
    const scale = Math.min(
        (stageSize.width.value * 0.94 - padding) / natural.width,
        (stageSize.height.value * 0.96 - padding) / natural.height,
    );

    return current.value?.type === 'image' ? Math.min(1, scale) : scale;
});

// Size relative to the item's own pixels (1 = actual size)
const actual = computed(() => fit.value * view.scale);

const box = computed(() =>
    natural.width && stageSize.width.value
        ? {
              width: `${natural.width * actual.value}px`,
              height: `${natural.height * actual.value}px`,
          }
        : undefined,
);

const maxScale = computed(() => Math.max(MAX_ACTUAL / fit.value, 2));

const reset = () => Object.assign(view, { scale: 1, x: 0, y: 0 });

const onImageLoad = (event: Event) => {
    const image = event.target as HTMLImageElement;
    Object.assign(natural, {
        width: image.naturalWidth,
        height: image.naturalHeight,
    });
};

const measureSvg = () => {
    const svg = stage.value?.querySelector<SVGSVGElement>('.viewer-svg svg');
    const viewBox = svg?.viewBox.baseVal;

    if (svg && viewBox?.width) {
        Object.assign(natural, {
            width: viewBox.width,
            height: viewBox.height,
        });
    } else if (svg) {
        const rect = svg.getBoundingClientRect();
        Object.assign(natural, { width: rect.width, height: rect.height });
    }
};

watch(current, async (item) => {
    reset();
    Object.assign(natural, { width: 0, height: 0 });

    if (item?.type === 'svg') {
        await nextTick();
        measureSvg();
    }
});

const bodyLock = useScrollLock(document.body);
watch(isOpen, (open) => (bodyLock.value = open));

const title = computed(() => {
    const item = current.value;

    if (!item) {
        return '';
    }

    return item.type === 'image' ? (item.alt ?? '') : (item.title ?? '');
});

// A diagram kept as a picture, by whoever opened it
const save = computed(() =>
    current.value?.type === 'svg' ? current.value.save : undefined,
);
const saveMenuOpen = ref(false);
const saving = ref(false);

type ImageType = 'png' | 'svg';

const imageTypes: { id: ImageType; label: string; hint: string }[] = [
    { id: 'png', label: 'PNG', hint: 'A picture, for slides and chats' },
    { id: 'svg', label: 'SVG', hint: 'Sharp at any size, and editable' },
];

const IMAGE_TYPE_KEY = 'zyrenn.diagramImageType';
const imageType = ref<ImageType>('png');

try {
    const saved = localStorage.getItem(IMAGE_TYPE_KEY);

    if (imageTypes.some((type) => type.id === saved)) {
        imageType.value = saved as ImageType;
    }
} catch {
    // Storage blocked: every save starts from PNG
}

function chooseImageType(type: ImageType): void {
    imageType.value = type;

    try {
        localStorage.setItem(IMAGE_TYPE_KEY, type);
    } catch {
        // Storage blocked: remembered for this visit only
    }
}

const saveAs = async (to: 'download' | 'drive') => {
    if (!save.value || saving.value) {
        return;
    }

    saving.value = true;

    try {
        await save.value.run(imageType.value, to);
    } finally {
        saving.value = false;
    }
};

// A video is played rather than looked over, and a 3D model turned by its
// own controls: no zoom, no panning, and the clicks on it are its own
const playing = computed(
    () => current.value?.type === 'video' || current.value?.type === 'model',
);

// Zoom keeping the point under (clientX, clientY) fixed; the stage centre by default
const zoomTo = (scale: number, clientX?: number, clientY?: number) => {
    const next = Math.min(maxScale.value, Math.max(MIN_SCALE, scale));
    const rect = stage.value?.getBoundingClientRect();

    if (rect) {
        const cx =
            (clientX ?? rect.left + rect.width / 2) -
            rect.left -
            rect.width / 2;
        const cy =
            (clientY ?? rect.top + rect.height / 2) -
            rect.top -
            rect.height / 2;
        const ratio = next / view.scale;

        view.x = cx - (cx - view.x) * ratio;
        view.y = cy - (cy - view.y) * ratio;
    }

    view.scale = next;
};

const onWheel = (event: WheelEvent) => {
    if (playing.value) {
        return;
    }

    zoomTo(
        view.scale * Math.exp(-event.deltaY * 0.0015),
        event.clientX,
        event.clientY,
    );
};

// Drag to pan
let drag: { x: number; y: number; startX: number; startY: number } | null =
    null;

const onPointerDown = (event: PointerEvent) => {
    // Capturing the pointer would take it away from the video's own controls
    if (event.button !== 0 || playing.value) {
        return;
    }

    drag = {
        x: view.x,
        y: view.y,
        startX: event.clientX,
        startY: event.clientY,
    };
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
};

const onPointerMove = (event: PointerEvent) => {
    if (drag) {
        view.x = drag.x + event.clientX - drag.startX;
        view.y = drag.y + event.clientY - drag.startY;
    }
};

// Whether the press just let go of dragged the picture about
let dragged = false;

const onPointerUp = (event: PointerEvent) => {
    dragged =
        !!drag &&
        Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) >
            4;
    drag = null;
};

// A click (not a drag) outside the image or diagram closes the viewer -- on
// the click itself, not as the finger lifts: closed any sooner, a phone's
// click comes after and lands on whatever was behind it. The content ignores
// pointer events so a drag can start anywhere, so hit-test against its box
// instead of the event target.
const onStageClick = (event: MouseEvent) => {
    if (dragged || event.target !== stage.value) {
        return;
    }

    const rect = content.value?.getBoundingClientRect();
    const inside =
        rect &&
        event.clientX >= rect.left &&
        event.clientX <= rect.right &&
        event.clientY >= rect.top &&
        event.clientY <= rect.bottom;

    if (!inside) {
        close();
    }
};

// Fitted → actual pixels (or 2x when the item already shows at full size) → fitted
const onDoubleClick = (event: MouseEvent) => {
    if (playing.value) {
        return;
    }

    if (view.scale === 1) {
        zoomTo(Math.max(2, 1 / fit.value), event.clientX, event.clientY);
    } else {
        reset();
    }
};

useEventListener(
    window,
    'keydown',
    (event: KeyboardEvent) => {
        // An open menu has the keys (Escape shuts the menu, not the viewer),
        // and the photo editor while a picture is edited
        if (!isOpen.value || saveMenuOpen.value || editing.value) {
            return;
        }

        // A lone video keeps the arrow keys, which seek it
        const stepping = !playing.value || items.value.length > 1;
        const actions: Record<string, () => void> = {
            Escape: close,
            ...(stepping
                ? { ArrowLeft: () => step(-1), ArrowRight: () => step(1) }
                : {}),
            ...(playing.value
                ? {}
                : {
                      '+': () => zoomTo(view.scale * 1.25),
                      '=': () => zoomTo(view.scale * 1.25),
                      '-': () => zoomTo(view.scale / 1.25),
                      '0': reset,
                      '1': () => zoomTo(1 / fit.value),
                  }),
        };

        const action = actions[event.key];

        if (action) {
            event.preventDefault();
            event.stopPropagation();
            action();
        }
    },
    { capture: true },
);
</script>

<template>
    <Teleport to="body">
        <!-- Put away while its picture is edited: the editor is a dialog below it -->
        <div
            v-if="isOpen && current"
            v-show="!editing"
            class="fixed inset-0 z-[100] flex touch-none flex-col overscroll-contain bg-black/90 text-white backdrop-blur-sm"
            role="dialog"
            aria-modal="true"
            :aria-label="title || 'Preview'"
        >
            <!-- Toolbar -->
            <div class="flex items-center gap-2 px-4 py-3 text-sm">
                <p class="min-w-0 flex-1 truncate text-white/80">
                    {{ title }}
                    <span v-if="items.length > 1" class="ml-2 text-white/50">
                        {{ index + 1 }} / {{ items.length }}
                    </span>
                </p>

                <!-- On a phone a video's sides are double-tapped to skip: its
                     previous and next wait up here instead -->
                <template v-if="playing && items.length > 1">
                    <button
                        type="button"
                        class="viewer-btn sm:hidden!"
                        aria-label="Previous"
                        data-test="viewer-previous-top"
                        @click="step(-1)"
                    >
                        <ChevronLeft class="size-4" />
                    </button>
                    <button
                        type="button"
                        class="viewer-btn sm:hidden!"
                        aria-label="Next"
                        data-test="viewer-next-top"
                        @click="step(1)"
                    >
                        <ChevronRight class="size-4" />
                    </button>
                </template>

                <template v-if="!playing">
                    <Tip text="Zoom out (−)">
                        <button
                            type="button"
                            class="viewer-btn"
                            aria-label="Zoom out (−)"
                            @click="zoomTo(view.scale / 1.25)"
                        >
                            <Minus class="size-4" />
                        </button>
                    </Tip>
                    <Tip text="Actual size (1)">
                        <button
                            type="button"
                            class="viewer-btn w-16 tabular-nums"
                            @click="zoomTo(1 / fit)"
                        >
                            {{ Math.round(actual * 100) }}%
                        </button>
                    </Tip>
                    <Tip text="Zoom in (+)">
                        <button
                            type="button"
                            class="viewer-btn"
                            aria-label="Zoom in (+)"
                            @click="zoomTo(view.scale * 1.25)"
                        >
                            <Plus class="size-4" />
                        </button>
                    </Tip>
                    <Tip text="Fit to screen (0)">
                        <button
                            type="button"
                            class="viewer-btn"
                            aria-label="Fit to screen (0)"
                            @click="reset"
                        >
                            <Maximize class="size-4" />
                        </button>
                    </Tip>
                </template>
                <Tip v-if="save" text="Save as a picture">
                    <span class="inline-flex">
                        <DropdownMenu v-model:open="saveMenuOpen">
                            <DropdownMenuTrigger as-child>
                                <button
                                    type="button"
                                    class="viewer-btn gap-1.5"
                                    :disabled="saving"
                                    data-test="viewer-save"
                                >
                                    <Download class="size-4" />
                                    Save
                                </button>
                            </DropdownMenuTrigger>
                            <!-- Above the viewer, which sits over everything else -->
                            <DropdownMenuContent
                                align="end"
                                class="z-[110] w-60"
                            >
                                <DropdownMenuLabel>File type</DropdownMenuLabel>
                                <DropdownMenuRadioGroup
                                    :model-value="imageType"
                                    @update:model-value="
                                        chooseImageType($event as ImageType)
                                    "
                                >
                                    <!-- Picking a type keeps the menu open for the save -->
                                    <DropdownMenuRadioItem
                                        v-for="type in imageTypes"
                                        :key="type.id"
                                        :value="type.id"
                                        :data-test="`viewer-save-type-${type.id}`"
                                        @select.prevent
                                    >
                                        <span class="flex flex-col">
                                            <span>{{ type.label }}</span>
                                            <span
                                                class="text-muted-foreground text-xs"
                                            >
                                                {{ type.hint }}
                                            </span>
                                        </span>
                                    </DropdownMenuRadioItem>
                                </DropdownMenuRadioGroup>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem
                                    data-test="viewer-save-download"
                                    @select="saveAs('download')"
                                >
                                    <Download />
                                    Download {{ imageType.toUpperCase() }}
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                    v-if="save.drive"
                                    data-test="viewer-save-drive"
                                    @select="saveAs('drive')"
                                >
                                    <HardDrive />
                                    Save {{ imageType.toUpperCase() }} to Drive
                                </DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </span>
                </Tip>
                <Tip v-if="editable" text="Edit photo">
                    <button
                        type="button"
                        class="viewer-btn"
                        aria-label="Edit photo"
                        data-test="viewer-edit-photo"
                        @click="editing = true"
                    >
                        <SlidersHorizontal class="size-4" />
                    </button>
                </Tip>
                <Tip v-if="current.type !== 'svg'" text="Open original">
                    <a
                        :href="current.src"
                        target="_blank"
                        rel="noopener"
                        class="viewer-btn"
                        aria-label="Open original"
                    >
                        <ExternalLink class="size-4" />
                    </a>
                </Tip>
                <Tip text="Close (Esc)">
                    <button
                        type="button"
                        class="viewer-btn"
                        aria-label="Close (Esc)"
                        @click="close"
                    >
                        <X class="size-4" />
                    </button>
                </Tip>
            </div>

            <!-- Stage: wheel to zoom, drag to pan, double-click to toggle 2× -->
            <div
                ref="stage"
                class="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden select-none"
                :class="
                    playing
                        ? ''
                        : 'cursor-grab touch-none active:cursor-grabbing'
                "
                @wheel.prevent="onWheel"
                @pointerdown="onPointerDown"
                @pointermove="onPointerMove"
                @pointerup="onPointerUp"
                @click="onStageClick"
                @dblclick="onDoubleClick"
            >
                <!-- Pan only moves (translate never resamples); zoom sets the real size -->
                <div
                    ref="content"
                    class="shrink-0"
                    :class="{ 'pointer-events-none': !playing }"
                    :style="{
                        transform: `translate(${view.x}px, ${view.y}px)`,
                    }"
                >
                    <VideoPlayer
                        v-if="current.type === 'video'"
                        :key="current.src"
                        :src="current.src"
                        :title="current.title"
                        :start-at="current.start"
                        :making="current.making"
                        autoplay
                        class="block max-h-[calc(100vh-7rem)] w-fit max-w-[92vw] shadow-2xl"
                        data-test="viewer-video"
                    />
                    <div
                        v-else-if="current.type === 'model'"
                        class="h-[calc(100dvh-7rem)] w-[92vw] max-w-5xl overflow-hidden rounded-lg shadow-2xl"
                        data-test="viewer-model"
                    >
                        <ModelViewer
                            :key="current.src"
                            :src="current.src"
                            :name="current.title"
                            show-size
                        />
                    </div>
                    <img
                        v-else-if="current.type === 'image'"
                        :key="current.src"
                        :src="current.src"
                        :alt="current.alt ?? ''"
                        :style="box"
                        :class="
                            box
                                ? 'max-w-none'
                                : 'max-h-[calc(100vh-7rem)] max-w-[92vw] opacity-0'
                        "
                        class="block bg-[#fafafa] shadow-2xl"
                        decoding="async"
                        draggable="false"
                        @load="onImageLoad"
                    />
                    <div
                        v-else
                        class="bg-background text-foreground rounded-lg p-6 shadow-2xl"
                    >
                        <!-- eslint-disable-next-line vue/no-v-html -- Mermaid output, sanitised by its strict securityLevel -->
                        <div
                            class="viewer-svg"
                            :style="box"
                            v-html="current.svg"
                        ></div>
                    </div>
                </div>

                <template v-if="items.length > 1">
                    <Tip text="Previous (←)">
                        <button
                            type="button"
                            class="viewer-btn absolute left-4 size-10!"
                            :class="{ 'max-sm:hidden!': playing }"
                            aria-label="Previous (←)"
                            @pointerdown.stop
                            @click="step(-1)"
                        >
                            <ChevronLeft class="size-5" />
                        </button>
                    </Tip>
                    <Tip text="Next (→)">
                        <button
                            type="button"
                            class="viewer-btn absolute right-4 size-10!"
                            :class="{ 'max-sm:hidden!': playing }"
                            aria-label="Next (→)"
                            @pointerdown.stop
                            @click="step(1)"
                        >
                            <ChevronRight class="size-5" />
                        </button>
                    </Tip>
                </template>
            </div>

            <p v-if="!playing" class="pb-3 text-center text-xs text-white/40">
                Scroll to zoom · drag to move · double-click for actual size
            </p>
            <p
                v-else-if="current.type === 'model'"
                class="pb-3 text-center text-xs text-white/40"
            >
                Drag to turn · scroll or pinch to zoom · right-drag to move ·
                double-click to start over
            </p>
        </div>
        <PhotoEditor
            v-if="editing && current?.type === 'image'"
            v-model:open="editing"
            :src="current.src"
            @saved="edited"
        />
    </Teleport>
</template>

<style scoped>
@reference '../../../css/app.css';

.viewer-btn {
    @apply inline-flex h-8 min-w-8 items-center justify-center rounded-md bg-white/10 px-2 text-white/90 transition-colors hover:bg-white/20;
}

.viewer-svg {
    /* Until the diagram is measured */
    width: min(90vw, 1400px);
}

.viewer-svg :deep(svg) {
    display: block;
    width: 100% !important;
    max-width: none !important;
    height: 100% !important;
}
</style>
