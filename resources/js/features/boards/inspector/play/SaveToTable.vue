<script setup lang="ts">
import { Plus, X } from '@lucide/vue';
import { computed } from 'vue';
import Tip from '@/components/common/Tip.vue';
import { Input } from '@/components/ui/input';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import type { Action } from '@/features/prototypes/interactions';
import type { ProjectTable } from './tables';
import { tableOf } from './tables';

// Save to a table, or delete its current row (ActionPicker): which table,
// and for a save, a new row or the current one, and what goes in it.
const props = defineProps<{
    action: Action;
    kind: 'save' | 'remove';
    tables: ProjectTable[];
    // The values already named on the board, to write into a column
    names: string[];
    test: string;
}>();

const emit = defineEmits<{
    // Fields of the action changed, or one taken off
    patch: [fields: Record<string, unknown>];
    without: [field: string];
}>();

// The column whose words are being written, for the names offered under
// it: the picker's, kept while its kind changes
const writing = defineModel<number | null>('writing', { required: true });

const action = computed(() => props.action);

const patch = (fields: Record<string, unknown>) => emit('patch', fields);

const without = (field: string) => emit('without', field);

const savedTo = computed(() => {
    const now = action.value as Record<string, unknown> | null;
    const ref = (now?.save ?? now?.remove) as string | undefined;

    return tableOf(props.tables, ref);
});

const saved = computed<[string, string][]>(() =>
    action.value && 'save' in action.value
        ? Object.entries(action.value.values ?? {})
        : [],
);

const setSaved = (next: [string, string][]) => {
    const values = Object.fromEntries(
        next.filter(([column]) => column),
    ) as Record<string, string>;

    if (Object.keys(values).length) {
        patch({ values });
    } else {
        without('values');
    }
};

// A column not yet said, to say next
const unsaid = computed(
    () =>
        savedTo.value?.columns.find(
            (column) =>
                column.label !== 'ID' &&
                !saved.value.some(([said]) => said === column.label),
        )?.label,
);

// The columns a row is saved in: the row's own number is not one of them
const savable = computed(
    () =>
        savedTo.value?.columns.filter((column) => column.label !== 'ID') ?? [],
);

// What words may say, each once: a field or a value, or a column of the row
// in hand -- offered under the words being written, not under every one
const chips = computed(() => [
    ...new Set([
        ...props.names,
        ...savable.value.map((column) => column.label),
    ]),
]);

const addChip = (at: number, name: string) =>
    setSaved(
        saved.value.map(([column, words], index) => [
            column,
            index === at ? `${words}{${name}}` : words,
        ]),
    );
</script>

<template>
    <div class="action-details">
        <Select
            :model-value="savedTo?.ref_id"
            @update:model-value="
                patch(
                    kind === 'save'
                        ? { save: String($event) }
                        : { remove: String($event) },
                )
            "
        >
            <SelectTrigger
                size="sm"
                class="h-8 w-full text-xs"
                aria-label="Which table"
                :data-test="`${test}-table`"
                :data-value="savedTo?.ref_id ?? ''"
            >
                <SelectValue placeholder="A table" />
            </SelectTrigger>
            <SelectContent>
                <SelectItem
                    v-for="table in tables"
                    :key="table.ref_id"
                    :value="table.ref_id"
                    class="text-xs"
                    :data-test="`${test}-table-${table.ref_id}`"
                    >{{ table.title }}</SelectItem
                >
            </SelectContent>
        </Select>
        <template v-if="'save' in action">
            <Select
                :model-value="action.row ?? 'new'"
                @update:model-value="
                    $event === 'current'
                        ? patch({ row: 'current' })
                        : without('row')
                "
            >
                <SelectTrigger
                    size="sm"
                    class="h-8 w-full text-xs"
                    aria-label="Which row"
                    :data-test="`${test}-row`"
                >
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    <SelectItem value="new" class="text-xs"
                        >as a new row</SelectItem
                    >
                    <SelectItem value="current" class="text-xs"
                        >over the current row</SelectItem
                    >
                </SelectContent>
            </Select>
            <div
                v-for="([column, words], at) in saved"
                :key="at"
                class="action-saved"
            >
                <div class="action-step">
                    <Select
                        :model-value="column"
                        @update:model-value="
                            setSaved(
                                saved.map(([was, said], index) => [
                                    index === at ? String($event) : was,
                                    said,
                                ]),
                            )
                        "
                    >
                        <SelectTrigger
                            size="sm"
                            class="h-8 min-w-0 flex-1 text-xs"
                            aria-label="Column"
                            :data-test="`${test}-column-${at}`"
                        >
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem
                                v-for="each in savable"
                                :key="each.label"
                                :value="each.label"
                                class="text-xs"
                                >{{ each.label }}</SelectItem
                            >
                        </SelectContent>
                    </Select>
                    <Tip text="Not this column">
                        <button
                            type="button"
                            class="action-remove"
                            aria-label="Not this column"
                            @click="
                                setSaved(
                                    saved.filter((_, index) => index !== at),
                                )
                            "
                        >
                            <X class="size-3.5" />
                        </button>
                    </Tip>
                </div>
                <Input
                    :model-value="words"
                    class="h-8 text-xs"
                    placeholder="Words, or {a name}"
                    :aria-label="`What goes in ${column}`"
                    :data-test="`${test}-words-${at}`"
                    @focus="writing = at"
                    @change="
                        setSaved(
                            saved.map(([was, said], index) => [
                                was,
                                index === at
                                    ? ($event.target as HTMLInputElement).value
                                    : said,
                            ]),
                        )
                    "
                />
                <div v-if="chips.length && writing === at" class="action-chips">
                    <button
                        v-for="name in chips"
                        :key="name"
                        type="button"
                        class="action-chip"
                        :data-test="`${test}-chip-${name}`"
                        @click="addChip(at, name)"
                    >
                        {{ '{' + name + '}' }}
                    </button>
                </div>
            </div>
            <button
                v-if="unsaid"
                type="button"
                class="action-add"
                :data-test="`${test}-add-column`"
                @click="setSaved([...saved, [unsaid, '']])"
            >
                <Plus class="size-3.5" /> A column
            </button>
            <p class="action-word">
                Columns left out take the fields named like them.
            </p>
        </template>
    </div>
</template>

<style scoped>
.action-saved {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    padding-bottom: 0.25rem;
    border-bottom: 1px dashed var(--border);
}

.action-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem;
}

.action-chip {
    padding: 0 0.375rem;
    font-family: var(--font-mono, ui-monospace, monospace);
    font-size: 0.625rem;
    line-height: 1.25rem;
    color: var(--muted-foreground);
    background-color: var(--muted);
    border-radius: 999px;
}

.action-chip:hover {
    color: var(--foreground);
}
</style>
