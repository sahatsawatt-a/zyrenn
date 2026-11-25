<script setup lang="ts">
import { BookOpen, CircleHelp, Search, Sparkles, X } from '@lucide/vue';
import { computed, ref } from 'vue';
import type { FunctionDoc } from '@/features/sheets/lib/functions';
import {
    parseFormulaState,
    SPREADSHEET_FUNCTIONS,
} from '@/features/sheets/lib/functions';

const props = defineProps<{
    text: string;
    cursor?: number;
    range: string;
    place: string;
    openBrowser?: boolean;
    contextSuggestion?: { formula: string; label: string } | null;
    selectedSuggestIndex?: number;
}>();

const emit = defineEmits<{
    pick: [fn: FunctionDoc];
    insert: [text: string];
    close: [];
    toggleBrowser: [];
}>();

const search = ref('');
const selectedCategory = ref<string>('all');
const dismissed = ref(false);

const formulaState = computed(() => {
    if (dismissed.value) return null;
    return parseFormulaState(
        props.text,
        props.cursor ?? props.text.length,
        props.contextSuggestion,
    );
});

const categories = [
    { key: 'all', label: 'All' },
    { key: 'math', label: 'Math' },
    { key: 'stat', label: 'Statistical' },
    { key: 'logical', label: 'Logical' },
    { key: 'lookup', label: 'Lookup' },
    { key: 'text', label: 'Text' },
    { key: 'date', label: 'Date & Time' },
] as const;

const allFunctions = computed(() => Object.values(SPREADSHEET_FUNCTIONS));

const filteredFunctions = computed(() => {
    const q = search.value.trim().toLowerCase();
    return allFunctions.value.filter((fn) => {
        const matchesCategory =
            selectedCategory.value === 'all' ||
            fn.category === selectedCategory.value;
        const matchesSearch =
            !q ||
            fn.name.toLowerCase().includes(q) ||
            fn.desc.toLowerCase().includes(q) ||
            fn.syntax.toLowerCase().includes(q);
        return matchesCategory && matchesSearch;
    });
});

function insertDoc(fn: FunctionDoc): void {
    emit('pick', fn);
}
</script>

<template>
    <div
        v-if="formulaState || openBrowser"
        class="bg-muted/30 border-b px-3 py-2 text-xs transition-all"
        data-test="sheet-fx-helper"
    >
        <!-- Parameter argument guide while typing inside a function -->
        <div
            v-if="formulaState?.mode === 'arg' && !openBrowser"
            class="flex items-start justify-between gap-3"
            data-test="sheet-fx-arg-helper"
        >
            <div class="min-w-0 flex-1 space-y-1">
                <div class="flex items-center gap-2">
                    <span
                        class="rounded bg-sky-100 px-1.5 py-0.5 font-mono text-xs font-bold text-sky-800 dark:bg-sky-950 dark:text-sky-300"
                    >
                        {{ formulaState.fn.name }}
                    </span>
                    <span
                        class="text-muted-foreground text-[10px] font-semibold tracking-wider uppercase"
                    >
                        {{ formulaState.fn.category }}
                    </span>
                    <span
                        class="text-muted-foreground truncate font-mono text-[11px]"
                    >
                        {{ formulaState.fn.syntax }}
                    </span>
                </div>

                <!-- Syntax arguments with active highlighted -->
                <div class="flex flex-wrap items-center gap-1.5 pt-0.5">
                    <template
                        v-for="(arg, idx) in formulaState.allArgs"
                        :key="arg.name"
                    >
                        <span
                            class="rounded px-1.5 py-0.5 font-mono text-[11px] transition-colors"
                            :class="
                                idx === formulaState.argIndex
                                    ? 'bg-sky-600 font-bold text-white shadow-xs'
                                    : 'bg-muted text-muted-foreground'
                            "
                            data-test="sheet-fx-param"
                        >
                            {{ arg.name }}{{ arg.optional ? '?' : '' }}
                        </span>
                        <span
                            v-if="idx < formulaState.allArgs.length - 1"
                            class="text-muted-foreground text-[10px]"
                            >,</span
                        >
                    </template>
                </div>

                <!-- Active argument description -->
                <p
                    v-if="formulaState.currentArg"
                    class="text-foreground pt-0.5 text-xs"
                    data-test="sheet-fx-arg-desc"
                >
                    <strong class="font-mono text-sky-700 dark:text-sky-400">
                        {{ formulaState.currentArg.name }}:
                    </strong>
                    {{ formulaState.currentArg.desc }}
                </p>

                <!-- Function description & example -->
                <div
                    class="text-muted-foreground flex flex-wrap items-center gap-3 text-[11px]"
                >
                    <span>{{ formulaState.fn.desc }}</span>
                    <span
                        class="font-mono text-neutral-600 dark:text-neutral-400"
                    >
                        Example: {{ formulaState.fn.example }}
                    </span>
                </div>
            </div>

            <div class="flex shrink-0 items-center gap-1">
                <button
                    type="button"
                    class="text-muted-foreground hover:text-foreground hover:bg-muted flex items-center gap-1 rounded p-1"
                    title="Browse all functions"
                    @click="emit('toggleBrowser')"
                >
                    <BookOpen class="size-3.5" />
                    <span class="text-[11px]">All functions</span>
                </button>
                <button
                    type="button"
                    class="text-muted-foreground hover:text-foreground hover:bg-muted rounded p-1"
                    aria-label="Close formula helper"
                    @click="emit('close')"
                >
                    <X class="size-3.5" />
                </button>
            </div>
        </div>

        <!-- Autocomplete suggestions when typing function prefix or '=' -->
        <div
            v-else-if="formulaState?.mode === 'suggest' && !openBrowser"
            class="space-y-2"
            data-test="sheet-fx-suggestions"
        >
            <!-- Google Sheets style contextual formula suggestion chip -->
            <div
                v-if="formulaState.contextSuggestion"
                class="flex items-center justify-between gap-2 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs text-amber-950 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100"
                data-test="sheet-fx-context-suggestion"
            >
                <div class="flex min-w-0 items-center gap-1.5">
                    <Sparkles
                        class="size-3.5 shrink-0 text-amber-600 dark:text-amber-400"
                    />
                    <span class="text-[11px] font-medium">Suggestion:</span>
                    <code
                        class="rounded bg-amber-200/60 px-1 py-0.5 font-mono text-xs font-semibold text-amber-900 dark:bg-amber-900/60 dark:text-amber-100"
                    >
                        {{ formulaState.contextSuggestion.formula }}
                    </code>
                </div>
                <button
                    type="button"
                    class="shrink-0 rounded bg-amber-600 px-2 py-0.5 text-[11px] font-medium text-white transition-colors hover:bg-amber-700"
                    data-test="sheet-fx-accept-context"
                    @click="
                        emit('insert', formulaState.contextSuggestion.formula)
                    "
                >
                    Accept (Tab)
                </button>
            </div>

            <div
                class="text-muted-foreground flex items-center justify-between text-[11px]"
            >
                <span class="flex items-center gap-1 font-medium">
                    <CircleHelp class="size-3" />
                    <template v-if="formulaState.query">
                        Functions starting with “{{ formulaState.query }}”
                    </template>
                    <template v-else> Popular functions </template>
                </span>
                <span class="text-[10px]">Click, or Arrow keys + Tab</span>
            </div>
            <div class="flex max-h-32 flex-wrap gap-1.5 overflow-y-auto">
                <button
                    v-for="(item, idx) in formulaState.items"
                    :key="item.name"
                    type="button"
                    class="bg-background flex items-center gap-2 rounded border px-2 py-1 text-left transition-colors"
                    :class="
                        idx === (props.selectedSuggestIndex ?? 0)
                            ? 'border-sky-500 bg-sky-50 shadow-xs dark:border-sky-400 dark:bg-sky-950'
                            : 'hover:border-sky-400 hover:bg-sky-50/60 dark:hover:bg-sky-950/40'
                    "
                    :data-test="`sheet-fx-suggest-${item.name}`"
                    @click="insertDoc(item)"
                >
                    <span
                        class="font-mono text-xs font-bold"
                        :class="
                            idx === (props.selectedSuggestIndex ?? 0)
                                ? 'text-sky-900 dark:text-sky-200'
                                : 'text-foreground'
                        "
                    >
                        {{ item.name }}
                    </span>
                    <span class="text-muted-foreground font-mono text-[10px]">{{
                        item.syntax
                    }}</span>
                </button>
            </div>
        </div>

        <!-- Full Function Browser Dialog / Drawer -->
        <div
            v-else-if="openBrowser"
            class="space-y-2 py-1"
            data-test="sheet-fx-browser"
        >
            <div class="flex items-center justify-between gap-2">
                <div class="relative max-w-sm flex-1">
                    <Search
                        class="text-muted-foreground absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2"
                    />
                    <input
                        v-model="search"
                        placeholder="Search formulas by name or description..."
                        class="bg-background text-foreground w-full rounded border py-1 pr-3 pl-8 text-xs outline-none focus:ring-1 focus:ring-sky-600"
                        data-test="sheet-fx-search"
                    />
                </div>
                <div class="flex items-center gap-1">
                    <button
                        type="button"
                        class="text-muted-foreground hover:text-foreground hover:bg-muted rounded p-1"
                        aria-label="Close function browser"
                        @click="emit('toggleBrowser')"
                    >
                        <X class="size-4" />
                    </button>
                </div>
            </div>

            <!-- Category tabs -->
            <div class="flex items-center gap-1 overflow-x-auto pb-1">
                <button
                    v-for="cat in categories"
                    :key="cat.key"
                    type="button"
                    class="shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-medium transition-colors"
                    :class="
                        selectedCategory === cat.key
                            ? 'bg-sky-600 text-white'
                            : 'bg-muted text-muted-foreground hover:text-foreground'
                    "
                    @click="selectedCategory = cat.key"
                >
                    {{ cat.label }}
                </button>
            </div>

            <!-- Function cards list -->
            <div
                class="grid max-h-56 grid-cols-1 gap-2 overflow-y-auto pr-1 md:grid-cols-2 lg:grid-cols-3"
            >
                <div
                    v-for="fn in filteredFunctions"
                    :key="fn.name"
                    class="bg-background flex flex-col justify-between space-y-1.5 rounded border p-2.5"
                >
                    <div>
                        <div class="flex items-center justify-between gap-1">
                            <span
                                class="text-foreground font-mono text-xs font-bold"
                                >{{ fn.name }}</span
                            >
                            <span
                                class="text-muted-foreground text-[9px] font-semibold tracking-wider uppercase"
                            >
                                {{ fn.category }}
                            </span>
                        </div>
                        <div
                            class="truncate font-mono text-[10px] text-sky-700 dark:text-sky-400"
                        >
                            {{ fn.syntax }}
                        </div>
                        <p
                            class="text-muted-foreground line-clamp-2 pt-0.5 text-[11px]"
                        >
                            {{ fn.desc }}
                        </p>
                    </div>

                    <div
                        class="flex items-center justify-between border-t pt-1 text-[10px]"
                    >
                        <span class="text-muted-foreground truncate font-mono">
                            {{ fn.example }}
                        </span>
                        <button
                            type="button"
                            class="shrink-0 rounded bg-sky-600 px-2 py-0.5 font-medium text-white transition-colors hover:bg-sky-700"
                            :data-test="`sheet-fx-insert-${fn.name}`"
                            @click="insertDoc(fn)"
                        >
                            Insert
                        </button>
                    </div>
                </div>
            </div>
        </div>
    </div>
</template>
