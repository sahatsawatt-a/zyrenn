<script setup lang="ts">
import { refDebounced } from '@vueuse/core';
import { ref, watch } from 'vue';
import SearchField from '@/components/common/SearchField.vue';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { search } from '@/routes/chats';

// A room's messages holding some words, newest first: one picked closes
// this and the room scrolls back to it (Show.vue's jumpTo).

type Found = { id: number; who: string; words: string; at: string | null };

const props = defineProps<{ room: string }>();
const open = defineModel<boolean>('open', { required: true });
const emit = defineEmits<{ jump: [id: number] }>();

const words = ref('');
const settled = refDebounced(words, 300);
const found = ref<Found[] | null>(null);
const searching = ref(false);
let asked = 0;

watch(settled, async (text) => {
    const question = text.trim();
    const mine = ++asked;

    if (!question) {
        found.value = null;

        return;
    }

    searching.value = true;

    try {
        const response = await fetch(
            search(props.room, { query: { q: question } }).url,
            { headers: { Accept: 'application/json' } },
        );
        const body = response.ok ? await response.json() : { found: [] };

        // Only the latest question's answer is shown
        if (mine === asked) {
            found.value = body.found;
        }
    } finally {
        if (mine === asked) {
            searching.value = false;
        }
    }
});

watch(open, (isOpen) => {
    if (!isOpen) {
        words.value = '';
        found.value = null;
    }
});

const when = (at: string | null) =>
    at
        ? new Date(at).toLocaleString(undefined, {
              dateStyle: 'medium',
              timeStyle: 'short',
          })
        : '';

function pick(id: number) {
    open.value = false;
    emit('jump', id);
}
</script>

<template>
    <Dialog v-model:open="open">
        <DialogContent class="sm:max-w-lg" data-test="chat-search">
            <DialogHeader>
                <DialogTitle>Search this chat</DialogTitle>
                <DialogDescription>
                    Its messages holding these words, newest first.
                </DialogDescription>
            </DialogHeader>
            <SearchField
                v-model="words"
                placeholder="Words to find"
                autofocus
                data-test="chat-search-words"
            />
            <div class="max-h-[50vh] overflow-y-auto">
                <p
                    v-if="searching && found === null"
                    class="text-muted-foreground py-4 text-center text-sm"
                >
                    Searching…
                </p>
                <p
                    v-else-if="found !== null && !found.length"
                    class="text-muted-foreground py-4 text-center text-sm"
                >
                    No message here holds that.
                </p>
                <ul v-else-if="found" class="divide-y">
                    <li v-for="one in found" :key="one.id">
                        <button
                            type="button"
                            class="hover:bg-muted/60 w-full rounded px-2 py-2 text-left"
                            data-test="chat-search-found"
                            @click="pick(one.id)"
                        >
                            <span class="flex items-baseline gap-2 text-xs">
                                <span class="font-medium">{{ one.who }}</span>
                                <span class="text-muted-foreground">{{
                                    when(one.at)
                                }}</span>
                            </span>
                            <span class="mt-0.5 line-clamp-2 block text-sm">{{
                                one.words
                            }}</span>
                        </button>
                    </li>
                </ul>
            </div>
        </DialogContent>
    </Dialog>
</template>
