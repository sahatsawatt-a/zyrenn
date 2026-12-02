<script setup lang="ts">
import { ChevronLeft, ChevronRight, Plus } from '@lucide/vue';
import { NodeViewContent, NodeViewWrapper } from '@tiptap/vue-3';
import type { NodeViewProps } from '@tiptap/vue-3';
import { useEventListener, useResizeObserver } from '@vueuse/core';
import { computed, ref, useTemplateRef, watch } from 'vue';
import { MEDIA_PICK_EVENT } from '@/features/notes/config/commandsConfig';
import type { MediaPick } from '@/features/notes/config/commandsConfig';

// Pictures and videos one at a time. The slides are the note's own picture
// and video blocks (MediaView), laid in a row that snaps: a swipe moves it on
// a phone, the arrows and dots on a desktop. Which one is showing is each
// reader's own and is not kept.
const props = defineProps<NodeViewProps>();

const wrapper = useTemplateRef<InstanceType<typeof NodeViewWrapper>>('wrapper');
const at = ref(0);
const count = computed(() => props.node.childCount);

// More than this many dots say less than "3 / 14"
const MOST_DOTS = 10;

const track = () =>
    (wrapper.value?.$el as HTMLElement | undefined)?.querySelector<HTMLElement>(
        '.carousel-track',
    ) ?? null;

// Which slide is in view: the one nearest the track's left edge
const follow = () => {
    const row = track();

    if (row && row.clientWidth > 0) {
        at.value = Math.min(
            count.value - 1,
            Math.max(0, Math.round(row.scrollLeft / row.clientWidth)),
        );
    }
};

useEventListener(track, 'scroll', follow, { passive: true });
// A turned phone or a wider page: stay on the same slide
useResizeObserver(track, () => go(at.value, 'instant'));
// One taken out at the end: show the one now last
watch(count, follow);

const go = (index: number, behavior: ScrollBehavior = 'smooth') => {
    const row = track();
    const to = Math.min(count.value - 1, Math.max(0, index));

    row?.scrollTo({ left: to * row.clientWidth, behavior });
    at.value = to;
};

// More pictures or videos, after the last one
const add = () => {
    const pos = props.getPos();

    if (typeof pos !== 'number') {
        return;
    }

    const detail: MediaPick = {
        kind: 'media',
        pos: pos + props.node.nodeSize - 1,
    };

    props.editor.view.dom.dispatchEvent(
        new CustomEvent(MEDIA_PICK_EVENT, { detail }),
    );
};

// Left and right arrow keys step through it, once it has been clicked
const onKey = (event: KeyboardEvent) => {
    if ((event.target as HTMLElement).closest('input, textarea')) {
        return;
    }

    if (event.key === 'ArrowLeft' && at.value > 0) {
        event.preventDefault();
        go(at.value - 1);
    } else if (event.key === 'ArrowRight' && at.value < count.value - 1) {
        event.preventDefault();
        go(at.value + 1);
    }
};
</script>

<template>
    <NodeViewWrapper
        ref="wrapper"
        class="carousel-block"
        :class="{ 'is-selected': selected }"
        data-test="carousel"
        :data-count="count"
    >
        <div class="carousel-stage" @keydown="onKey">
            <NodeViewContent class="carousel-track" />

            <template v-if="count > 1">
                <button
                    type="button"
                    class="carousel-arrow is-left"
                    contenteditable="false"
                    :disabled="at === 0"
                    aria-label="Previous"
                    data-test="carousel-previous"
                    @click="go(at - 1)"
                >
                    <ChevronLeft />
                </button>
                <button
                    type="button"
                    class="carousel-arrow is-right"
                    contenteditable="false"
                    :disabled="at === count - 1"
                    aria-label="Next"
                    data-test="carousel-next"
                    @click="go(at + 1)"
                >
                    <ChevronRight />
                </button>
            </template>
        </div>

        <div
            v-if="count > 1 || editor.isEditable"
            class="carousel-foot"
            contenteditable="false"
        >
            <div v-if="count > MOST_DOTS" class="carousel-count">
                {{ at + 1 }} / {{ count }}
            </div>
            <div v-else-if="count > 1" class="carousel-dots">
                <button
                    v-for="index in count"
                    :key="index"
                    type="button"
                    class="carousel-dot"
                    :class="{ 'is-current': index - 1 === at }"
                    :aria-label="`Show ${index} of ${count}`"
                    :aria-current="index - 1 === at"
                    data-test="carousel-dot"
                    @click="go(index - 1)"
                />
            </div>

            <button
                v-if="editor.isEditable"
                type="button"
                class="carousel-add"
                data-test="carousel-add"
                @click="add"
            >
                <Plus class="size-3.5" />
                Add
            </button>
        </div>
    </NodeViewWrapper>
</template>

<style scoped>
.carousel-block {
    margin: 1rem 0;
}

.carousel-stage {
    position: relative;
}

/* A row of slides, each as wide as the row, that stops on one */
.carousel-track {
    display: flex;
    align-items: center;
    overflow-x: auto;
    overscroll-behavior-x: contain;
    scroll-snap-type: x mandatory;
    scrollbar-width: none;
    border-radius: 0.5rem;
    background: color-mix(in oklab, var(--muted) 55%, transparent);
}
.carousel-track::-webkit-scrollbar {
    display: none;
}

.is-selected .carousel-track {
    outline: 2px solid var(--primary);
    outline-offset: 2px;
}

.carousel-arrow {
    position: absolute;
    top: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 2.25rem;
    height: 2.25rem;
    border-radius: 9999px;
    transform: translateY(-50%);
    color: var(--foreground);
    background: color-mix(in oklab, var(--popover) 88%, transparent);
    border: 1px solid var(--border);
    box-shadow: 0 2px 8px rgb(0 0 0 / 0.15);
    cursor: pointer;
    transition: opacity 120ms ease;
    user-select: none;
}
.carousel-arrow svg {
    width: 1.25rem;
    height: 1.25rem;
}
.carousel-arrow.is-left {
    left: 0.5rem;
}
.carousel-arrow.is-right {
    right: 0.5rem;
}
.carousel-arrow:disabled {
    opacity: 0;
    pointer-events: none;
}
/* A finger swipes instead; the arrows only cover the picture */
@media (hover: none) {
    .carousel-arrow {
        display: none;
    }
}

.carousel-foot {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: 1.75rem;
    margin-top: 0.375rem;
    user-select: none;
}

.carousel-dots {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 0.125rem;
}
.carousel-dot {
    /* A bigger target than the dot it shows */
    width: 1.25rem;
    height: 1.25rem;
    border-radius: 9999px;
    cursor: pointer;
}
.carousel-dot::after {
    content: '';
    display: block;
    width: 0.5rem;
    height: 0.5rem;
    margin: auto;
    border-radius: 9999px;
    background: var(--muted-foreground);
    opacity: 0.35;
    transition:
        opacity 120ms ease,
        transform 120ms ease;
}
.carousel-dot.is-current::after {
    opacity: 1;
    transform: scale(1.2);
}

.carousel-count {
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    color: var(--muted-foreground);
}

.carousel-add {
    position: absolute;
    right: 0;
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    padding: 0.125rem 0.5rem;
    border-radius: var(--radius-sm);
    font-size: 12px;
    color: var(--muted-foreground);
    cursor: pointer;
}
.carousel-add:hover {
    background: var(--accent);
    color: var(--foreground);
}

/* On paper there is nothing to slide: all of them, two to a row */
@media print {
    .carousel-track {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 0.75rem;
        overflow: visible;
        background: none;
    }
    .carousel-arrow,
    .carousel-foot {
        display: none;
    }
}
</style>
