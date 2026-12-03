<template>
    <node-view-wrapper
        class="image-block"
        :class="[
            slide ? 'is-slide' : `size-${node.attrs.size}`,
            { 'is-selected': selected },
        ]"
        :data-test="slide ? 'carousel-slide' : undefined"
        data-drag-handle
    >
        <div class="image-frame">
            <!-- Played right here; the toolbar's expand opens it full size -->
            <VideoPlayer
                v-if="isVideo && !failed"
                ref="player"
                :src="node.attrs.src"
                :title="node.attrs.title ?? undefined"
                class="note-player"
                contenteditable="false"
                data-test="note-video"
                @error="failed = true"
                @loadedmetadata="failed = false"
            />
            <!-- In the dark, a drawing with a see-through ground (black lines
                 on nothing) is laid on paper, or it vanishes into the page -->
            <img
                v-else-if="!failed"
                :loading="room && !printing ? 'lazy' : 'eager'"
                decoding="async"
                :width="room?.[0]"
                :height="room?.[1]"
                :style="slideRoom"
                :src="printing ? node.attrs.src : pageSource(source)"
                :alt="node.attrs.alt ?? ''"
                :title="node.attrs.title ?? undefined"
                class="dark:bg-[#fafafa]"
                draggable="false"
                @click="slide && !editor.isEditable && expand()"
                @dblclick="expand"
                @error="failed = true"
                @load="
                    failed = false;
                    came = true;
                "
            />
            <div v-else class="image-missing" contenteditable="false">
                {{ isVideo ? 'Video' : 'Image' }} couldn’t be loaded
                <span>{{ node.attrs.src }}</span>
            </div>

            <!-- A PDF can't play a video, so it says what was there -->
            <p v-if="isVideo" class="video-print" contenteditable="false">
                ▶ Video: {{ node.attrs.title || node.attrs.src }}
            </p>

            <!-- Hover toolbar -->
            <div v-if="!failed" class="image-toolbar" contenteditable="false">
                <!-- In a carousel: its place in it, instead of a width -->
                <template v-if="slide && editor.isEditable">
                    <button
                        type="button"
                        class="image-btn"
                        title="Move earlier"
                        :disabled="slide.index === 0"
                        data-test="slide-earlier"
                        @click="move(-1)"
                    >
                        <ArrowLeft :size="14" />
                    </button>
                    <button
                        type="button"
                        class="image-btn"
                        title="Move later"
                        :disabled="slide.index === slide.count - 1"
                        data-test="slide-later"
                        @click="move(1)"
                    >
                        <ArrowRight :size="14" />
                    </button>
                    <button
                        type="button"
                        class="image-btn"
                        title="Take out of the carousel"
                        data-test="slide-remove"
                        @click="remove"
                    >
                        <Trash2 :size="14" />
                    </button>
                    <span class="image-divider"></span>
                </template>
                <button
                    v-for="option in slide ? [] : sizes"
                    :key="option.value"
                    type="button"
                    class="image-btn"
                    :class="{ active: node.attrs.size === option.value }"
                    :title="`${option.title} width`"
                    @click="updateAttributes({ size: option.value })"
                >
                    {{ option.label }}
                </button>
                <span class="image-divider"></span>
                <button
                    v-if="editor.isEditable && (!isVideo || driveVideo)"
                    type="button"
                    class="image-btn"
                    :title="isVideo ? 'Edit video' : 'Edit photo'"
                    :data-test="isVideo ? 'edit-video' : 'edit-photo'"
                    @click="editing = true"
                >
                    <SlidersHorizontal :size="14" />
                </button>
                <button
                    type="button"
                    class="image-btn"
                    title="View full size"
                    @click="expand"
                >
                    <Maximize2 :size="14" />
                </button>
            </div>
        </div>

        <!-- A slide's caption: the picture's words, the video's name -->
        <input
            v-if="slide && editor.isEditable"
            class="slide-caption"
            type="text"
            maxlength="300"
            placeholder="Caption"
            aria-label="Caption"
            :value="caption"
            data-test="slide-caption"
            @change="setCaption"
            @keydown.enter.prevent="blurCaption"
        />
        <p
            v-else-if="slide && caption"
            class="slide-caption"
            contenteditable="false"
        >
            {{ caption }}
        </p>

        <MediaEditor
            v-if="editing && isVideo"
            v-model:open="editing"
            :src="node.attrs.src"
            @saved="updateAttributes({ src: $event.src })"
        />
        <PhotoEditor
            v-else-if="editing"
            v-model:open="editing"
            :src="node.attrs.src"
            @saved="updateAttributes({ src: $event.src })"
        />
    </node-view-wrapper>
</template>

<script setup lang="ts">
import {
    computed,
    defineAsyncComponent,
    nextTick,
    onBeforeUnmount,
    ref,
    watch,
} from 'vue';
import { NodeViewWrapper, nodeViewProps } from '@tiptap/vue-3';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import {
    ArrowLeft,
    ArrowRight,
    Maximize2,
    SlidersHorizontal,
    Trash2,
} from '@lucide/vue';
import { moveSlide, removeSlide, slideAt } from '@/features/notes/lib/carousel';
import { pageSource, pictureSize } from '@/features/notes/lib/notePictures';
import { driveRefOf } from '@/lib/drive';
import VideoPlayer from '@/components/media/VideoPlayer.vue';
import { useMediaViewer } from '@/composables/useMediaViewer';

// The editors open only when asked for: no note pays for them up front
const PhotoEditor = defineAsyncComponent(
    () => import('@/components/photo/PhotoEditor.vue'),
);
const MediaEditor = defineAsyncComponent(
    () => import('@/components/media-editor/MediaEditor.vue'),
);
import type { ViewerItem } from '@/composables/useMediaViewer';
import type { ImageSize } from '@/features/notes/nodes/ImageNode';

const props = defineProps(nodeViewProps);

// The one view for both picture and video blocks: same widths, same viewer
const isVideo = computed(() => props.node.type.name === 'video');
// Only a video in the Drive can be edited
const driveVideo = computed(
    () => !!driveRefOf(String(props.node.attrs.src ?? '')),
);
const player = ref<InstanceType<typeof VideoPlayer> | null>(null);

const failed = ref(false);
const editing = ref(false);
// Its picture has come, and has its own shape
const came = ref(false);
watch(
    () => props.node.attrs.src,
    () => {
        failed.value = false;
        came.value = false;
    },
);

// Printed (NotePdf), a note's pictures are all there, and the originals
const printing = document.documentElement.dataset.printStyle !== undefined;
const source = computed(() => String(props.node.attrs.src ?? ''));
// The room to leave for it until it comes, when its size is known: without,
// one far down would have no height, and nothing to wait to be scrolled to
const room = computed(() => pictureSize(source.value));
// A slide is as wide as its picture, within its carousel (see the styles
// below): until it has come, as wide as it will be
const slideRoom = computed(() =>
    slide.value && room.value && !came.value
        ? {
              width: `min(100%, ${room.value[0]}px, min(70vh, 36rem) * ${room.value[0] / room.value[1]})`,
              aspectRatio: `${room.value[0]} / ${room.value[1]}`,
          }
        : undefined,
);

const sizes: { value: ImageSize; label: string; title: string }[] = [
    { value: 'small', label: 'S', title: 'Small' },
    { value: 'medium', label: 'M', title: 'Medium' },
    { value: 'full', label: 'L', title: 'Full' },
];

// Where it sits in its carousel, when it is in one: read again after every
// change, since a slide moved along keeps its view
const changes = ref(0);
const counted = () => changes.value++;
props.editor.on('update', counted);
onBeforeUnmount(() => props.editor.off('update', counted));

const slide = computed(() => {
    void changes.value;
    void props.node;
    const pos = props.getPos();

    return typeof pos === 'number'
        ? slideAt(props.editor.state.doc, pos)
        : null;
});

const caption = computed(
    () => (isVideo.value ? props.node.attrs.title : props.node.attrs.alt) ?? '',
);

const setCaption = (event: Event) => {
    const words = (event.target as HTMLInputElement).value.trim() || null;

    props.updateAttributes(isVideo.value ? { title: words } : { alt: words });
};

const blurCaption = (event: KeyboardEvent) =>
    (event.target as HTMLInputElement).blur();

const move = (by: -1 | 1) => {
    const pos = props.getPos();
    const { view } = props.editor;

    if (typeof pos !== 'number') return;

    const at = moveSlide(view.state, pos, by, view.dispatch);

    // The carousel goes along with it, so it stays in sight
    if (at !== null) {
        void nextTick(() =>
            (view.nodeDOM(at) as HTMLElement | null)?.scrollIntoView({
                block: 'nearest',
                inline: 'start',
                behavior: 'smooth',
            }),
        );
    }
};

const remove = () => {
    const pos = props.getPos();
    const { view } = props.editor;

    if (typeof pos === 'number') removeSlide(view.state, pos, view.dispatch);
};

const viewer = useMediaViewer();

// Open the viewer on this one, with the note's other pictures and videos a
// swipe away -- in a carousel, only the carousel's. A video playing here
// carries on there from the same moment.
const expand = () => {
    const items: ViewerItem[] = [];
    let start = 0;
    const self = props.getPos();
    const carousel = slide.value
        ? props.editor.state.doc.nodeAt(slide.value.carousel)
        : null;
    const first = (slide.value?.carousel ?? 0) + 1;
    const walk = (visit: (node: ProseMirrorNode, pos: number) => void) =>
        carousel
            ? carousel.forEach((node, offset) => visit(node, first + offset))
            : props.editor.state.doc.descendants(visit);

    walk((node, pos) => {
        const mine = pos === self;

        if (mine) start = items.length;

        if (node.type.name === 'image') {
            items.push({
                type: 'image',
                src: node.attrs.src,
                alt: node.attrs.alt ?? undefined,
            });
        } else if (node.type.name === 'video') {
            items.push({
                type: 'video',
                src: node.attrs.src,
                title: node.attrs.title ?? undefined,
                start: mine ? player.value?.currentTime() : undefined,
            });
        }
    });

    player.value?.pause();
    viewer.open(items, start);
};
</script>

<style scoped>
.image-block {
    margin: 1rem 0;
    display: flex;
    justify-content: center;
}

.image-frame {
    position: relative;
    max-width: 100%;
    border-radius: 0.5rem;
    line-height: 0;
}
.size-small .image-frame {
    width: 33%;
}
.size-medium .image-frame {
    width: 66%;
}
.size-full .image-frame {
    width: 100%;
}

.image-frame img,
.image-frame .note-player {
    display: block;
    width: 100%;
    height: auto;
    border-radius: 0.5rem;
}
.image-frame img {
    cursor: zoom-in;
}

.video-print {
    display: none;
}
@media print {
    .image-frame .note-player {
        display: none;
    }
    .video-print {
        display: block;
        padding: 0.75rem 1rem;
        border: 1px solid var(--border);
        border-radius: 0.5rem;
        font-size: 13px;
        line-height: 1.4;
    }
}

.is-selected .image-frame {
    outline: 2px solid var(--primary);
    outline-offset: 2px;
}

/* A slide: as wide as its carousel, the picture whole within it */
.is-slide {
    flex: 0 0 100%;
    flex-direction: column;
    align-items: center;
    margin: 0;
    scroll-snap-align: start;
    scroll-snap-stop: always;
}
.is-slide .image-frame {
    display: flex;
    justify-content: center;
    width: 100%;
}
.is-slide .image-frame img,
.is-slide .image-frame .note-player {
    width: auto;
    max-width: 100%;
    max-height: min(70vh, 36rem);
    object-fit: contain;
    border-radius: 0;
}
.is-slide .image-frame img {
    cursor: pointer;
}
.is-slide.is-selected .image-frame {
    outline-offset: -2px;
}

.slide-caption {
    display: block;
    width: 100%;
    margin: 0;
    padding: 0.375rem 0.75rem 0.5rem;
    font-size: 13px;
    line-height: 1.4;
    text-align: center;
    color: var(--muted-foreground);
    background: transparent;
    border: none;
    outline: none;
}
input.slide-caption:focus {
    color: var(--foreground);
}

.image-btn:disabled {
    opacity: 0.35;
    pointer-events: none;
}

@media print {
    .is-slide .image-frame img,
    .is-slide .image-frame .note-player {
        max-height: none;
    }
    input.slide-caption:placeholder-shown {
        display: none;
    }
}

.image-missing {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 1.5rem;
    border: 1px dashed var(--border);
    border-radius: 0.5rem;
    font-size: 13px;
    line-height: 1.4;
    color: var(--muted-foreground);
    text-align: center;
}
.image-missing span {
    font-size: 11px;
    word-break: break-all;
    opacity: 0.7;
}

.image-toolbar {
    position: absolute;
    top: 8px;
    right: 8px;
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 3px;
    border-radius: 8px;
    background: color-mix(in oklab, var(--popover) 92%, transparent);
    border: 1px solid var(--border);
    box-shadow: 0 2px 8px rgb(0 0 0 / 0.12);
    line-height: 1;
    opacity: 0;
    transition: opacity 120ms ease;
    user-select: none;
}
.image-frame:hover .image-toolbar,
.is-selected .image-toolbar {
    opacity: 1;
}

.image-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 26px;
    height: 24px;
    padding: 0 6px;
    border-radius: 5px;
    font-size: 12px;
    font-weight: 600;
    color: var(--muted-foreground);
    cursor: pointer;
}
.image-btn:hover {
    background: var(--accent);
    color: var(--foreground);
}
.image-btn.active {
    background: var(--accent);
    color: var(--foreground);
}

.image-divider {
    width: 1px;
    height: 16px;
    margin: 0 2px;
    background: var(--border);
}
</style>
