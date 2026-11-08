<script setup lang="ts">
import { Plus, X } from '@lucide/vue';
import { computed } from 'vue';
import { blankRow, KINDS, twice } from '@/lib/jsonRows';
import type { JsonRow, Kind } from '@/lib/jsonRows';

// Rows of a JSON object -- or a list's items -- each a name, what kind of
// value and the value; a group or a list holds rows of its own, drawn by this
// same editor a step in. Changed in place; `change` says so.

defineOptions({ name: 'JsonRowsEditor' });

const props = withDefaults(
    defineProps<{
        rows: JsonRow[];
        // A group's rows have names; a list's items don't
        named?: boolean;
        // Names to offer, where the screen knows them
        names?: string[];
        // Names to offer inside a group, by the group's name ({set: [...]})
        inner?: Record<string, string[]>;
        disabled?: boolean;
        depth?: number;
        test?: string;
    }>(),
    {
        named: true,
        names: () => [],
        inner: () => ({}),
        disabled: false,
        depth: 0,
        test: 'json',
    },
);

const emit = defineEmits<{ change: [] }>();

const doubled = computed(() => (props.named ? twice(props.rows) : []));
const listId = `json-names-${Math.random().toString(36).slice(2, 8)}`;

const set = (row: JsonRow, patch: Partial<JsonRow>) => {
    Object.assign(row, patch);
    emit('change');
};

const setKind = (row: JsonRow, kind: Kind) => {
    // A group or list started empty; words and numbers keep what was typed
    set(row, {
        kind,
        rows: kind === row.kind ? row.rows : [],
    });
};

const add = () => {
    props.rows.push(blankRow());
    emit('change');
};

const remove = (at: number) => {
    props.rows.splice(at, 1);
    emit('change');
};

const field =
    'border-input bg-background h-8 min-w-0 rounded-md border px-2 text-sm disabled:opacity-60';
</script>

<template>
    <div
        class="grid min-w-0 gap-1.5"
        :class="depth > 0 ? 'border-l pl-2.5' : ''"
        :data-test="`${test}-rows`"
    >
        <datalist v-if="named && names.length" :id="listId">
            <option v-for="name in names" :key="name" :value="name" />
        </datalist>
        <div
            v-for="(row, at) in rows"
            :key="at"
            class="grid min-w-0 gap-1.5"
            :data-test="`${test}-row`"
        >
            <div class="flex flex-wrap items-center gap-1.5">
                <input
                    v-if="named"
                    :value="row.name"
                    :list="names.length ? listId : undefined"
                    :class="[field, 'w-24 grow font-mono']"
                    placeholder="Name"
                    aria-label="Its name"
                    spellcheck="false"
                    :disabled="disabled"
                    :data-test="`${test}-name`"
                    @input="
                        set(row, {
                            name: ($event.target as HTMLInputElement).value,
                        })
                    "
                />
                <select
                    :value="row.kind"
                    :class="field"
                    aria-label="What kind of value"
                    :disabled="disabled"
                    :data-test="`${test}-kind`"
                    @change="
                        setKind(
                            row,
                            ($event.target as HTMLSelectElement).value as Kind,
                        )
                    "
                >
                    <option
                        v-for="one in KINDS"
                        :key="one.kind"
                        :value="one.kind"
                    >
                        {{ one.said }}
                    </option>
                </select>
                <input
                    v-if="row.kind === 'text' || row.kind === 'number'"
                    :value="row.text"
                    :inputmode="row.kind === 'number' ? 'decimal' : undefined"
                    :class="[field, 'w-20 grow']"
                    :placeholder="row.kind === 'number' ? '0' : 'Words'"
                    aria-label="Its value"
                    :disabled="disabled"
                    :data-test="`${test}-value`"
                    @input="
                        set(row, {
                            text: ($event.target as HTMLInputElement).value,
                        })
                    "
                />
                <select
                    v-else-if="row.kind === 'yes'"
                    :value="row.yes ? 'yes' : 'no'"
                    :class="field"
                    aria-label="Yes or no"
                    :disabled="disabled"
                    :data-test="`${test}-yes`"
                    @change="
                        set(row, {
                            yes:
                                ($event.target as HTMLSelectElement).value ===
                                'yes',
                        })
                    "
                >
                    <option value="yes">Yes</option>
                    <option value="no">No</option>
                </select>
                <span
                    v-else-if="row.kind === 'list' || row.kind === 'group'"
                    class="text-muted-foreground grow text-xs"
                    >{{ row.rows.length }}
                    {{
                        row.kind === 'list'
                            ? row.rows.length === 1
                                ? 'item'
                                : 'items'
                            : row.rows.length === 1
                              ? 'value'
                              : 'values'
                    }}</span
                >
                <button
                    v-if="!disabled"
                    type="button"
                    class="text-muted-foreground hover:text-foreground rounded p-1"
                    aria-label="Remove"
                    :data-test="`${test}-remove`"
                    @click="remove(at)"
                >
                    <X class="size-3.5" />
                </button>
            </div>
            <JsonRowsEditor
                v-if="row.kind === 'list' || row.kind === 'group'"
                :rows="row.rows"
                :named="row.kind === 'group'"
                :names="
                    row.kind === 'group' && named ? (inner[row.name] ?? []) : []
                "
                :disabled="disabled"
                :depth="depth + 1"
                :test="test"
                @change="emit('change')"
            />
        </div>
        <p
            v-if="doubled.length"
            class="text-destructive text-xs"
            :data-test="`${test}-twice`"
        >
            “{{ doubled[0] }}” is named twice: only the last is kept.
        </p>
        <button
            v-if="!disabled"
            type="button"
            class="text-muted-foreground hover:text-foreground inline-flex w-fit items-center gap-1 text-xs"
            :data-test="`${test}-add`"
            @click="add"
        >
            <Plus class="size-3.5" />
            {{ named ? 'Add a value' : 'Add an item' }}
        </button>
    </div>
</template>
