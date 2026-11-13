<script setup lang="ts">
import { Search } from '@lucide/vue';
import { computed, onMounted, ref, useTemplateRef } from 'vue';
import Tip from '@/components/common/Tip.vue';
import type { Emoji, EmojiKind } from './emoji';
import { findEmoji, loadEmoji, recentEmoji, rememberEmoji } from './emoji';

// Emoji to choose from: the ones used lately first, then every kind, or found
// by a word -- in English or Thai. A message's picker and a callout's use the
// same one.

const emit = defineEmits<{ pick: [emoji: string] }>();

const RECENT = 'Lately';

const kinds = ref<EmojiKind[]>([]);
onMounted(async () => {
    kinds.value = await loadEmoji();
});

// The ones chosen lately, the last first
const recent = recentEmoji();

const kind = ref(recent.value.length ? RECENT : 'Faces');
const query = ref('');

const tabs = computed(() => [
    ...(recent.value.length ? [{ tab: '🕘', name: RECENT }] : []),
    ...kinds.value,
]);

const byEmoji = computed(
    () =>
        new Map(
            kinds.value.flatMap((one) =>
                one.emoji.map((emoji) => [emoji[0], emoji] as const),
            ),
        ),
);

const searching = computed(() => query.value.trim() !== '');
const found = computed(() => findEmoji(kinds.value, query.value));

const shown = computed<Emoji[]>(() => {
    if (searching.value) {
        return found.value;
    }

    if (kind.value === RECENT) {
        return recent.value.map(
            (emoji) => byEmoji.value.get(emoji) ?? [emoji, '', '', ''],
        );
    }

    return (
        (kinds.value.find((one) => one.name === kind.value) ?? kinds.value[0])
            ?.emoji ?? []
    );
});

function pick(emoji: string) {
    rememberEmoji(emoji);
    emit('pick', emoji);
}

// Enter takes the first one found
function first() {
    if (found.value.length) {
        pick(found.value[0][0]);
    }
}

// Ready to type into where there's a keyboard; on a phone the keyboard would
// cover the emoji
const box = useTemplateRef('box');
onMounted(() => {
    if (window.matchMedia('(pointer: fine)').matches) {
        box.value?.focus({ preventScroll: true });
    }
});
</script>

<template>
    <label class="relative mb-1.5 block">
        <Search
            class="text-muted-foreground pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2"
        />
        <input
            ref="box"
            v-model="query"
            type="search"
            placeholder="Find an emoji"
            aria-label="Find an emoji"
            class="border-input focus-visible:ring-ring/50 placeholder:text-muted-foreground h-8 w-full rounded-md border bg-transparent pr-2 pl-7 text-sm outline-none focus-visible:ring-2"
            data-emoji-search
            @keydown.enter.prevent="first"
        />
    </label>
    <div
        v-if="!searching"
        class="mb-1.5 flex gap-0.5 border-b pb-1.5"
        role="tablist"
    >
        <Tip v-for="one in tabs" :key="one.name" :text="one.name">
            <button
                type="button"
                role="tab"
                class="flex h-7 min-w-0 flex-1 items-center justify-center rounded-md text-base leading-none transition-colors"
                :class="
                    kind === one.name
                        ? 'bg-muted'
                        : 'opacity-60 hover:opacity-100'
                "
                :aria-selected="kind === one.name"
                :aria-label="one.name"
                @click="kind = one.name"
            >
                {{ one.tab }}
            </button>
        </Tip>
    </div>
    <div
        class="grid max-h-52 grid-cols-8 content-start gap-0.5 overflow-y-auto"
        role="tabpanel"
        :aria-label="searching ? 'Found' : kind"
    >
        <button
            v-for="[emoji, name] in shown"
            :key="emoji"
            type="button"
            class="hover:bg-muted flex aspect-square items-center justify-center rounded-md text-xl leading-none"
            :aria-label="name || emoji"
            :data-emoji="emoji"
            @click="pick(emoji)"
        >
            {{ emoji }}
        </button>
        <p
            v-if="searching && !shown.length"
            class="text-muted-foreground col-span-8 py-6 text-center text-sm"
        >
            No emoji called that
        </p>
    </div>
</template>
