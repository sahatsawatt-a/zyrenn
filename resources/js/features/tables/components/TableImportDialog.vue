<script setup lang="ts">
import { LoaderCircle, Upload } from '@lucide/vue';
import { computed, ref, watch } from 'vue';
import { toast } from 'vue-sonner';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { useTableStore } from '@/features/tables/composables/useTableStore';
import type { ColumnMeta } from '@/types';
import {
    MOST_ROWS,
    guessMatches,
    layoutRows,
    parseCsv,
    prepareRows,
    takesWords,
} from '../lib/csvImport';

// A spreadsheet brought into the table: its columns matched by name to the
// table's, each one chosen again here, or added as a new field, or left out.
// The rows go at the end, and one undo takes them all back.
const open = defineModel<boolean>('open', { required: true });

const store = useTableStore();

const SKIP = '__skip';
const NEW = '__new';

const fileName = ref('');
// Every row read, and whether the first of them names the columns
const parsed = ref<string[][]>([]);
const firstIsNames = ref(true);
const headers = ref<string[]>([]);
const lines = ref<string[][]>([]);
const choices = ref<string[]>([]);
const busy = ref(false);
const tooMany = ref(false);

watch(open, (isOpen) => {
    if (isOpen) {
        fileName.value = '';
        parsed.value = [];
        firstIsNames.value = true;
        headers.value = [];
        lines.value = [];
        choices.value = [];
        tooMany.value = false;
    }
});

const columns = computed(() => store.columns.value.filter(takesWords));

async function read(event: Event) {
    const file = (event.target as HTMLInputElement).files?.[0];

    if (!file) {
        return;
    }

    const rows = parseCsv(await file.text());

    if (!rows.length) {
        toast.error('That file is empty.');

        return;
    }

    fileName.value = file.name;
    parsed.value = rows;
    layout();
}

/**
 * The rows read as names and lines. Matched by name when the first row names
 * the columns, or else in order to the table's fields; a column with no
 * match comes in as a new field, as leaving it out is a choice.
 */
function layout() {
    const {
        names,
        lines: body,
        tooMany: over,
    } = layoutRows(parsed.value, firstIsNames.value);

    headers.value = names;
    lines.value = body;
    tooMany.value = over;
    choices.value = firstIsNames.value
        ? guessMatches(names, store.columns.value).map((name) => name ?? NEW)
        : names.map((_, at) => columns.value[at]?.name ?? NEW);
}

watch(firstIsNames, () => parsed.value.length && layout());

const sampleOf = (at: number) =>
    lines.value
        .slice(0, 3)
        .map((line) => line[at] ?? '')
        .filter(Boolean)
        .join(' · ');

const taken = (name: string, at: number) =>
    choices.value.some((one, other) => one === name && other !== at);

const coming = computed(() => choices.value.some((one) => one !== SKIP));

const asColumns = (extra: ColumnMeta[] = []) => [
    ...store.columns.value,
    ...extra,
];

// What can't be read, told before anything is added
const unread = computed(() =>
    Object.entries(
        prepareRows(
            lines.value,
            choices.value.map((one) =>
                one === SKIP || one === NEW ? null : one,
            ),
            asColumns(),
        ).unread,
    ),
);

async function bring() {
    busy.value = true;

    try {
        // New fields first: the server names them
        const matches = [...choices.value];

        for (const [at, choice] of matches.entries()) {
            if (choice === NEW) {
                const label = headers.value[at];
                const before = new Set(store.columns.value.map((c) => c.name));

                await store.addColumn(label, label, 'varchar');

                matches[at] =
                    store.columns.value.find((c) => !before.has(c.name))
                        ?.name ?? SKIP;
            }
        }

        const { rows } = prepareRows(
            lines.value,
            matches.map((one) => (one === SKIP ? null : one)),
            asColumns(),
        );

        const added = await store.importRows(rows);

        if (added !== null) {
            toast.success(
                `${added} ${added === 1 ? 'row' : 'rows'} added from ${fileName.value}.`,
            );
            open.value = false;
        }
    } finally {
        busy.value = false;
    }
}
</script>

<template>
    <Dialog v-model:open="open">
        <DialogContent
            class="max-h-[90dvh] overflow-y-auto sm:max-w-xl"
            data-test="table-import-dialog"
        >
            <DialogHeader>
                <DialogTitle>Import a CSV file</DialogTitle>
                <DialogDescription>
                    Its first line is taken as the names of its columns, unless
                    you say it holds none. The rows go at the end of this table,
                    and Undo takes them all back. Dates are read day first, as
                    in 5/11/2026.
                </DialogDescription>
            </DialogHeader>

            <label
                class="hover:bg-muted flex cursor-pointer items-center gap-2 rounded-md border border-dashed px-3 py-3 text-sm"
            >
                <Upload class="size-4 shrink-0" />
                <span class="truncate">{{
                    fileName || 'Choose a file: CSV or tab-separated'
                }}</span>
                <input
                    type="file"
                    accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values"
                    class="sr-only"
                    data-test="table-import-file"
                    @change="read"
                />
            </label>

            <template v-if="headers.length">
                <p class="text-muted-foreground text-sm">
                    {{ lines.length }}
                    {{ lines.length === 1 ? 'row' : 'rows' }} found.
                    <span v-if="tooMany" class="text-destructive">
                        Only the first {{ MOST_ROWS }} can be brought in.
                    </span>
                </p>
                <!-- A file with no names at the top: its first row is a row too -->
                <label class="flex items-center gap-2 text-sm">
                    <Checkbox
                        :model-value="firstIsNames"
                        data-test="table-import-names"
                        @update:model-value="firstIsNames = $event === true"
                    />
                    The first row holds the column names
                </label>

                <ul class="grid gap-2">
                    <li
                        v-for="(header, at) in headers"
                        :key="at"
                        class="grid gap-1 sm:grid-cols-2 sm:items-center sm:gap-3"
                        data-test="table-import-column"
                    >
                        <div class="min-w-0 text-sm">
                            <div class="truncate font-medium">{{ header }}</div>
                            <div class="text-muted-foreground truncate text-xs">
                                {{ sampleOf(at) }}
                            </div>
                        </div>
                        <Select v-model="choices[at]">
                            <SelectTrigger
                                class="w-full"
                                :aria-label="`Where ${header} goes`"
                                data-test="table-import-match"
                            >
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem :value="NEW"
                                    >A new field</SelectItem
                                >
                                <SelectItem :value="SKIP">Leave out</SelectItem>
                                <SelectItem
                                    v-for="column in columns"
                                    :key="column.name"
                                    :value="column.name"
                                    :disabled="taken(column.name, at)"
                                    >{{ column.label }}</SelectItem
                                >
                            </SelectContent>
                        </Select>
                    </li>
                </ul>

                <p
                    v-if="unread.length"
                    class="text-sm text-amber-700 dark:text-amber-400"
                    data-test="table-import-unread"
                >
                    <template
                        v-for="([label, count], at) in unread"
                        :key="label"
                        ><template v-if="at">; </template>{{ count }} in
                        {{ label }}</template
                    >
                    can’t be read as that kind and will stay empty.
                </p>
            </template>

            <DialogFooter>
                <Button variant="secondary" @click="open = false"
                    >Cancel</Button
                >
                <Button
                    :disabled="busy || !lines.length || !coming"
                    data-test="table-import-go"
                    @click="bring"
                >
                    <LoaderCircle v-if="busy" class="animate-spin" />
                    Add {{ lines.length }}
                    {{ lines.length === 1 ? 'row' : 'rows' }}
                </Button>
            </DialogFooter>
        </DialogContent>
    </Dialog>
</template>
