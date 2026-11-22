<script setup lang="ts">
import { caretAfterBlock } from '@/features/notes/lib/links';
import { NodeViewWrapper } from '@tiptap/vue-3';
import type { NodeViewProps } from '@tiptap/vue-3';
import {
    ArrowDownWideNarrow,
    ArrowUpNarrowWide,
    Columns3,
    RefreshCw,
} from '@lucide/vue';
import { useDebounceFn } from '@vueuse/core';
import {
    computed,
    defineAsyncComponent,
    onBeforeUnmount,
    onMounted,
    ref,
    watch,
} from 'vue';
import { Checkbox } from '@/components/ui/checkbox';
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from '@/components/ui/popover';
import Tip from '@/components/common/Tip.vue';
import { linksNote, searchPages } from '@/features/notes/lib/pageLinks';
import TicketPick from '@/features/tickets/components/TicketPick.vue';
import type { FormatRule } from '@/features/tables/lib/formats';
import ViewChoices from '@/features/tables/views/ViewChoices.vue';
import { VIEWS } from '@/features/tables/views/views';
import type { TableViewName, ViewOptions } from '@/features/tables/views/views';
import { holdPrint } from '@/lib/printReady';
import { tableView } from '@/routes/notes';
import type { ColumnMeta, RowData } from '@/types';

// One of the space's Tables shown in a note (#82): as a table, a gallery, a
// board, a calendar, a chart or a map. Kept as a ```table fence of "key:
// value" lines -- which table, which view, and what it is drawn by -- set
// from the dropdowns here, so it travels through Markdown and an agent can
// read and write it. Nothing of the table is copied in: the note shows it as
// it is now, to whoever may see it (App\Support\Note\NoteTables).
const props = defineProps<NodeViewProps>();

const releasePrint = holdPrint();
// The views (a chart, a calendar, a board...) come with the first table
// shown, fetched beside its rows; the printer waits for both
const loadViews = () => import('@/features/tables/views/TableViews.vue');
const TableViews = defineAsyncComponent(loadViews);
onBeforeUnmount(releasePrint);

const KEYS = [
    'table',
    'view',
    'columns',
    'sort',
    'rows',
    'title',
    'picture',
    'group',
    'date',
    'place',
    'x',
    'y',
    'chart',
    'sum',
] as const;
type Key = (typeof KEYS)[number];

const source = computed(() => props.node.textContent);
const said = computed(() => {
    const out: Partial<Record<Key, string>> = {};

    for (const line of source.value.split('\n')) {
        const found = /^\s*([a-z]+)\s*:\s*(.*?)\s*$/i.exec(line);
        const key = found?.[1].toLowerCase() as Key | undefined;

        if (found && key && (KEYS as readonly string[]).includes(key)) {
            out[key] = found[2];
        }
    }

    return out;
});
const list = (text?: string) =>
    (text ?? '')
        .split(',')
        .map((each) => each.trim())
        .filter(Boolean);
const view = computed<TableViewName>(() =>
    VIEWS.some((each) => each.value === said.value.view)
        ? (said.value.view as TableViewName)
        : 'table',
);

/** Writes the choices back into the fence, which is what the note keeps. */
const write = (next: Partial<Record<Key, string>>) => {
    const chosen = { ...said.value, ...next };

    // "None" chosen: the line goes
    (Object.keys(next) as Key[]).forEach((key) => {
        if (chosen[key] === '__none__') {
            chosen[key] = '';
        }
    });
    const from = props.getPos();

    if (typeof from !== 'number') {
        return;
    }

    props.editor
        .chain()
        .insertContentAt(
            { from: from + 1, to: from + props.node.nodeSize - 1 },
            KEYS.filter((key) => chosen[key])
                .map((key) => `${key}: ${chosen[key]}`)
                .join('\n'),
        )
        .run();
    // The caret out of its hidden text, on the line after it
    caretAfterBlock(props.editor, from);
};

// ------------------------------------------------------------- Reading it
type Loaded = {
    title: string;
    url: string;
    view: TableViewName;
    columns: ColumnMeta[];
    shown: number;
    all: { name: string; label: string; type: string }[];
    uses: Record<string, string>;
    y: string[];
    chart: ViewOptions['chart'];
    sum: ViewOptions['sum'];
    formats?: FormatRule[];
    rows: RowData[];
    total: number;
};
const loaded = ref<Loaded | null>(null);
const problem = ref('');
const loading = ref(false);

const load = async () => {
    const note = linksNote.value;

    if (!note || !said.value.table) {
        loaded.value = null;
        problem.value = said.value.table
            ? ''
            : 'Choose a table to show it here.';
        releasePrint();

        return;
    }

    loading.value = true;

    try {
        const views = loadViews().catch(() => undefined);
        const response = await fetch(
            tableView.url(note, { query: { source: source.value } }),
            { headers: { Accept: 'application/json' } },
        );
        const answer = await response.json().catch(() => null);

        if (!response.ok || !answer || answer.problem) {
            problem.value = answer?.problem ?? 'The table could not be read.';
            loaded.value = answer?.problem ? loaded.value : null;
        } else {
            problem.value = '';
            loaded.value = answer as Loaded;
            await views;
        }
    } finally {
        loading.value = false;
        releasePrint();
    }
};

const loadSoon = useDebounceFn(load, 300);
watch(source, () => void loadSoon());
onMounted(load);

const options = computed<ViewOptions>(() => ({
    ...loaded.value?.uses,
    y: loaded.value?.y ?? [],
    chart: loaded.value?.chart,
    sum: loaded.value?.sum,
}));

// ---------------------------------------------------------------- Choices
const editable = computed(() => props.editor.isEditable);
const tables = ref<{ value: string; label: string }[]>([]);

onMounted(async () => {
    if (editable.value) {
        const pages = await searchPages('').catch(() => []);
        tables.value = pages
            .filter((page) => page.kind === 'table')
            .map((page) => ({ value: page.title, label: page.title }));
    }
});

const tableOptions = computed(() =>
    said.value.table &&
    !tables.value.some((each) => each.value === said.value.table)
        ? [
              { value: said.value.table, label: said.value.table },
              ...tables.value,
          ]
        : tables.value,
);

const columnsOf = (kinds?: string[]) =>
    (loaded.value?.all ?? [])
        .filter((column) => !kinds || kinds.includes(column.type))
        .map((column) => ({ value: column.label, label: column.label }));
// "None": a choice can't be empty in a Select, so it stands for one
const NONE = { value: '__none__', label: '—' };

const shownColumns = computed(() => {
    const picked = list(said.value.columns);

    return picked.length
        ? picked
        : (loaded.value?.all ?? []).map((column) => column.label);
});
const toggleColumn = (label: string, on: boolean) => {
    const all = (loaded.value?.all ?? []).map((column) => column.label);
    const next = all.filter((each) =>
        each === label ? on : shownColumns.value.includes(each),
    );
    write({ columns: next.length === all.length ? '' : next.join(', ') });
};

// The view's choices as the dropdowns read them: columns by their labels
const picked = computed<ViewOptions>(() => ({
    title: said.value.title,
    picture: said.value.picture,
    group: said.value.group,
    date: said.value.date,
    x: said.value.x,
    y: list(said.value.y),
    chart: said.value.chart as ViewOptions['chart'],
    sum: said.value.sum as ViewOptions['sum'],
}));

/** A choice from the view's dropdowns, a list of columns as one line. */
const choose = (next: Partial<Record<keyof ViewOptions, string | string[]>>) =>
    write(
        Object.fromEntries(
            Object.entries(next).map(([key, value]) => [
                key,
                Array.isArray(value) ? value.join(', ') : value,
            ]),
        ),
    );

const sortDown = computed(() => (said.value.sort ?? '').startsWith('-'));
const sortBy = computed(() => (said.value.sort ?? '').replace(/^-/, ''));

// A gallery's in twelves, so its cards fill their rows two or three across
const ROWS = {
    table: ['10', '20', '50', '100', '200', '500'],
    gallery: ['12', '24', '48', '96', '192', '480'],
};
const rowsOf = (counts: string[]) =>
    counts.map((value) => ({ value, label: `${value} rows` }));
</script>

<template>
    <NodeViewWrapper class="table-view-block" data-test="table-block">
        <div class="table-view-toolbar" contenteditable="false">
            <template v-if="editable">
                <TicketPick
                    class="max-w-56 min-w-32 flex-1"
                    compact
                    label="Table"
                    placeholder="Choose a table…"
                    data-test="table-block-table"
                    :model-value="said.table ?? ''"
                    :options="tableOptions"
                    @update:model-value="write({ table: $event })"
                />
                <TicketPick
                    compact
                    label="View"
                    data-test="table-block-view"
                    :model-value="view"
                    :options="VIEWS"
                    :disabled="!loaded"
                    @update:model-value="write({ view: $event })"
                />

                <template v-if="loaded">
                    <!-- What the view is drawn by -->
                    <!-- The tip wraps the whole popover, in a span: around the trigger it steals its anchor -->
                    <Tip
                        v-if="view === 'table' || view === 'gallery'"
                        text="Columns"
                    >
                        <span>
                            <Popover>
                                <PopoverTrigger
                                    class="table-view-icon"
                                    aria-label="Columns"
                                    data-test="table-block-columns"
                                >
                                    <Columns3 class="size-4" />
                                </PopoverTrigger>
                                <PopoverContent class="w-56 p-2" align="start">
                                    <label
                                        v-for="column in loaded.all"
                                        :key="column.name"
                                        class="hover:bg-muted flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-sm"
                                    >
                                        <Checkbox
                                            :model-value="
                                                shownColumns.includes(
                                                    column.label,
                                                )
                                            "
                                            @update:model-value="
                                                toggleColumn(
                                                    column.label,
                                                    $event === true,
                                                )
                                            "
                                        />
                                        {{ column.label }}
                                    </label>
                                </PopoverContent>
                            </Popover>
                        </span>
                    </Tip>

                    <template v-if="view === 'table'">
                        <TicketPick
                            compact
                            label="Sort by"
                            placeholder="Sort by…"
                            :model-value="sortBy"
                            :options="[NONE, ...columnsOf()]"
                            @update:model-value="
                                write({
                                    sort:
                                        $event && $event !== NONE.value
                                            ? (sortDown ? '-' : '') + $event
                                            : '',
                                })
                            "
                        />
                        <Tip
                            v-if="sortBy"
                            :text="
                                sortDown ? 'Largest first' : 'Smallest first'
                            "
                        >
                            <button
                                type="button"
                                class="table-view-icon"
                                :aria-label="
                                    sortDown
                                        ? 'Largest first'
                                        : 'Smallest first'
                                "
                                @click="
                                    write({
                                        sort: (sortDown ? '' : '-') + sortBy,
                                    })
                                "
                            >
                                <ArrowDownWideNarrow
                                    v-if="sortDown"
                                    class="size-4"
                                />
                                <ArrowUpNarrowWide v-else class="size-4" />
                            </button>
                        </Tip>
                    </template>

                    <ViewChoices
                        :view="view"
                        :columns="
                            loaded.all.map((column) => ({
                                ...column,
                                value: column.label,
                            }))
                        "
                        :options="picked"
                        @choose="choose"
                    />

                    <TicketPick
                        v-if="view === 'table' || view === 'gallery'"
                        compact
                        label="Rows"
                        :model-value="
                            said.rows ?? (view === 'gallery' ? '24' : '20')
                        "
                        :options="
                            rowsOf(
                                view === 'gallery' ? ROWS.gallery : ROWS.table,
                            )
                        "
                        @update:model-value="write({ rows: $event })"
                    />
                </template>
            </template>
            <span v-else-if="loaded" class="truncate text-sm font-medium">{{
                loaded.title
            }}</span>

            <span class="ml-auto flex shrink-0 items-center gap-2">
                <Tip v-if="loaded" text="Read it again">
                    <button
                        type="button"
                        class="table-view-icon"
                        aria-label="Read the table again"
                        :disabled="loading"
                        @click="load"
                    >
                        <RefreshCw
                            class="size-3.5"
                            :class="{ 'animate-spin': loading }"
                        />
                    </button>
                </Tip>
                <a
                    v-if="loaded"
                    class="table-view-open"
                    :href="loaded.url"
                    target="_blank"
                    rel="noopener"
                    >Open</a
                >
            </span>
        </div>

        <div class="table-view-stage" contenteditable="false">
            <p
                v-if="problem"
                class="table-view-message"
                data-test="table-block-problem"
            >
                {{ problem }}
            </p>
            <template v-if="loaded">
                <TableViews
                    :view="loaded.view"
                    :columns="loaded.columns"
                    :rows="loaded.rows"
                    :options="options"
                    :shown="loaded.shown"
                    :rules="loaded.formats"
                />
                <p
                    v-if="
                        loaded.rows.length < loaded.total &&
                        (view === 'table' || view === 'gallery')
                    "
                    class="table-view-more"
                >
                    {{ loaded.rows.length }} of {{ loaded.total }} rows
                </p>
            </template>
            <p v-else-if="loading" class="table-view-message">Loading…</p>
        </div>

        <!-- The fence's own text: what the note keeps, out of sight -->
        <pre class="table-view-source"><code /></pre>
    </NodeViewWrapper>
</template>

<style scoped>
/* The note's own table rules (.tiptap table, typography.css) are for tables
   typed in it: a view lays its cells out by what is in them, and scrolls
   sideways on a phone rather than breaking words */
.table-view-block :deep(table) {
    table-layout: auto;
}

.table-view-block :deep(th),
.table-view-block :deep(td) {
    border: 0;
}

.table-view-block {
    margin: 1rem 0;
    overflow: hidden;
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    background-color: var(--card);
}

.table-view-toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.375rem;
    padding: 0.375rem 0.5rem;
    border-bottom: 1px solid var(--border);
    background-color: var(--muted);
}

.table-view-icon {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    height: 1.75rem;
    padding: 0 0.375rem;
    font-size: 0.75rem;
    color: var(--muted-foreground);
    border-radius: var(--radius-sm);
}
.table-view-icon:hover {
    color: var(--foreground);
}

.table-view-open {
    padding: 0 0.25rem;
    font-size: 0.75rem;
    color: var(--muted-foreground);
    text-decoration: none;
}
.table-view-open:hover {
    color: var(--foreground);
}

.table-view-message {
    padding: 2rem 1rem;
    text-align: center;
    font-size: 0.8125rem;
    color: var(--muted-foreground);
}

.table-view-more {
    padding: 0.375rem 0.75rem;
    font-size: 0.75rem;
    color: var(--muted-foreground);
    border-top: 1px solid var(--border);
}

/* The note's own typography styles every table, list and heading, !important;
   inside the block, the views' own classes say how they look */
.table-view-stage :deep(table),
.table-view-stage :deep(th),
.table-view-stage :deep(td),
.table-view-stage :deep(h4),
.table-view-stage :deep(ul),
.table-view-stage :deep(li),
.table-view-stage :deep(p) {
    margin: revert-layer !important;
    padding: revert-layer !important;
    border: revert-layer !important;
    list-style: revert-layer !important;
    font-size: revert-layer;
    line-height: revert-layer;
}

.table-view-source {
    display: none;
}

@media print {
    .table-view-toolbar {
        display: none;
    }
}
</style>
