<script setup lang="ts">
import { ChevronLeft, ChevronRight, ScanText } from '@lucide/vue';
import { useMediaQuery } from '@vueuse/core';
import { computed, onMounted, ref, watch } from 'vue';
import SegmentTabs from '@/components/common/SegmentTabs.vue';
import { Button } from '@/components/ui/button';
import {
    Select,
    SelectContent,
    SelectGroup,
    SelectItem,
    SelectLabel,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import type {
    DocPage,
    DocResult,
    DocsOverview,
    LabPick,
} from '@/features/lab/api';
import {
    documentPicture,
    documentsOverview,
    documentsPage,
    readDocument,
} from '@/features/lab/api';
import LabFile from '@/features/lab/components/LabFile.vue';
import DocResultCard from '@/features/lab/documents/DocResultCard.vue';
import {
    MEASURES,
    methodLabel,
    percent,
    seconds,
} from '@/features/lab/documents/kinds';

// Documents (#86): each way of reading a page's layout, on its own -- on the
// test's pages beside the right answer, on a page of your own, and all of
// them scored. Nothing you give it is kept.
type Mode = 'pages' | 'own' | 'results';
const mode = ref<Mode>('pages');
const MODES = [
    { value: 'pages' as const, label: 'Test pages', test: 'docs-mode-pages' },
    { value: 'own' as const, label: 'Your page', test: 'docs-mode-own' },
    { value: 'results' as const, label: 'Results', test: 'docs-mode-results' },
];
const narrow = useMediaQuery('(max-width: 767px)');

const overview = ref<DocsOverview | null>(null);
const problem = ref<string | null>(null);
onMounted(async () => {
    try {
        overview.value = await documentsOverview();
        pageId.value = overview.value.pages[0]?.id ?? null;
        chosen.value = defaults();
        // Chosen at first: the two #86 found best for most pages and quick (a PDF's own text, PP-Structure
        // lean); Typhoon and the rest are a click away
        const quick = overview.value.live
            .map((m) => m.key)
            .filter((k) => ['pdftext', 'ppstructure'].includes(k));
        own.value = quick.length
            ? quick
            : overview.value.live.slice(0, 1).map((m) => m.key);
    } catch (error) {
        problem.value = (error as Error).message;
    }
});

const methods = computed(() => overview.value?.methods ?? []);
const label = (key: string) => {
    const m = methods.value.find((x) => x.key === key);

    return m ? methodLabel(m) : key;
};
const mean = (key: string, set: string, measure: string) => {
    const group = overview.value?.summary[key]?.[set] as
        | Record<string, number>
        | undefined;

    return group?.[measure] ?? null;
};

// Shown at first: of each method, its variant with the fewest text errors
const defaults = () => {
    const best = new Map<string, string>();

    for (const m of methods.value) {
        const now = best.get(m.method);
        const err = mean(m.key, 'all', 'cer') ?? 1;

        if (!now || err < (mean(now, 'all', 'cer') ?? 1)) {
            best.set(m.method, m.key);
        }
    }

    return [...best.values()];
};

// --- Test pages ---------------------------------------------------------------------------------
const pageId = ref<string | null>(null);
const page = ref<DocPage | null>(null);
const loading = ref(false);
const chosen = ref<string[]>([]);
const one = ref<string | null>(null); // on a phone, one method at a time

const SETS: Record<string, string> = {
    thai: 'Thai pages (ThaiOCRBench)',
    omni: 'English pages (OmniDocBench)',
    made: 'Thai pages made for this test',
    funsd: 'Scanned forms (FUNSD)',
    cord: 'Photos of receipts (CORD)',
};
const groups = computed(() =>
    Object.entries(SETS)
        .map(([set, name]) => ({
            set,
            name,
            pages: (overview.value?.pages ?? []).filter((p) => p.set === set),
        }))
        .filter((g) => g.pages.length),
);
const pageIndex = computed(() =>
    (overview.value?.pages ?? []).findIndex((p) => p.id === pageId.value),
);
const step = (by: number) => {
    const pages = overview.value?.pages ?? [];
    const next = pages[(pageIndex.value + by + pages.length) % pages.length];
    pageId.value = next?.id ?? null;
};

watch(pageId, async (id) => {
    if (!id) {
        return;
    }

    loading.value = true;

    try {
        page.value = await documentsPage(id);
    } catch (error) {
        problem.value = (error as Error).message;
    } finally {
        loading.value = false;
    }
});

const answer = computed<DocResult | null>(() => {
    const a = page.value?.page.answer;

    if (!a) {
        return null;
    }

    const words = a.text ?? a.part ?? a.words?.join(' ') ?? '';

    return {
        regions: a.regions,
        text: words,
        markdown: (a.tables ?? []).length
            ? [a.text ?? '', ...(a.tables ?? [])].join('\n\n')
            : undefined,
    };
});
const answerAbout = computed(() => {
    const a = page.value?.page.answer;

    return a?.part
        ? 'The answer is only part of the page: the handwritten words.'
        : a?.words
          ? 'The answer is the words on the page, in no order.'
          : 'The right answer, as people marked it.';
});
const shownMethods = computed(() =>
    narrow.value
        ? one.value
            ? [one.value]
            : chosen.value.slice(0, 1)
        : chosen.value,
);
const toggle = (key: string) => {
    chosen.value = chosen.value.includes(key)
        ? chosen.value.filter((k) => k !== key)
        : [...chosen.value, key];
};

// --- Your page ----------------------------------------------------------------------------------
const document = ref<LabPick | null>(null);
const lang = ref('tha+eng');
const own = ref<string[]>([]);
const ownResults = ref<Record<string, DocResult | 'busy'>>({});
const reading = ref(false);
const readAll = async () => {
    if (!document.value) {
        return;
    }

    reading.value = true;
    ownResults.value = Object.fromEntries(own.value.map((k) => [k, 'busy']));

    // One at a time: the GPU holds one model
    for (const key of own.value) {
        try {
            ownResults.value[key] = await readDocument(
                document.value,
                key,
                lang.value,
            );
        } catch (error) {
            ownResults.value[key] = { error: (error as Error).message };
        }
    }

    reading.value = false;
};
const liveName = (key: string) =>
    overview.value?.live.find((m) => m.key === key)?.name ?? key;
const liveAbout = (key: string) =>
    overview.value?.live.find((m) => m.key === key)?.about;

// --- Results ------------------------------------------------------------------------------------
const COLUMNS = [
    { set: 'thai', measure: 'cer', label: 'Thai text errors', higher: false },
    {
        set: 'thai',
        measure: 'cer_spaced',
        label: 'Thai, spaces counted',
        higher: false,
    },
    {
        set: 'omni',
        measure: 'cer',
        label: 'English text errors',
        higher: false,
    },
    { set: 'made', measure: 'cer', label: 'Made Thai errors', higher: false },
    { set: 'thai', measure: 'found', label: 'Handwriting found', higher: true },
    { set: 'funsd', measure: 'found', label: 'Forms found', higher: true },
    { set: 'cord', measure: 'found', label: 'Receipts found', higher: true },
    { set: 'all', measure: 'regions', label: 'Regions', higher: true },
    { set: 'all', measure: 'order', label: 'Order', higher: true },
    { set: 'all', measure: 'table_cells', label: 'Table cells', higher: true },
    { set: 'all', measure: 'ms', label: 'Time a page', higher: false },
];
const sortBy = ref(0);
const ranked = computed(() => {
    const col = COLUMNS[sortBy.value];

    return [...methods.value].sort((a, b) => {
        const x = mean(a.key, col.set, col.measure);
        const y = mean(b.key, col.set, col.measure);

        if (x === null) {
            return 1;
        }

        if (y === null) {
            return -1;
        }

        return col.higher ? y - x : x - y;
    });
});
const cell = (key: string, col: (typeof COLUMNS)[number]) => {
    const v = mean(key, col.set, col.measure);

    return col.measure === 'ms'
        ? seconds(v)
        : col.measure === 'order'
          ? v === null
              ? '–'
              : v.toFixed(2)
          : percent(v);
};
// A method's worst pages by the sorted measure, to open one by one
const opened = ref<string | null>(null);
const worst = computed(() => {
    const key = opened.value;
    const col = COLUMNS[sortBy.value];

    if (!key || !overview.value) {
        return [];
    }

    const sets = new Map(overview.value.pages.map((p) => [p.id, p]));

    return Object.entries(overview.value.scores[key] ?? {})
        .filter(
            ([id, s]) =>
                (col.set === 'all' || sets.get(id)?.set === col.set) &&
                (s.error ||
                    (s as Record<string, unknown>)[col.measure] !== undefined),
        )
        .map(([id, s]) => ({
            id,
            page: sets.get(id),
            value: (s as Record<string, number | null>)[col.measure] ?? null,
            error: s.error,
        }))
        .sort((a, b) =>
            a.error
                ? -1
                : b.error
                  ? 1
                  : col.higher
                    ? (a.value ?? 0) - (b.value ?? 0)
                    : (b.value ?? 0) - (a.value ?? 0),
        )
        .slice(0, 8);
});
const openPage = (id: string, key: string) => {
    pageId.value = id;

    if (!chosen.value.includes(key)) {
        chosen.value = [...chosen.value, key];
    }

    one.value = key;
    mode.value = 'pages';
};
</script>

<template>
    <div class="flex flex-col gap-5">
        <p class="text-muted-foreground text-sm">
            Each way of reading a page’s layout, on its own: where it finds the
            titles, text, tables and figures, and what it reads in them —
            measured on {{ overview?.pages.length ?? '…' }} test pages, Thai and
            English, beside the right answer.
        </p>

        <SegmentTabs
            v-model="mode"
            :options="MODES"
            label="View"
            class="self-start"
        />

        <p v-if="problem" class="text-destructive text-sm">{{ problem }}</p>
        <div
            v-else-if="!overview"
            class="text-muted-foreground flex items-center gap-2 text-sm"
        >
            <Spinner /> Loading the test…
        </div>

        <!-- Test pages -->
        <template v-else-if="mode === 'pages'">
            <p
                v-if="!overview.pages.length"
                class="text-muted-foreground text-sm"
            >
                No test run is kept on this machine yet (php artisan
                lab:documents).
            </p>
            <template v-else>
                <div class="flex items-center gap-2">
                    <Button
                        variant="outline"
                        size="icon"
                        aria-label="The page before"
                        @click="step(-1)"
                    >
                        <ChevronLeft />
                    </Button>
                    <Select v-model="pageId">
                        <SelectTrigger
                            class="min-w-0 flex-1"
                            aria-label="Test page"
                            data-test="docs-page"
                        >
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectGroup v-for="g in groups" :key="g.set">
                                <SelectLabel>{{ g.name }}</SelectLabel>
                                <SelectItem
                                    v-for="p in g.pages"
                                    :key="p.id"
                                    :value="p.id"
                                    >{{ p.scenario }} · {{ p.id }}</SelectItem
                                >
                            </SelectGroup>
                        </SelectContent>
                    </Select>
                    <Button
                        variant="outline"
                        size="icon"
                        aria-label="The page after"
                        @click="step(1)"
                    >
                        <ChevronRight />
                    </Button>
                </div>

                <Select v-if="narrow" v-model="one">
                    <SelectTrigger aria-label="Method" class="w-full">
                        <SelectValue placeholder="Choose a method" />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem
                            v-for="m in methods"
                            :key="m.key"
                            :value="m.key"
                            >{{ methodLabel(m) }}</SelectItem
                        >
                    </SelectContent>
                </Select>
                <div
                    v-else
                    class="flex flex-wrap gap-1.5"
                    data-test="docs-methods"
                >
                    <button
                        v-for="m in methods"
                        :key="m.key"
                        type="button"
                        class="rounded-full border px-2.5 py-1 text-xs"
                        :class="
                            chosen.includes(m.key)
                                ? 'bg-primary text-primary-foreground border-primary'
                                : 'text-muted-foreground'
                        "
                        :aria-pressed="chosen.includes(m.key)"
                        @click="toggle(m.key)"
                    >
                        {{ methodLabel(m) }}
                    </button>
                </div>

                <div
                    v-if="loading && !page"
                    class="text-muted-foreground flex items-center gap-2 text-sm"
                >
                    <Spinner /> Loading the page…
                </div>
                <div
                    v-else-if="page && pageId"
                    class="grid gap-3 md:grid-cols-2 xl:grid-cols-3"
                >
                    <DocResultCard
                        title="The right answer"
                        :about="answerAbout"
                        :result="answer"
                        :picture="documentPicture(pageId)"
                        answer
                    />
                    <DocResultCard
                        v-for="key in shownMethods"
                        :key="`${pageId}-${key}`"
                        :title="label(key)"
                        :about="methods.find((m) => m.key === key)?.about"
                        :result="page.results[key] ?? null"
                        :picture="documentPicture(pageId)"
                    />
                </div>
            </template>
        </template>

        <!-- Your page -->
        <template v-else-if="mode === 'own'">
            <p
                v-if="!overview.live.length"
                class="text-muted-foreground text-sm"
            >
                The document reader isn’t running on this machine
                (docker/layout/compose.yml, LAYOUT_URL), so only the test pages
                can be seen.
            </p>
            <template v-else>
                <div class="grid items-end gap-4 sm:grid-cols-[1fr_auto]">
                    <LabFile
                        v-model="document"
                        label="A picture or a PDF (its first page)"
                        accept="image/*,application/pdf"
                        :kinds="['image', 'pdf']"
                    />
                    <div class="flex flex-col gap-1.5">
                        <p class="text-sm font-medium">Language</p>
                        <Select v-model="lang">
                            <SelectTrigger
                                class="w-full sm:w-44"
                                aria-label="Language"
                            >
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="tha+eng"
                                    >Thai and English</SelectItem
                                >
                                <SelectItem value="eng+tha"
                                    >English and Thai</SelectItem
                                >
                            </SelectContent>
                        </Select>
                    </div>
                </div>
                <div class="flex flex-wrap gap-1.5">
                    <button
                        v-for="m in overview.live"
                        :key="m.key"
                        type="button"
                        class="rounded-full border px-2.5 py-1 text-xs"
                        :class="
                            own.includes(m.key)
                                ? 'bg-primary text-primary-foreground border-primary'
                                : 'text-muted-foreground'
                        "
                        :aria-pressed="own.includes(m.key)"
                        @click="
                            own = own.includes(m.key)
                                ? own.filter((k) => k !== m.key)
                                : [...own, m.key]
                        "
                    >
                        {{ m.name }}
                    </button>
                </div>
                <div class="flex items-center gap-3">
                    <Button
                        :disabled="!document || !own.length || reading"
                        data-test="docs-read"
                        @click="readAll"
                    >
                        <Spinner v-if="reading" />
                        <ScanText v-else />
                        Read it
                    </Button>
                    <p class="text-muted-foreground text-xs">
                        One method after another; a vision-language model can
                        take a minute.
                    </p>
                </div>
                <div
                    v-if="document && Object.keys(ownResults).length"
                    class="grid gap-3 md:grid-cols-2 xl:grid-cols-3"
                >
                    <DocResultCard
                        v-for="(got, key) in ownResults"
                        :key="key"
                        :title="liveName(String(key))"
                        :about="liveAbout(String(key))"
                        :result="got === 'busy' ? null : got"
                        :busy="got === 'busy'"
                        :picture="document.url"
                    />
                </div>
            </template>
        </template>

        <!-- Results -->
        <template v-else>
            <div class="overflow-x-auto rounded-lg border">
                <table class="w-full text-sm" data-test="docs-results">
                    <thead class="bg-muted/50 text-xs">
                        <tr>
                            <th class="px-3 py-2 text-left font-medium">
                                Method
                            </th>
                            <th
                                v-for="(col, i) in COLUMNS"
                                :key="col.label"
                                class="px-2 py-2 text-right font-medium whitespace-nowrap"
                            >
                                <button
                                    type="button"
                                    :class="
                                        sortBy === i
                                            ? 'text-foreground underline'
                                            : 'text-muted-foreground'
                                    "
                                    @click="sortBy = i"
                                >
                                    {{ col.label }}
                                </button>
                            </th>
                        </tr>
                    </thead>
                    <tbody>
                        <template v-for="m in ranked" :key="m.key">
                            <tr
                                class="hover:bg-muted/40 cursor-pointer border-t"
                                @click="
                                    opened = opened === m.key ? null : m.key
                                "
                            >
                                <td class="px-3 py-2 whitespace-nowrap">
                                    {{ methodLabel(m) }}
                                </td>
                                <td
                                    v-for="(col, i) in COLUMNS"
                                    :key="col.label"
                                    class="px-2 py-2 text-right tabular-nums"
                                    :class="
                                        sortBy === i
                                            ? 'font-medium'
                                            : 'text-muted-foreground'
                                    "
                                >
                                    {{ cell(m.key, col) }}
                                </td>
                            </tr>
                            <tr v-if="opened === m.key" class="bg-muted/20">
                                <td
                                    :colspan="COLUMNS.length + 1"
                                    class="px-3 py-2"
                                >
                                    <p
                                        class="text-muted-foreground mb-1 text-xs"
                                    >
                                        Its worst pages by
                                        {{
                                            COLUMNS[sortBy].label.toLowerCase()
                                        }}:
                                    </p>
                                    <ul class="flex flex-col gap-1 text-xs">
                                        <li
                                            v-for="w in worst"
                                            :key="w.id"
                                            class="flex flex-wrap items-center gap-2"
                                        >
                                            <button
                                                type="button"
                                                class="text-primary underline-offset-2 hover:underline"
                                                @click.stop="
                                                    openPage(w.id, m.key)
                                                "
                                            >
                                                {{ w.page?.scenario ?? w.id }}
                                            </button>
                                            <span
                                                class="text-muted-foreground tabular-nums"
                                                >{{
                                                    w.error
                                                        ? `failed: ${w.error}`
                                                        : COLUMNS[sortBy]
                                                                .measure ===
                                                            'ms'
                                                          ? seconds(w.value)
                                                          : percent(w.value)
                                                }}</span
                                            >
                                        </li>
                                        <li
                                            v-if="!worst.length"
                                            class="text-muted-foreground"
                                        >
                                            No pages scored on this.
                                        </li>
                                    </ul>
                                </td>
                            </tr>
                        </template>
                    </tbody>
                </table>
            </div>
            <ul class="text-muted-foreground flex flex-col gap-1 text-xs">
                <li v-for="m in MEASURES" :key="m.key">
                    <span class="text-foreground">{{ m.label }}</span
                    >: {{ m.about }}{{ m.higher ? '' : ' (lower is better)' }}.
                </li>
            </ul>
        </template>
    </div>
</template>
