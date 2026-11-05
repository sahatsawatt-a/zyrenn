<script setup lang="ts">
import { Link, router } from '@inertiajs/vue3';
import { ChevronRight, Search, X } from '@lucide/vue';
import { computed, ref } from 'vue';
import { guide } from '@/routes';
import { Input } from '@/components/ui/input';

// Finding a page of the Guide: search through every page's words, or the topics
// by what they are for. Beside the page on a wide screen, in a sheet on a phone.

type TopicRef = { slug: string; title: string };
type Topic = TopicRef & { section: string; parts: TopicRef[] };
export type SearchedPage = TopicRef & { in: string | null; words: string };

const props = defineProps<{
    topics: Topic[];
    at: string;
    home: string;
    search?: SearchedPage[];
}>();

const emit = defineEmits<{ go: [] }>();

const query = ref('');
const asked = ref(false);

/** Every page's words are only fetched once someone is about to search. */
const wantWords = () => {
    if (!asked.value && !props.search) {
        asked.value = true;
        router.reload({ only: ['search'] });
    }
};

const sections = computed(() => {
    const kept = new Map<string, Topic[]>();

    for (const topic of props.topics) {
        kept.set(topic.section, [...(kept.get(topic.section) ?? []), topic]);
    }

    return [...kept].map(([name, topics]) => ({ name, topics }));
});

/** Opened by hand, or holding the page being read. */
const opened = ref(new Set<string>());
const isOpen = (slug: string) => slug === props.home || opened.value.has(slug);

const toggle = (slug: string) => {
    const next = new Set(opened.value);

    if (!next.delete(slug)) {
        next.add(slug);
    }

    opened.value = next;
};

const words = computed(() =>
    query.value.toLowerCase().split(/\s+/).filter(Boolean),
);

const found = computed(() => {
    if (!words.value.length) {
        return [];
    }

    return (props.search ?? [])
        .map((page) => {
            const title = page.title.toLowerCase();
            const text = page.words.toLowerCase();

            if (
                !words.value.every((w) => title.includes(w) || text.includes(w))
            ) {
                return null;
            }

            const first = text.indexOf(words.value[0]);
            const from = Math.max(0, first - 40);

            return {
                ...page,
                // Named in the title comes before only mentioned in the words
                score: words.value.filter((w) => title.includes(w)).length,
                snippet:
                    first < 0
                        ? ''
                        : `${from ? '…' : ''}${page.words.slice(from, first + 80).trim()}…`,
            };
        })
        .filter((page) => page !== null)
        .sort((one, other) => other.score - one.score)
        .slice(0, 30);
});
</script>

<template>
    <div class="flex flex-col gap-3">
        <div class="relative">
            <Search
                class="text-muted-foreground absolute top-2.5 left-2.5 size-4"
            />
            <Input
                v-model="query"
                class="px-8"
                placeholder="Search the guide"
                aria-label="Search the guide"
                data-guide-search
                @focus="wantWords"
            />
            <button
                v-if="query"
                type="button"
                class="text-muted-foreground hover:text-foreground absolute top-2.5 right-2.5"
                aria-label="Clear the search"
                @click="query = ''"
            >
                <X class="size-4" />
            </button>
        </div>

        <!-- What was searched for -->
        <div v-if="words.length" class="flex flex-col gap-1" data-guide-found>
            <p v-if="!search" class="text-muted-foreground px-1 text-sm">
                Looking…
            </p>
            <p
                v-else-if="!found.length"
                class="text-muted-foreground px-1 text-sm"
            >
                Nothing in the guide says that. Try fewer words.
            </p>
            <Link
                v-for="page in found"
                :key="page.slug"
                :href="guide(page.slug)"
                class="hover:bg-accent/50 rounded-md px-2 py-1.5"
                data-guide-result
                @click="emit('go')"
            >
                <span class="block text-sm font-medium">{{ page.title }}</span>
                <span v-if="page.in" class="text-muted-foreground block text-xs"
                    >In {{ page.in }}</span
                >
                <span
                    v-if="page.snippet"
                    class="text-muted-foreground mt-0.5 line-clamp-2 block text-xs"
                    >{{ page.snippet }}</span
                >
            </Link>
        </div>

        <!-- The topics, by what they are for -->
        <nav
            v-else
            class="flex flex-col gap-4"
            aria-label="Topics"
            data-guide-topics
        >
            <section v-for="section in sections" :key="section.name">
                <h3
                    class="text-muted-foreground mb-1 px-2 text-xs font-medium tracking-wide uppercase"
                >
                    {{ section.name }}
                </h3>
                <template v-for="each in section.topics" :key="each.slug">
                    <div class="flex items-center">
                        <Link
                            :href="guide(each.slug)"
                            class="min-w-0 flex-1 rounded-md px-2 py-1.5 text-sm"
                            :class="
                                each.slug === at
                                    ? 'bg-accent text-accent-foreground font-medium'
                                    : each.slug === home
                                      ? 'text-foreground font-medium'
                                      : 'text-muted-foreground hover:bg-accent/50 hover:text-foreground'
                            "
                            :aria-current="
                                each.slug === at ? 'page' : undefined
                            "
                            @click="emit('go')"
                        >
                            {{ each.title }}
                        </Link>
                        <button
                            v-if="each.parts.length && each.slug !== home"
                            type="button"
                            class="text-muted-foreground hover:text-foreground rounded-md p-1.5"
                            :aria-label="`The parts of ${each.title}`"
                            :aria-expanded="isOpen(each.slug)"
                            @click="toggle(each.slug)"
                        >
                            <ChevronRight
                                class="size-4 transition-transform"
                                :class="isOpen(each.slug) ? 'rotate-90' : ''"
                            />
                        </button>
                    </div>
                    <div
                        v-if="each.parts.length && isOpen(each.slug)"
                        class="mb-1 ml-3 flex flex-col border-l pl-2"
                        data-guide-parts
                    >
                        <Link
                            v-for="part in each.parts"
                            :key="part.slug"
                            :href="guide(part.slug)"
                            class="rounded-md px-2 py-1 text-[13px]"
                            :class="
                                part.slug === at
                                    ? 'bg-accent text-accent-foreground font-medium'
                                    : 'text-muted-foreground hover:bg-accent/50 hover:text-foreground'
                            "
                            :aria-current="
                                part.slug === at ? 'page' : undefined
                            "
                            @click="emit('go')"
                        >
                            {{ part.title }}
                        </Link>
                    </div>
                </template>
            </section>
        </nav>
    </div>
</template>
