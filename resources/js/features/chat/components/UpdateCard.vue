<script setup lang="ts">
import type { JSONContent } from '@tiptap/vue-3';
import { useResizeObserver } from '@vueuse/core';
import { computed, ref } from 'vue';
import Tip from '@/components/common/Tip.vue';
import TiptapEditor from '@/features/notes/components/TiptapEditorLater';
import { getInitials } from '@/composables/useInitials';
import { formatRelativeTime } from '@/lib/utils';

// An update on a ticket, said in its discussion (comment-on-ticket): a card
// that reads as a note does -- the same whoever wrote it -- rather than a
// chat bubble. A long one is shown in part, all of it a click away.

const props = withDefaults(
    defineProps<{
        who: string;
        at: string | null;
        doc: JSONContent | null;
        // Where there is no document, the words as they are
        text?: string;
        // Slimmer, beside a ticket's Discuss
        compact?: boolean;
    }>(),
    { text: '', compact: false },
);

const body = ref<HTMLElement | null>(null);
const whole = ref(false);
const long = ref(false);

// Whether it is taller than it is shown: only then can it be opened up
useResizeObserver(body, () => {
    const here = body.value;

    if (here) {
        long.value = here.scrollHeight > here.clientHeight + 2 || whole.value;
    }
});

const when = computed(() =>
    props.at ? new Date(props.at).toLocaleString() : '',
);
</script>

<template>
    <article
        class="update-card bg-card text-card-foreground rounded-xl border"
        :class="compact ? 'is-compact px-3 py-2.5' : 'px-4 py-3.5'"
        data-update-card
    >
        <header class="text-muted-foreground flex items-center gap-2 text-xs">
            <span
                class="bg-muted text-foreground grid shrink-0 place-items-center rounded-full font-semibold"
                :class="compact ? 'size-5 text-[9px]' : 'size-6 text-[10px]'"
                aria-hidden="true"
                >{{ getInitials(who) }}</span
            >
            <span class="text-foreground truncate font-medium">{{ who }}</span>
            <span>update</span>
            <template v-if="at">
                <span aria-hidden="true">·</span>
                <Tip :text="when">
                    <time :datetime="at" class="tabular-nums">{{
                        formatRelativeTime(at)
                    }}</time>
                </Tip>
            </template>
        </header>

        <div
            ref="body"
            class="update-body"
            :class="{ 'is-clamped': !whole, 'is-faded': long && !whole }"
        >
            <TiptapEditor
                v-if="doc"
                :content="doc"
                :editable="false"
                wide
                class="fits-words min-h-0! pt-0!"
            />
            <p v-else class="whitespace-pre-wrap">{{ text }}</p>
        </div>

        <button
            v-if="long"
            type="button"
            class="text-primary mt-1 text-xs font-medium hover:underline"
            data-update-more
            @click="whole = !whole"
        >
            {{ whole ? 'Show less' : 'Show all' }}
        </button>
    </article>
</template>

<style scoped>
.update-body {
    position: relative;
    margin-top: 0.5rem;
    overflow-wrap: anywhere;
}
/* About twelve lines, then a fade */
.update-body.is-clamped {
    max-height: 19.5rem;
    overflow: hidden;
}
.is-compact .update-body.is-clamped {
    max-height: 6rem;
}
.update-body.is-faded::after {
    content: '';
    position: absolute;
    inset: auto 0 0 0;
    height: 3rem;
    background: linear-gradient(transparent, var(--card));
    pointer-events: none;
}

/* The note's reading surface, in the card's colours */
.update-body :deep(.editor-surface),
.update-body :deep(.editor-container),
.update-body :deep(.tiptap) {
    background-color: transparent !important;
    color: inherit !important;
}
.update-body :deep(.tiptap > :first-child) {
    margin-top: 0;
}
.update-body :deep(.tiptap > :last-child) {
    margin-bottom: 0;
}
.is-compact .update-body :deep(.tiptap p),
.is-compact .update-body :deep(.tiptap li) {
    font-size: 13px;
}
/* Code goes sideways inside the card, never out of it */
.update-body :deep(pre) {
    max-width: 100%;
    overflow-x: auto;
}
</style>
