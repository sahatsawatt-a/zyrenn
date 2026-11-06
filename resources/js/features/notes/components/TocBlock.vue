<script setup lang="ts">
import { NodeViewWrapper } from '@tiptap/vue-3';
import type { NodeViewProps } from '@tiptap/vue-3';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { computed, onBeforeUnmount, ref, shallowRef } from 'vue';
import { valueOf } from '@/features/notes/lib/noteValues';
import {
    HEADING_LEVELS,
    headingAnchor,
    headingsIn,
    readLevels,
    writeLevels,
} from '@/features/notes/lib/toc';
import type { TocEntry } from '@/features/notes/lib/toc';
import { PDF_HIDDEN } from '@/features/notes/nodes/PdfHidden';

// The note's headings, each going to its heading, with a choice of which
// levels to show. Kept as a ```toc fence holding only that choice, so nothing
// here is ever written down to go stale: it is worked out from the note as it
// is now, for whoever has it open, whoever changed it.
const props = defineProps<NodeViewProps>();

// On paper a heading left out of the PDF has nowhere to go to
const printing = document.documentElement.dataset.printStyle !== undefined;

const doc = shallowRef<ProseMirrorNode>(props.editor.state.doc);
const editable = ref(props.editor.isEditable);

const follow = () => {
    doc.value = props.editor.state.doc;
    editable.value = props.editor.isEditable;
};

props.editor.on('transaction', follow);
props.editor.on('update', follow);
onBeforeUnmount(() => {
    props.editor.off('transaction', follow);
    props.editor.off('update', follow);
});

const levels = computed(() => readLevels(props.node.textContent));

/** What a chip in a heading says, as it says it there. */
const leaf = (node: ProseMirrorNode): string => {
    switch (node.type.name) {
        case 'formula':
            return (
                valueOf(String(node.attrs.expression))?.text ??
                `{{ ${node.attrs.expression} }}`
            );
        case 'pageLink':
            return String(node.attrs.text || node.attrs.title || '');
        case 'inlineMath':
            return String(node.attrs.latex ?? '');
        case 'hardBreak':
            return ' ';
        default:
            return '';
    }
};

const entries = computed(() =>
    headingsIn(doc.value, levels.value, {
        leaf,
        skip: (node) => printing && node.attrs[PDF_HIDDEN] === true,
    }),
);

const toggle = (level: number) => {
    const on = levels.value.includes(level);
    const from = props.getPos();

    // One is always left: with none there would be nothing to choose from
    if (
        !props.editor.isEditable ||
        typeof from !== 'number' ||
        (on && levels.value.length === 1)
    ) {
        return;
    }

    const { state, view } = props.editor;

    // The caret stays where it was: on a phone, moving it would open the keyboard
    view.dispatch(
        state.tr.replaceWith(
            from + 1,
            from + props.node.nodeSize - 1,
            state.schema.text(
                writeLevels(
                    on
                        ? levels.value.filter((each) => each !== level)
                        : [...levels.value, level],
                ),
            ),
        ),
    );
};

const jump = (entry: TocEntry) => {
    const heading = props.editor.view.nodeDOM(entry.pos);

    if (heading instanceof HTMLElement) {
        heading.scrollIntoView({
            block: 'start',
            behavior: window.matchMedia('(prefers-reduced-motion: reduce)')
                .matches
                ? 'auto'
                : 'smooth',
        });
    }
};
</script>

<template>
    <NodeViewWrapper
        class="toc-block"
        :class="{ 'is-empty': !entries.length }"
        data-test="toc-block"
    >
        <nav aria-label="Contents" contenteditable="false">
            <div class="toc-head">
                <span class="toc-title">Contents</span>
                <div
                    v-if="editable"
                    class="toc-levels"
                    role="group"
                    aria-label="Heading levels to show"
                >
                    <button
                        v-for="level in HEADING_LEVELS"
                        :key="level"
                        type="button"
                        class="toc-level"
                        :aria-pressed="levels.includes(level)"
                        :aria-label="`Show level ${level} headings`"
                        data-test="toc-level"
                        :data-level="level"
                        @click="toggle(level)"
                    >
                        H{{ level }}
                    </button>
                </div>
            </div>

            <ul v-if="entries.length" class="toc-list">
                <li
                    v-for="entry in entries"
                    :key="entry.pos"
                    :style="{ paddingInlineStart: `${entry.depth * 1.25}rem` }"
                    :data-level="entry.level"
                >
                    <!-- A real link, which is also what a PDF keeps of it. Pressed
                         in a note being written, it goes there and leaves the caret -->
                    <a
                        class="toc-link"
                        :href="
                            entry.id ? `#${headingAnchor(entry.id)}` : undefined
                        "
                        data-test="toc-link"
                        @mousedown.stop.prevent
                        @click.prevent="jump(entry)"
                        >{{ entry.text }}</a
                    >
                </li>
            </ul>
            <p v-else class="toc-empty" data-test="toc-empty">
                Headings at these levels will be listed here.
            </p>
        </nav>
    </NodeViewWrapper>
</template>

<style>
.toc-block {
    margin: 1rem 0;
    padding: 0.625rem 0.875rem 0.75rem;
    border: 1px solid var(--border);
    border-radius: 0.5rem;
}

.toc-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.25rem 0.75rem;
    min-height: 1.75rem;
}

.toc-title {
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--muted-foreground);
}

.toc-levels {
    display: flex;
    gap: 0.125rem;
}

/* Out of the way until the block is being looked at; a phone has no hover */
@media (hover: hover) {
    .toc-levels {
        opacity: 0;
        transition: opacity 0.1s;
    }

    .toc-block:hover .toc-levels,
    .toc-levels:focus-within {
        opacity: 1;
    }
}

.toc-level {
    min-width: 1.75rem;
    height: 1.75rem;
    border-radius: 0.25rem;
    font-size: 0.6875rem;
    font-weight: 600;
    color: var(--muted-foreground);
    cursor: pointer;
}

.toc-level:hover {
    background: var(--muted);
}

.toc-level[aria-pressed='true'] {
    background: color-mix(in oklab, var(--primary) 15%, transparent);
    color: var(--primary);
}

/* Not a note's list: the editor's own list rules are !important */
.tiptap .toc-block .toc-list {
    margin: 0.25rem 0 0 !important;
    padding-left: 0 !important;
    list-style-type: none !important;
}

.tiptap .toc-block .toc-list li {
    display: block !important;
    margin: 0 !important;
    line-height: 1.4;
}

.tiptap .toc-block a.toc-link {
    display: inline-block;
    padding: 0.1875rem 0;
    font-size: 0.9375rem;
    color: var(--foreground);
    text-decoration: none;
    overflow-wrap: anywhere;
    cursor: pointer;
}

/* On a touch screen a link pressed would stay looking hovered */
@media (hover: hover) {
    .tiptap .toc-block a.toc-link:hover {
        color: var(--primary);
        text-decoration: underline;
    }
}

.toc-empty {
    margin: 0.25rem 0 0;
    font-size: 0.875rem;
    color: var(--muted-foreground);
}

@media print {
    .toc-levels {
        display: none;
    }

    /* Nothing to list is nothing to print */
    .toc-block.is-empty {
        display: none;
    }
}
</style>
