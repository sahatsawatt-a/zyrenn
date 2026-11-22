<script setup lang="ts">
import { ChevronLeft, ChevronRight } from '@lucide/vue';
import { caretAfterBlock } from '@/features/notes/lib/links';
import { NodeViewWrapper } from '@tiptap/vue-3';
import type { NodeViewProps } from '@tiptap/vue-3';
import {
    computed,
    defineAsyncComponent,
    nextTick,
    onBeforeUnmount,
    onMounted,
    ref,
    shallowRef,
    watch,
} from 'vue';
import type { Item } from '@/features/boards/model/items';
import type { BoardContent, BoardSummary } from '@/features/boards/lib/api';
import { boardContent, listBoards } from '@/features/boards/lib/api';
import TicketPick from '@/features/tickets/components/TicketPick.vue';
import { holdPrint } from '@/lib/printReady';
import { show } from '@/routes/boards';

// A board shown in a note: pick the board, pick a frame, and there it is.
//
// It is kept as a ```board fence holding the two references, so it travels
// through Markdown like any other block and an agent can read what a note
// points at. Nothing of the board itself is copied in: the note shows whatever
// the board says today.
const props = defineProps<NodeViewProps>();

// Konva is heavy and most notes hold no board at all
const loadBoardView = () => import('@/features/boards/drawing/BoardView.vue');
const BoardView = defineAsyncComponent(loadBoardView);
// A floor plan's house in 3D, fetched only when one is shown
const HousePane = defineAsyncComponent(
    () => import('@/features/houses/HousePane.vue'),
);
// A frame's name, as the board says it: items.ts brings every circuit symbol
// and part with it, so it comes with the board, not with the note
const nameOf = shallowRef<((item: Item) => string) | null>(null);

// The PDF printer waits for the board to be drawn (see printReady)
const releasePrint = holdPrint();
onBeforeUnmount(releasePrint);

const WHOLE_BOARD = 'all';
// Its frames one at a time, stepped through in the note: a lesson's deck
const ONE_AT_A_TIME = 'slides';

const source = computed(() => props.node.textContent);

// Each reference is on its own line, and may be empty: the space after the
// colon must not be allowed to run past the newline and swallow the next line
const reference = computed(() => ({
    ref: /^[ \t]*ref:[ \t]*(\S+)[ \t]*$/m.exec(source.value)?.[1] ?? '',
    frame:
        /^[ \t]*frame:[ \t]*(\S+)[ \t]*$/m.exec(source.value)?.[1] ??
        WHOLE_BOARD,
}));

const boards = ref<BoardSummary[]>([]);
const board = ref<BoardContent | null>(null);
const loading = ref(false);
const problem = ref('');

const frames = computed(() =>
    (board.value?.items ?? []).filter((item: Item) => item.kind === 'frame'),
);

/** Writes the two references back into the fence, which is what is saved. */
const write = (next: { ref?: string; frame?: string }) => {
    const chosen = { ...reference.value, ...next };
    const text = `ref: ${chosen.ref}\nframe: ${chosen.frame}`;
    const from = props.getPos();

    if (typeof from !== 'number') {
        return;
    }

    props.editor
        .chain()
        .focus()
        .insertContentAt(
            { from: from + 1, to: from + props.node.nodeSize - 1 },
            text,
        )
        .run();
    // The caret out of its hidden text, on the line after it
    caretAfterBlock(props.editor, from);
};

const load = async (refId: string) => {
    if (!refId) {
        board.value = null;

        return;
    }

    loading.value = true;
    problem.value = '';

    try {
        const [content, items] = await Promise.all([
            boardContent(refId),
            import('@/features/boards/model/items'),
        ]);
        nameOf.value = items.nameOf;
        board.value = content;
    } catch (error) {
        board.value = null;
        problem.value = (error as Error).message;
    } finally {
        loading.value = false;
    }
};

onMounted(async () => {
    try {
        boards.value = await listBoards();
    } catch {
        // The picker simply stays empty; the board itself may still load
    }

    await load(reference.value.ref);

    if (board.value) {
        await loadBoardView().catch(() => undefined);
        await nextTick();
    }

    releasePrint();
});

watch(
    () => reference.value.ref,
    (refId) => void load(refId),
);

const onBoardChosen = (ref: string) => write({ ref, frame: WHOLE_BOARD });

const onFrameChosen = (frame: string) => write({ frame });

const boardOptions = computed(() =>
    boards.value.map((option) => ({
        value: option.ref_id,
        label:
            option.kind === 'circuit'
                ? `${option.title || 'Untitled circuit'} (circuit)`
                : option.kind === 'presentation'
                  ? `${option.title || 'Untitled'} (slides)`
                  : option.kind === 'floor_plan'
                    ? `${option.title || 'Untitled house'} (house)`
                    : option.title || 'Untitled board',
    })),
);

const frameOptions = computed(() =>
    board.value?.plan
        ? [
              { value: WHOLE_BOARD, label: 'The plan' },
              ...(storeys.value.length > 1
                  ? storeys.value.map((one) => ({
                        value: `storey:${one.id}`,
                        label: `Plan, ${one.name}`,
                    }))
                  : []),
              { value: HOUSE, label: 'The house in 3D' },
          ]
        : boardFrames.value,
);

const boardFrames = computed(() => [
    { value: WHOLE_BOARD, label: 'Whole board' },
    ...(frames.value.length > 1
        ? [{ value: ONE_AT_A_TIME, label: 'Slides, one at a time' }]
        : []),
    ...frames.value.map((frame, index) => ({
        value: frame.id,
        label: `${index + 1} · ${nameOf.value?.(frame) ?? ''}`,
    })),
]);

// Stepping through its slides: which one is shown, for this reader alone
const stepping = computed(() => reference.value.frame === ONE_AT_A_TIME);
const at = ref(0);
watch(
    frames,
    (now) => (at.value = Math.min(at.value, Math.max(0, now.length - 1))),
);
const step = (by: number) => {
    at.value = Math.min(frames.value.length - 1, Math.max(0, at.value + by));
};
const onStepKey = (event: KeyboardEvent) => {
    if (event.key === 'ArrowRight' || event.key === 'PageDown') {
        event.preventDefault();
        step(1);
    } else if (event.key === 'ArrowLeft' || event.key === 'PageUp') {
        event.preventDefault();
        step(-1);
    }
};

// A floor plan (#140) is shown a storey at a time, or as its house in 3D:
// "frame: storey:<id>" or "frame: 3d" in the fence
const HOUSE = '3d';
const storeys = computed(() =>
    board.value?.plan?.storeys?.length
        ? [...board.value.plan.storeys].sort(
              (a, b) => a.elevation - b.elevation,
          )
        : [],
);
const storeyShown = computed(() =>
    reference.value.frame.startsWith('storey:')
        ? reference.value.frame.slice(7)
        : (storeys.value[0]?.id ?? null),
);
const house = computed(
    () => !!board.value?.plan && reference.value.frame === HOUSE,
);

const shownFrame = computed(() =>
    board.value?.plan
        ? null
        : stepping.value
          ? (frames.value[at.value]?.id ?? null)
          : reference.value.frame === WHOLE_BOARD
            ? null
            : reference.value.frame,
);

// A frame shown takes the note's whole width, at its own shape -- with the
// room BoardView keeps round it and for its title -- rather than a strip of
// fixed height it is shrunk into. A whole board keeps that strip.
const stageShape = computed(() => {
    // A house in 3D: room to look round it
    if (house.value) {
        return { height: '26rem' };
    }

    const frame = frames.value.find(
        (item: Item) => item.id === shownFrame.value,
    );

    return frame && frame.width > 0 && frame.height > 0
        ? {
              height: 'auto',
              aspectRatio: `${frame.width + 32} / ${frame.height + 34 + 32}`,
          }
        : {};
});

const link = computed(() =>
    reference.value.ref ? show.url(reference.value.ref) : '',
);
</script>

<template>
    <NodeViewWrapper class="board-block" data-test="board-block">
        <!-- Toolbar: which board, and which frame of it -->
        <div class="board-toolbar" contenteditable="false">
            <TicketPick
                class="max-w-64 min-w-0 flex-1"
                compact
                label="Board"
                placeholder="Choose a board…"
                data-test="board-choose"
                :model-value="reference.ref"
                :options="boardOptions"
                @update:model-value="onBoardChosen"
            />

            <TicketPick
                class="max-w-64 min-w-0 flex-1"
                compact
                :label="board?.plan ? 'View' : 'Frame'"
                data-test="frame-choose"
                :model-value="reference.frame"
                :options="frameOptions"
                :disabled="!frames.length && !board?.plan"
                @update:model-value="onFrameChosen"
            />

            <a
                v-if="link"
                class="board-open"
                :href="link"
                target="_blank"
                rel="noopener"
                >Open</a
            >
        </div>

        <!-- The board itself, drawn the way its own page draws it -->
        <div class="board-stage" contenteditable="false" :style="stageShape">
            <p v-if="problem" class="board-message">{{ problem }}</p>
            <p v-else-if="loading" class="board-message">Loading…</p>
            <p v-else-if="!reference.ref" class="board-message">
                Choose a board to show it here.
            </p>
            <HousePane
                v-else-if="board && house"
                :items="board.items"
                :settings="board.plan ?? null"
                :storey="storeyShown ?? 'ground'"
                :title="board.title"
            />
            <BoardView
                v-else-if="board"
                :items="board.items"
                :frame="shownFrame"
                :plan="board.plan ?? null"
                :storey="storeyShown"
            />
        </div>

        <!-- Slides one at a time: back, where it is, on -->
        <div
            v-if="stepping && board && frames.length"
            class="board-steps"
            contenteditable="false"
            tabindex="0"
            role="group"
            aria-label="Slides"
            data-test="board-steps"
            @keydown="onStepKey"
        >
            <button
                type="button"
                class="board-step"
                aria-label="The slide before"
                :disabled="at === 0"
                data-test="board-step-back"
                @click="step(-1)"
            >
                <ChevronLeft class="size-4" />
            </button>
            <span class="board-step-at" data-test="board-step-at"
                >{{ at + 1 }} / {{ frames.length }}</span
            >
            <button
                type="button"
                class="board-step"
                aria-label="The next slide"
                :disabled="at === frames.length - 1"
                data-test="board-step-on"
                @click="step(1)"
            >
                <ChevronRight class="size-4" />
            </button>
        </div>

        <!-- The fence's own text: the two references, kept out of sight -->
        <pre class="board-source"><code /></pre>
    </NodeViewWrapper>
</template>

<style scoped>
.board-block {
    margin: 1rem 0;
    overflow: hidden;
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    background-color: var(--card);
}

.board-toolbar {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.375rem 0.5rem;
    border-bottom: 1px solid var(--border);
    background-color: var(--muted);
}

.board-open {
    margin-left: auto;
    padding: 0 0.5rem;
    font-size: 0.75rem;
    color: var(--muted-foreground);
    text-decoration: none;
}
.board-open:hover {
    color: var(--foreground);
}

.board-stage {
    height: 22rem;
    min-height: 12rem;
    max-height: 80vh;
}

.board-message {
    display: flex;
    height: 100%;
    align-items: center;
    justify-content: center;
    font-size: 0.8125rem;
    color: var(--muted-foreground);
}

.board-steps {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.75rem;
    padding: 0.25rem 0.5rem;
    border-top: 1px solid var(--border);
    background-color: var(--muted);
}
.board-step {
    display: inline-flex;
    padding: 0.25rem;
    border-radius: var(--radius-sm);
    color: var(--foreground);
}
.board-step:hover:not(:disabled) {
    background-color: var(--accent);
}
.board-step:disabled {
    opacity: 0.35;
}
.board-step-at {
    min-width: 4rem;
    text-align: center;
    font-size: 0.8125rem;
    font-variant-numeric: tabular-nums;
    color: var(--muted-foreground);
}

/* The fence still holds the references; nobody needs to read them here */
.board-source {
    display: none;
}
</style>
