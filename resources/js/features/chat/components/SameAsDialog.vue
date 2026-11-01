<script setup lang="ts">
import { router } from '@inertiajs/vue3';
import { MessageCircle, UserRound } from '@lucide/vue';
import { SERVICES } from '@/features/chat/desk';
import { candidates, join } from '@/routes/chats/contact';
import SearchPickDialog from './SearchPickDialog.vue';

// Another of the project's chats with customers that is the same person as
// this one, chosen by its name or theirs: their chats then show each other,
// and share what is noted about them.

const open = defineModel<boolean>('open', { required: true });

const props = defineProps<{ room: string; name: string }>();

type Candidate = {
    ref_id: string;
    title: string;
    service: string | null;
    contact: string | null;
};

async function find(query: string): Promise<Candidate[]> {
    const response = await fetch(
        candidates(props.room, { query: query ? { q: query } : {} }).url,
        {
            headers: {
                Accept: 'application/json',
                'X-Requested-With': 'XMLHttpRequest',
            },
        },
    );

    if (!response.ok) {
        throw new Error('not loaded');
    }

    return (await response.json()).rooms;
}

function pick(other: Candidate) {
    router.post(
        join(props.room).url,
        { room: other.ref_id },
        {
            preserveScroll: true,
            only: ['room'],
            onSuccess: () => (open.value = false),
        },
    );
}

/** Where the chat is, and who with when that isn't its name. */
const about = (other: Candidate) =>
    [
        other.service ? (SERVICES[other.service] ?? other.service) : null,
        other.contact && other.contact !== other.title ? other.contact : null,
    ]
        .filter(Boolean)
        .join(' · ');
</script>

<template>
    <SearchPickDialog
        v-model:open="open"
        title="The same person as…"
        :find="find"
        failed="Couldn’t load the project's chats."
        :empty="{
            icon: UserRound,
            noMatch: 'No chat matches.',
            none: 'No other chat with a customer yet.',
        }"
        height="h-72"
        search-test="same-search"
        data-chat-same
    >
        <template #description>
            {{ name }}'s chats then show each other, and share what is noted
            about them.
        </template>
        <template #default="{ item: other }">
            <button
                type="button"
                class="hover:bg-muted flex w-full items-center gap-3 rounded-lg p-2 text-left"
                data-test="same-candidate"
                @click="pick(other)"
            >
                <span
                    class="bg-muted text-muted-foreground flex size-9 shrink-0 items-center justify-center rounded-full"
                >
                    <MessageCircle class="size-4" />
                </span>
                <span class="min-w-0 flex-1">
                    <span class="block truncate text-sm">{{
                        other.title
                    }}</span>
                    <span
                        class="text-muted-foreground block truncate text-xs"
                        >{{ about(other) }}</span
                    >
                </span>
            </button>
        </template>
    </SearchPickDialog>
</template>
