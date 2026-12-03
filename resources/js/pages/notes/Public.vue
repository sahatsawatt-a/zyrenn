<script setup lang="ts">
import { Head, Link } from '@inertiajs/vue3';
import type { Content } from '@tiptap/vue-3';
import { onBeforeUnmount, useTemplateRef } from 'vue';
import AppLogoIcon from '@/components/app/AppLogoIcon.vue';
import TiptapEditor from '@/features/notes/components/TiptapEditor.vue';
import { useReadingPlace } from '@/features/notes/composables/useReadingPlace';
import { knowPictures } from '@/features/notes/lib/notePictures';
import type { PictureSizes } from '@/features/notes/lib/notePictures';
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
    // How large its pictures are, to leave them their room
    pictures?: PictureSizes;
}>();

// Set before the note is drawn: its blocks look here as they are made
publicNote.value = props.token;
knowPictures(props.pictures);

// Opened again where this reader read it to
const editorRef = useTemplateRef('editorRef');
useReadingPlace(
    () => `shared:${props.token}`,
    () =>
        (editorRef.value?.$el as HTMLElement | undefined)?.querySelector?.(
            '.ProseMirror',
        ) ?? null,
);
onBeforeUnmount(() => (publicNote.value = null));

const editedOn = new Date(props.note.updated_at).toLocaleDateString(undefined, {
    dateStyle: 'long',
});
</script>

<template>
    <Head :title="note.title || 'Untitled'">
        <meta name="robots" content="noindex, nofollow" />
    </Head>

    <div class="public-note bg-background min-h-svh" data-test="public-note">
        <header class="mx-4 flex items-center gap-2 border-b py-3 sm:mx-8">
            <Link
                :href="home()"
                class="flex items-center gap-2 text-sm font-medium"
            >
                <AppLogoIcon class="size-5" />
                ZyrenN
            </Link>
            <span
                class="text-muted-foreground bg-muted ml-auto rounded-full px-2.5 py-0.5 text-xs"
            >
                Read only
            </span>
        </header>

        <div
            class="mx-auto w-full px-4 pt-6 sm:px-10"
            :class="note.is_wide ? 'max-w-none' : 'max-w-[800px]'"
        >
            <h1
                class="text-[1.75rem] leading-tight font-bold tracking-tight break-words sm:text-4xl"
                data-test="public-note-title"
            >
                {{ note.title || 'Untitled' }}
            </h1>
            <p class="text-muted-foreground mt-1.5 text-xs sm:text-sm">
                Edited {{ editedOn }}
            </p>
        </div>

        <TiptapEditor
            ref="editorRef"
            :content="note.content"
            :wide="note.is_wide"
            :editable="false"
            class="min-h-0! pt-2! pb-16"
        />
    </div>
</template>

<style>
/* Read through its link: nothing to edit, so the block's own toolbar ("Quiz")
   has nothing to offer */
.public-note .quiz-toolbar {
    display: none;
}

/* On a phone: one edge for the title, the words and the blocks, headings
   that fit on a line or two, and quizzes and reveals that give their room to
   the words */
@media (max-width: 640px) {
    .public-note .editor-surface {
        padding: 8px 16px 48px !important;
    }

    .public-note .tiptap h2 {
        margin: 1.75rem 0 0.75rem;
        font-size: 1.375rem;
        line-height: 1.3;
    }

    .public-note .tiptap h3 {
        font-size: 1.125rem;
        line-height: 1.35;
    }

    .public-note .tiptap div[data-type='callout'] {
        gap: 0.5rem;
        padding: 0.75rem 0.875rem !important;
    }

    .public-note .tiptap div[data-type='callout'] .callout-content {
        font-size: 14.5px;
    }

    .public-note .quiz-head {
        padding: 0.625rem 0.75rem;
    }

    /* Its words say how far along it is; the bar would push them onto a
       line of their own */
    .public-note .quiz-meter {
        display: none;
    }

    .public-note .quiz-question {
        padding: 0.875rem 0.75rem;
    }

    .public-note .quiz-asked {
        grid-template-columns: 1.375rem minmax(0, 1fr);
        gap: 0.5rem;
        font-size: 15px;
        line-height: 1.5;
    }

    .public-note .quiz-number {
        width: 1.375rem;
        height: 1.375rem;
    }

    .public-note .quiz-option {
        padding: 0.5rem 0.625rem;
    }

    .public-note .reveal-body {
        padding: 0 0.75rem 0.5rem;
    }
}
</style>
