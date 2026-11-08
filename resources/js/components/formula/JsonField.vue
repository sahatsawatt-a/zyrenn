<script setup lang="ts">
import { Braces, ListTree } from '@lucide/vue';
import { computed, ref, watch } from 'vue';
import JsonRowsEditor from '@/components/formula/JsonRowsEditor.vue';
import { fromJson, sameJson, toJson } from '@/lib/jsonRows';
import type { JsonRow } from '@/lib/jsonRows';

// A JSON object filled in as rows -- a name, what kind of value, the value;
// groups and lists a step in -- above the screen's own JSON box (the slot),
// which shows the JSON they make and stays free to write: each writes the
// other. Rows only ever make valid JSON. "Just the JSON" folds them away,
// remembered on this device; JSON the rows can't show (a list on its own,
// {{ }} outside quotes) is left as text, with no rows.

const text = defineModel<string>({ required: true });

withDefaults(
    defineProps<{
        // Names to offer for the top level, where the screen knows them
        names?: string[];
        // And inside a group, by the group's name ({set: [...]})
        inner?: Record<string, string[]>;
        disabled?: boolean;
        test?: string;
    }>(),
    { names: () => [], inner: () => ({}), disabled: false, test: 'json' },
);

const KEPT = 'zyrenn.json.as';
const preferred = (): string | null => {
    try {
        return localStorage.getItem(KEPT);
    } catch {
        return null;
    }
};
const prefer = (as: 'rows' | 'json') => {
    try {
        localStorage.setItem(KEPT, as);
    } catch {
        // Kept for this time only
    }
};

const rows = ref<JsonRow[]>(fromJson(text.value) ?? []);
const asRows = ref(fromJson(text.value) !== null && preferred() !== 'json');
const readable = computed(() => fromJson(text.value) !== null);

const write = () => {
    text.value = toJson(rows.value);
};

// Written in the box, or elsewhere: read again when it says something else
watch(text, (now) => {
    if (sameJson(now, toJson(rows.value))) {
        return;
    }

    const again = fromJson(now);

    if (again) {
        rows.value = again;
    } else {
        asRows.value = false;
    }
});

const toRows = () => {
    const again = fromJson(text.value);

    if (again) {
        rows.value = again;
        asRows.value = true;
        prefer('rows');
    }
};

const toBox = () => {
    asRows.value = false;
    prefer('json');
};
</script>

<template>
    <div class="grid min-w-0 gap-2" :data-test="test">
        <div class="flex justify-end">
            <button
                v-if="asRows"
                type="button"
                class="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-xs"
                :data-test="`${test}-as-json`"
                @click="toBox"
            >
                <Braces class="size-3.5" /> Just the JSON
            </button>
            <button
                v-else-if="readable"
                type="button"
                class="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-xs"
                :data-test="`${test}-as-rows`"
                @click="toRows"
            >
                <ListTree class="size-3.5" /> Fill it in as rows
            </button>
        </div>
        <JsonRowsEditor
            v-if="asRows"
            :rows="rows"
            :names="names"
            :inner="inner"
            :disabled="disabled"
            :test="test"
            @change="write"
        />
        <!-- The screen's own box: the JSON the rows make -->
        <slot />
    </div>
</template>
