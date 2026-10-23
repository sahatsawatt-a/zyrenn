<script setup lang="ts">
import { computed, ref } from 'vue';
import Tip from '@/components/common/Tip.vue';
import { Spinner } from '@/components/ui/spinner';
import type { DocResult } from '@/features/lab/api';
import DocPicture from '@/features/lab/documents/DocPicture.vue';
import DocTable from '@/features/lab/documents/DocTable.vue';
import { MEASURES, percent, seconds } from '@/features/lab/documents/kinds';

// One method's reading of a page (#86): where it found things, drawn on the
// page; the words it read; the Markdown it wrote, tables as tables -- and for
// a test page, how it scored against the right answer
const props = defineProps<{
    title: string;
    about?: string;
    result: DocResult | null;
    picture: string;
    busy?: boolean;
    // The right answer's card: no scores, no time
    answer?: boolean;
}>();

type View = 'boxes' | 'words' | 'markdown';
const view = ref<View>('boxes');
const views = computed(() =>
    (
        [
            ['boxes', 'Regions', !!props.result?.regions?.length],
            ['words', 'Words', !!props.result?.text],
            ['markdown', 'Markdown', !!props.result?.markdown],
        ] as const
    ).filter(([, , has]) => has),
);
const shown = computed<View>(() =>
    views.value.some(([v]) => v === view.value)
        ? view.value
        : (views.value[0]?.[0] ?? 'words'),
);

const scores = computed(() =>
    MEASURES.map((m) => ({
        ...m,
        value: props.result?.scores?.[m.key],
    })).filter((m) => m.value !== null && m.value !== undefined),
);

// Markdown as blocks: headings, tables (drawn by DocTable), a figure's place,
// and the rest as plain lines -- nothing a model wrote goes in as HTML
type Block =
    | { kind: 'heading'; text: string }
    | { kind: 'table'; html: string }
    | { kind: 'figure'; text: string }
    | { kind: 'text'; text: string };
const blocks = computed<Block[]>(() => {
    const md = props.result?.markdown ?? '';
    const out: Block[] = [];
    const parts = md.split(
        /(<table[\s\S]*?<\/table>|<figure>[\s\S]*?<\/figure>)/,
    );

    for (const part of parts) {
        if (part.startsWith('<table')) {
            out.push({ kind: 'table', html: part });
        } else if (part.startsWith('<figure>')) {
            out.push({
                kind: 'figure',
                text: part.replace(/<\/?figure>/g, '').trim(),
            });
        } else {
            for (const para of part.split(/\n{2,}/)) {
                const text = para
                    .replace(/<[^>]+>/g, ' ')
                    .replace(/[ \t]+/g, ' ')
                    .trim();

                if (!text) {
                    continue;
                }

                out.push(
                    /^#{1,6}\s/.test(text)
                        ? { kind: 'heading', text: text.replace(/^#+\s*/, '') }
                        : { kind: 'text', text },
                );
            }
        }
    }

    return out;
});
</script>

<template>
    <article
        class="bg-card flex min-w-0 flex-col gap-3 rounded-lg border p-3"
        data-test="doc-result"
    >
        <header class="flex flex-wrap items-baseline justify-between gap-2">
            <Tip :text="about ?? ''">
                <h3 class="text-sm font-semibold">{{ title }}</h3>
            </Tip>
            <span
                v-if="!answer && result?.ms !== undefined"
                class="text-muted-foreground text-xs tabular-nums"
                >{{ seconds(result.ms) }}</span
            >
        </header>

        <div
            v-if="busy"
            class="text-muted-foreground flex items-center gap-2 py-8 text-sm"
        >
            <Spinner /> Reading…
        </div>
        <p v-else-if="!result" class="text-muted-foreground text-sm">
            Not run on this page.
        </p>
        <p
            v-else-if="result.error"
            class="text-destructive text-sm break-words"
        >
            {{ result.error }}
        </p>
        <template v-else>
            <div v-if="scores.length" class="flex flex-wrap gap-1.5">
                <Tip v-for="m in scores" :key="m.key" :text="m.about">
                    <span
                        class="bg-muted rounded px-1.5 py-0.5 text-xs tabular-nums"
                        >{{ m.label }}
                        {{
                            m.key === 'order'
                                ? (m.value as number).toFixed(2)
                                : percent(m.value)
                        }}</span
                    >
                </Tip>
            </div>

            <div
                v-if="views.length > 1"
                class="flex gap-1 text-xs"
                role="tablist"
            >
                <button
                    v-for="[v, label] in views"
                    :key="v"
                    type="button"
                    role="tab"
                    :aria-selected="shown === v"
                    class="rounded px-2 py-1"
                    :class="
                        shown === v
                            ? 'bg-primary text-primary-foreground'
                            : 'bg-muted text-muted-foreground'
                    "
                    @click="view = v"
                >
                    {{ label }}
                </button>
            </div>

            <DocPicture
                v-if="shown === 'boxes'"
                :src="result.picture ?? picture"
                :regions="result.regions ?? []"
                :width="result.width"
                :height="result.height"
                numbers
            />
            <pre
                v-else-if="shown === 'words'"
                class="bg-muted/50 max-h-96 overflow-auto rounded p-2 text-xs whitespace-pre-wrap"
                >{{ result.text }}</pre>
            <div
                v-else
                class="flex max-h-96 flex-col gap-2 overflow-auto text-sm"
            >
                <template v-for="(b, i) in blocks" :key="i">
                    <p v-if="b.kind === 'heading'" class="font-semibold">
                        {{ b.text }}
                    </p>
                    <DocTable v-else-if="b.kind === 'table'" :html="b.html" />
                    <p
                        v-else-if="b.kind === 'figure'"
                        class="text-muted-foreground border-l-2 pl-2 text-xs italic"
                    >
                        Figure{{ b.text ? `: ${b.text}` : '' }}
                    </p>
                    <p v-else class="whitespace-pre-wrap">{{ b.text }}</p>
                </template>
            </div>

            <p v-if="result.notes" class="text-muted-foreground text-xs">
                {{ result.notes }}
            </p>
        </template>
    </article>
</template>
