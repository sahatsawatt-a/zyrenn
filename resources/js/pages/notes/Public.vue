<script setup lang="ts">
import { Head, Link } from '@inertiajs/vue3';
import type { Content } from '@tiptap/vue-3';
import { onBeforeUnmount } from 'vue';
import AppLogoIcon from '@/components/app/AppLogoIcon.vue';
import TiptapEditor from '@/features/notes/components/TiptapEditor.vue';
import { publicNote } from '@/features/notes/lib/publicNote';
import { home } from '@/routes';

// A note read through its public link, by anyone who has it: read only, and
// nothing round it but where it is from. Its quizzes, reveals, graphs and
// diagrams work as they do in the app -- each reader's own tries, kept in
// their browser -- while what is its owner's alone (a board, a table, a
// map) is said, not shown (CodeBlockNode).
const props = defineProps<{
    note: {
        title: string;
        content: Content;
        is_wide: boolean;
        updated_at: string;
    };
    token: string;
}>();

// Set before the note is drawn: its blocks look here as they are made
publicNote.value = props.token;
onBeforeUnmount(() => (publicNote.value = null));

const editedOn = new Date(props.note.updated_at).toLocaleDateString(undefined, {
    dateStyle: 'long',
});
</script>

<template>
    <Head :title="note.title || 'Untitled'">
        <meta name="robots" content="noindex, nofollow" />
    </Head>

    <div class="bg-background min-h-svh" data-test="public-note">
        <header class="mx-3 flex items-center gap-2 border-b py-3 sm:mx-8">
            <Link
                :href="home()"
                class="flex items-center gap-2 text-sm font-medium"
            >
                <AppLogoIcon class="size-5" />
                ZyrenN
            </Link>
            <span class="text-muted-foreground ml-auto text-xs">
                Shared to read · edited {{ editedOn }}
            </span>
        </header>

        <div
            class="mx-auto w-full px-4 pt-6 sm:px-10"
            :class="note.is_wide ? 'max-w-none' : 'max-w-[800px]'"
        >
            <h1
                class="text-3xl font-bold tracking-tight break-words sm:text-4xl"
                data-test="public-note-title"
            >
                {{ note.title || 'Untitled' }}
            </h1>
        </div>

        <TiptapEditor
            :content="note.content"
            :wide="note.is_wide"
            :editable="false"
            class="min-h-0! pt-2! pb-16"
        />
    </div>
</template>
