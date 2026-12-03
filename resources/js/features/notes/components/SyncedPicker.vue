<script setup lang="ts">
import { Plus, RefreshCw, Trash2 } from '@lucide/vue';
import { refDebounced } from '@vueuse/core';
import { computed, nextTick, onMounted, ref, useTemplateRef, watch } from 'vue';
import { toast } from 'vue-sonner';
import SearchField from '@/components/common/SearchField.vue';
import Tip from '@/components/common/Tip.vue';
import { deleteSynced, findSynced } from '@/features/notes/lib/syncedBlocks';
import type { SyncedChoice } from '@/features/notes/lib/syncedBlocks';

// Where /synced was typed: a new synced block, or one there is already, found
// by its words. Arrows and Enter choose; Escape takes it away again.
const props = defineProps<{
    busy: boolean;
    inside: string[];
    // Put here just now: the search is typed in straight away
    chosen: boolean;
}>();

const emit = defineEmits<{
    make: [];
    pick: [ref: string];
    cancel: [];
}>();

const words = ref('');
const asked = refDebounced(words, 200);
const found = ref<SyncedChoice[]>([]);
const loading = ref(true);
// 0 is a new one; the rest are those found
const at = ref(0);
const search = useTemplateRef('search');

// One can't be put in itself
const choices = computed(() =>
    found.value.filter((one) => !props.inside.includes(one.ref)),
);

const choose = (index: number) => {
    if (props.busy) {
        return;
    }

    const one = choices.value[index - 1];

    if (one) {
        emit('pick', one.ref);
    } else {
        emit('make');
    }
};

let latest = 0;
// The words the list is of; Enter pressed before it has caught up with what
// is typed waits for it, rather than taking what was there before
const answered = ref<string | null>(null);
let entered = false;

watch(
    asked,
    async (now) => {
        const mine = ++latest;

        try {
            const blocks = await findSynced(now);

            if (mine === latest) {
                found.value = blocks;
                // Looked for by its words: the first that has them
                at.value = now.trim() && choices.value.length ? 1 : 0;
            }
        } catch {
            // A new one can still be made
        } finally {
            if (mine === latest) {
                loading.value = false;
                answered.value = now;

                if (entered && now === words.value) {
                    entered = false;
                    choose(at.value);
                }
            }
        }
    },
    { immediate: true },
);

// At once, so the next key typed is already in it -- and again a moment later,
// should the note have taken the caret back
onMounted(async () => {
    const enter = () => props.chosen && search.value?.focus();

    await nextTick();
    enter();
    requestAnimationFrame(() => requestAnimationFrame(enter));
});

const onKey = (event: KeyboardEvent) => {
    entered = false;
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];

    if (step) {
        event.preventDefault();
        const count = choices.value.length + 1;
        at.value = (at.value + step + count) % count;
    } else if (event.key === 'Enter') {
        event.preventDefault();

        if (answered.value === words.value) {
            choose(at.value);
        } else {
            entered = true;
        }
    } else if (event.key === 'Escape') {
        event.preventDefault();
        emit('cancel');
    }
};

// One no note shows any more can go
const remove = async (one: SyncedChoice) => {
    try {
        await deleteSynced(one.ref);
        found.value = found.value.filter((other) => other.ref !== one.ref);
        at.value = 0;
    } catch (problem) {
        toast.error((problem as Error).message);
    }
};

const notes = (count: number) =>
    count === 0
        ? 'In no note'
        : count === 1
          ? 'In 1 note'
          : `In ${count} notes`;
</script>

<template>
    <div class="synced-picker" data-test="synced-picker" @keydown="onKey">
        <SearchField
            ref="search"
            v-model="words"
            compact
            :esc-clears="false"
            placeholder="Find a synced block, or make a new one"
            data-test="synced-search"
        />
        <!-- Not a list in HTML: the note would draw its bullets -->
        <div class="synced-choices" role="listbox" aria-label="Synced blocks">
            <div
                role="option"
                :aria-selected="at === 0"
                class="synced-choice"
                data-test="synced-new"
                @mousemove="at = 0"
                @click="choose(0)"
            >
                <Plus class="size-4 shrink-0" />
                <span class="font-medium">New synced block</span>
            </div>
            <div
                v-for="(one, index) in choices"
                :key="one.ref"
                role="option"
                :aria-selected="at === index + 1"
                class="synced-choice"
                :data-test="`synced-choice-${one.ref}`"
                @mousemove="at = index + 1"
                @click="choose(index + 1)"
            >
                <RefreshCw class="size-4 shrink-0" />
                <span class="min-w-0 flex-1">
                    <span class="block truncate font-medium">{{
                        one.name
                    }}</span>
                    <span
                        v-if="one.snippet && one.snippet !== one.name"
                        class="text-muted-foreground block truncate text-xs"
                        >{{ one.snippet }}</span
                    >
                </span>
                <span class="text-muted-foreground shrink-0 text-xs">{{
                    notes(one.notes)
                }}</span>
                <Tip v-if="one.notes === 0" text="Delete it">
                    <button
                        type="button"
                        class="synced-forget"
                        :aria-label="`Delete ${one.name}`"
                        @click.stop="remove(one)"
                    >
                        <Trash2 class="size-3.5" />
                    </button>
                </Tip>
            </div>
        </div>
        <p
            v-if="!loading && words.trim() && !choices.length"
            class="text-muted-foreground px-2 pb-1 text-xs"
        >
            None with those words.
        </p>
    </div>
</template>

<style scoped>
.synced-picker {
    display: flex;
    flex-direction: column;
    gap: 0.375rem;
    padding: 0.5rem;
    font-family: var(--font-sans);
    font-size: 0.875rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    background-color: var(--card);
}
.synced-choices {
    max-height: 16rem;
    overflow-y: auto;
}
.synced-choice {
    display: flex;
    align-items: center;
    gap: 0.625rem;
    padding: 0.375rem 0.5rem;
    line-height: 1.35;
    border-radius: var(--radius-md);
    cursor: pointer;
}
.synced-choice[aria-selected='true'] {
    background-color: var(--muted);
}
.synced-forget {
    display: grid;
    width: 1.5rem;
    height: 1.5rem;
    place-items: center;
    color: var(--muted-foreground);
    border-radius: var(--radius-sm);
    cursor: pointer;
}
.synced-forget:hover {
    color: var(--destructive);
}
</style>
