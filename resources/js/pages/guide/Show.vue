<script setup lang="ts">
import { usePage } from '@inertiajs/vue3';
import { Head, Link } from '@inertiajs/vue3';
import {
    ArrowLeft,
    ArrowRight,
    BookOpen,
    ListTree,
    MousePointerClick,
} from '@lucide/vue';
import { useMediaQuery } from '@vueuse/core';
import type { JSONContent } from '@tiptap/vue-3';
import { computed, ref } from 'vue';
import PageHeader from '@/components/common/PageHeader.vue';
import { Button } from '@/components/ui/button';
import {
    Sheet,
    SheetContent,
    SheetDescription,
    SheetHeader,
    SheetTitle,
} from '@/components/ui/sheet';
import { play } from '@/features/browser/tour';
import { toursFor } from '@/features/browser/tours';
import TiptapEditor from '@/features/notes/components/TiptapEditor.vue';
import GuideNav from '@/features/guide/GuideNav.vue';
import type { SearchedPage } from '@/features/guide/GuideNav.vue';
import { guide } from '@/routes';

// How the app is used: the topics by section with a search down the side (in a
// sheet on a phone), and the one being read, with its headings to jump to. A topic is a Markdown file in resources/guide,
// and its parts the files in a folder beside it, listed under it.
// Where there is a tour for it, "Show me" does it in the app, with a cursor
// to follow (features/browser/tours.ts).

type TopicRef = { slug: string; title: string };

const props = defineProps<{
    // A topic can go deeper in parts of its own ("notes/math")
    topics: (TopicRef & { section: string; parts: TopicRef[] })[];
    // and a part says which topic it is in
    topic: TopicRef & { doc: JSONContent; in: TopicRef | null };
    // Every page's words: only sent once someone goes to search
    search?: SearchedPage[];
}>();

const wide = useMediaQuery('(min-width: 900px)');
const contents = ref(false);

// The topic being read, or the one the part being read is in, and its parts
const home = computed(() => props.topic.in?.slug ?? props.topic.slug);
const parts = computed(
    () => props.topics.find(({ slug }) => slug === home.value)?.parts ?? [],
);

// Read in order, each topic and then its parts
const reading = computed(() =>
    props.topics.flatMap(({ parts, ...topic }) => [topic, ...parts]),
);
const at = computed(() =>
    reading.value.findIndex(({ slug }) => slug === props.topic.slug),
);
const before = computed(() => reading.value[at.value - 1] ?? null);
const after = computed(() => reading.value[at.value + 1] ?? null);
const page = usePage();
const tours = computed(() =>
    toursFor(props.topic.slug).filter(
        (tour) => !tour.inProject || page.props.projects.length,
    ),
);

// The page's own headings, to jump to on a long one
const headings = computed(() =>
    (props.topic.doc.content ?? [])
        .filter((node) => node.type === 'heading' && node.attrs?.level === 2)
        .map((node) =>
            (node.content ?? []).map((part) => part.text ?? '').join(''),
        ),
);

const article = ref<HTMLElement | null>(null);

const jumpTo = (at: number) =>
    article.value
        ?.querySelectorAll('.tiptap h2')
        [at]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
</script>

<template>
    <Head :title="`${topic.title} · Guide`" />

    <div class="mx-auto flex w-full max-w-6xl flex-col gap-6 p-4 md:p-6">
        <PageHeader
            :icon="BookOpen"
            title="Guide"
            description="How each part of the app works."
        />

        <div class="flex flex-col gap-4 min-[900px]:flex-row min-[900px]:gap-8">
            <!-- Beside the page on a wide screen -->
            <aside
                v-if="wide"
                class="sticky top-4 max-h-[calc(100dvh-2rem)] w-64 shrink-0 self-start overflow-y-auto pr-1"
            >
                <GuideNav
                    :topics="topics"
                    :at="topic.slug"
                    :home="home"
                    :search="search"
                />
            </aside>

            <!-- In a sheet on a phone or a small tablet -->
            <template v-else>
                <Button
                    variant="outline"
                    class="w-full justify-start"
                    data-guide-contents
                    @click="contents = true"
                >
                    <ListTree />
                    Contents and search
                </Button>
                <Sheet v-model:open="contents">
                    <SheetContent side="left" class="w-80 max-w-[85vw]">
                        <SheetHeader>
                            <SheetTitle>Guide</SheetTitle>
                            <SheetDescription class="sr-only">
                                Search the guide, or pick a topic.
                            </SheetDescription>
                        </SheetHeader>
                        <div class="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
                            <GuideNav
                                :topics="topics"
                                :at="topic.slug"
                                :home="home"
                                :search="search"
                                @go="contents = false"
                            />
                        </div>
                    </SheetContent>
                </Sheet>
            </template>

            <article ref="article" class="min-w-0 flex-1" data-guide-topic>
                <Link
                    v-if="topic.in"
                    :href="guide(topic.in.slug)"
                    class="text-muted-foreground hover:text-foreground mb-1 inline-block text-sm"
                >
                    {{ topic.in.title }}
                </Link>
                <h2 class="mb-4 text-2xl font-semibold tracking-tight">
                    {{ topic.title }}
                </h2>
                <ul
                    v-if="tours.length"
                    class="mb-6 flex flex-col gap-2"
                    data-guide-tours
                >
                    <li
                        v-for="tour in tours"
                        :key="tour.id"
                        class="flex flex-wrap items-center gap-x-3 gap-y-1"
                    >
                        <Button
                            variant="outline"
                            size="sm"
                            :data-test="`tour-play-${tour.id}`"
                            @click="play(tour)"
                        >
                            <MousePointerClick />
                            Show me: {{ tour.title }}
                        </Button>
                        <span class="text-muted-foreground text-xs">{{
                            tour.makes ? `Makes ${tour.makes}` : tour.about
                        }}</span>
                    </li>
                </ul>
                <nav
                    v-if="headings.length >= 3"
                    class="bg-muted/40 mb-6 rounded-lg border p-3"
                    aria-label="On this page"
                    data-guide-headings
                >
                    <h3 class="text-muted-foreground mb-1 text-xs font-medium">
                        On this page
                    </h3>
                    <ul class="grid gap-x-4 gap-y-0.5 sm:grid-cols-2">
                        <li v-for="(heading, at) in headings" :key="at">
                            <button
                                type="button"
                                class="hover:text-primary py-0.5 text-left text-sm"
                                @click="jumpTo(at)"
                            >
                                {{ heading }}
                            </button>
                        </li>
                    </ul>
                </nav>
                <!-- The same reading surface as a chat answer: a note, only read -->
                <TiptapEditor
                    :key="topic.slug"
                    :content="topic.doc"
                    :editable="false"
                    wide
                    class="chat-answer min-h-0! pt-0!"
                />

                <section
                    v-if="!topic.in && parts.length"
                    class="mt-8"
                    data-guide-deeper
                >
                    <h3 class="mb-2 text-sm font-medium">Go deeper</h3>
                    <ul class="grid gap-1 sm:grid-cols-2">
                        <li v-for="part in parts" :key="part.slug">
                            <Link
                                :href="guide(part.slug)"
                                class="hover:bg-accent/50 flex items-center gap-2 rounded-md px-2 py-1.5 text-sm"
                            >
                                <ArrowRight
                                    class="text-muted-foreground size-3.5"
                                />
                                {{ part.title }}
                            </Link>
                        </li>
                    </ul>
                </section>

                <div class="mt-10 flex justify-between gap-4 border-t pt-4">
                    <Link
                        v-if="before"
                        :href="guide(before.slug)"
                        class="text-muted-foreground hover:text-foreground flex items-center gap-2 text-sm"
                    >
                        <ArrowLeft class="size-4" />
                        {{ before.title }}
                    </Link>
                    <span v-else />
                    <Link
                        v-if="after"
                        :href="guide(after.slug)"
                        class="text-muted-foreground hover:text-foreground flex items-center gap-2 text-sm"
                    >
                        {{ after.title }}
                        <ArrowRight class="size-4" />
                    </Link>
                </div>
            </article>
        </div>
    </div>
</template>
