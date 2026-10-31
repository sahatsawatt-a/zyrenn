<script setup lang="ts">
import { Link } from '@inertiajs/vue3';
import { ChevronLeft, ChevronRight } from '@lucide/vue';
import { computed } from 'vue';
import Tip from '@/components/common/Tip.vue';
import { owned } from '@/lib/projects';
import * as routes from '@/routes/notes';
import * as projectRoutes from '@/routes/projects/notes';

// Where a note sits among its folder's notes, when they are kept in order
// to be read one after another (NoteOrder, #117)
export type Sequence = {
    position: number;
    total: number;
    folder: { ref_id: string; name: string } | null;
    previous: { ref_id: string; title: string } | null;
    next: { ref_id: string; title: string } | null;
};

/**
 * Previous and next, and "3 of 12" opening the folder's list: small by the
 * title, and as two wide buttons at the foot, easy to reach on a phone.
 */
const props = defineProps<{ sequence: Sequence; at: 'top' | 'bottom' }>();

const index = owned(routes.index, projectRoutes.index);
const folderHref = computed(() =>
    index.url(
        props.sequence.folder
            ? { query: { folder: props.sequence.folder.ref_id } }
            : {},
    ),
);
const where = computed(
    () =>
        `${props.sequence.position} of ${props.sequence.total}` +
        (props.sequence.folder ? ` in ${props.sequence.folder.name}` : ''),
);
</script>

<template>
    <nav
        v-if="at === 'top'"
        class="text-muted-foreground mb-1 flex items-center gap-1 text-sm print:hidden"
        aria-label="In order"
        data-test="note-sequence-top"
    >
        <Tip
            v-if="sequence.previous"
            :text="`Previous: ${sequence.previous.title}`"
        >
            <Link
                :href="routes.show.url(sequence.previous.ref_id)"
                class="hover:text-foreground hover:bg-muted rounded-md p-1"
                :aria-label="`Previous: ${sequence.previous.title}`"
            >
                <ChevronLeft class="size-4" />
            </Link>
        </Tip>
        <span v-else class="p-1 opacity-30" aria-hidden="true">
            <ChevronLeft class="size-4" />
        </span>
        <Link
            :href="folderHref"
            class="hover:text-foreground tabular-nums hover:underline"
            data-test="note-sequence-where"
        >
            {{ where }}
        </Link>
        <Tip v-if="sequence.next" :text="`Next: ${sequence.next.title}`">
            <Link
                :href="routes.show.url(sequence.next.ref_id)"
                class="hover:text-foreground hover:bg-muted rounded-md p-1"
                :aria-label="`Next: ${sequence.next.title}`"
            >
                <ChevronRight class="size-4" />
            </Link>
        </Tip>
        <span v-else class="p-1 opacity-30" aria-hidden="true">
            <ChevronRight class="size-4" />
        </span>
    </nav>

    <nav
        v-else
        class="grid grid-cols-2 gap-3 max-sm:-mx-7 print:hidden"
        aria-label="Previous and next"
        data-test="note-sequence-bottom"
    >
        <Link
            v-if="sequence.previous"
            :href="routes.show.url(sequence.previous.ref_id)"
            class="hover:border-primary/40 hover:bg-muted/50 flex min-h-14 min-w-0 items-center gap-2 rounded-xl border px-3 py-2 transition-colors"
            data-test="note-sequence-previous"
        >
            <ChevronLeft class="text-muted-foreground size-5 shrink-0" />
            <span class="flex min-w-0 flex-col">
                <span class="text-muted-foreground text-xs">Previous</span>
                <span class="truncate font-medium">{{
                    sequence.previous.title
                }}</span>
            </span>
        </Link>
        <span v-else />
        <Link
            v-if="sequence.next"
            :href="routes.show.url(sequence.next.ref_id)"
            class="hover:border-primary/40 hover:bg-muted/50 flex min-h-14 min-w-0 items-center justify-end gap-2 rounded-xl border px-3 py-2 text-right transition-colors"
            data-test="note-sequence-next"
        >
            <span class="flex min-w-0 flex-col">
                <span class="text-muted-foreground text-xs">Next</span>
                <span class="truncate font-medium">{{
                    sequence.next.title
                }}</span>
            </span>
            <ChevronRight class="text-muted-foreground size-5 shrink-0" />
        </Link>
        <Link
            :href="folderHref"
            class="text-muted-foreground hover:text-foreground col-span-2 text-center text-sm tabular-nums hover:underline"
        >
            {{ where }}
        </Link>
    </nav>
</template>
