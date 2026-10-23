<script setup lang="ts">
import { Maximize2, Monitor, Smartphone, Type } from '@lucide/vue';
import { useResizeObserver, watchDebounced } from '@vueuse/core';
import { computed, ref, useTemplateRef } from 'vue';
import CodeEditor from '@/components/common/CodeEditor.vue';
import Tip from '@/components/common/Tip.vue';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogTitle,
} from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import {
    formulaNames,
    type Sample,
} from '@/features/workflow/composables/useTestData';
import { xsrfToken } from '@/lib/utils';
import { htmlPreview } from '@/routes/workflows';

// A step's HTML as it will look: worked out on the server as a run would,
// filled from the test data beside it, and drawn in a sandboxed frame --
// no script in it runs, and nothing in it can reach the page. Beside the
// settings, a small copy scaled down to fit; opened, the HTML and the page
// side by side at their real size, written in there too. As a computer's
// mail app shows it, a phone's, or as the plain words one without HTML has.

const props = defineProps<{
    workflow: string;
    html: string;
    samples: Sample[];
    editable?: boolean;
    label?: string;
}>();

const emit = defineEmits<{ update: [html: string] }>();

type Answer = {
    html: string | null;
    text: string | null;
    problems: { formula: string | null; problem: string }[];
};

// A computer's reading pane is as wide as there is room for, up to this;
// the small copy is drawn this wide and scaled down
const DESKTOP = 720;
const PHONE = 390;

const as = ref<'desktop' | 'phone' | 'text'>('desktop');
const answer = ref<Answer | null>(null);
const failed = ref(false);
const large = ref(false);
const wrap = ref(false);
// Opened on a narrow screen: the HTML and the page take turns
const largeTab = ref<'html' | 'page'>('page');

// What the test data gives each name a formula reads
const data = computed(() => {
    const steps: Record<string, unknown> = {};
    let trigger: unknown = null;
    let input: unknown = null;

    for (const sample of props.samples) {
        if (!sample.reached) {
            continue;
        }

        const key = sample.name.match(/^node\("(.+)"\)$/)?.[1];

        if (key) {
            steps[key] = sample.value;
        } else if (sample.name === 'trigger') {
            trigger = sample.value;
        } else if (sample.name === 'input') {
            input = sample.value;
        }
    }

    return { trigger, input, steps };
});

const noData = computed(() => !props.samples.some((one) => one.reached));

let asked = 0;

async function workOut() {
    const mine = ++asked;

    try {
        const response = await fetch(htmlPreview(props.workflow).url, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Accept: 'application/json',
                'X-Requested-With': 'XMLHttpRequest',
                'X-XSRF-TOKEN': xsrfToken(),
            },
            body: JSON.stringify({ html: props.html, ...data.value }),
        });

        // An answer to an older copy of it is no use
        if (mine !== asked) {
            return;
        }

        failed.value = !response.ok;
        const next: Answer | null = response.ok ? await response.json() : null;

        // A {{ still being written works nothing out: the page as it last
        // was stays on show, with what is wrong under it
        answer.value =
            next && next.html === null && answer.value?.html != null
                ? { ...answer.value, problems: next.problems }
                : next;
    } catch {
        if (mine === asked) {
            failed.value = true;
        }
    }
}

watchDebounced(() => [props.html, JSON.stringify(data.value)], workOut, {
    debounce: 400,
    immediate: true,
});

// --- the small copy, scaled to fit the settings ---
const SMALL_HEIGHT = 360;
const box = useTemplateRef<HTMLElement>('box');
const boxWidth = ref(360);
useResizeObserver(box, ([entry]) => (boxWidth.value = entry.contentRect.width));

const smallWidth = computed(() => (as.value === 'phone' ? PHONE : DESKTOP));
const scale = computed(() => Math.min(1, boxWidth.value / smallWidth.value));

// A formula as it is written in the template, braces and all
const asWritten = (formula: string) => ['{', '{ ', formula, ' }', '}'].join('');

const WAYS = [
    { key: 'desktop', label: 'Computer', icon: Monitor },
    { key: 'phone', label: 'Phone', icon: Smartphone },
    { key: 'text', label: 'Plain text', icon: Type },
] as const;

function open() {
    largeTab.value = 'page';
    large.value = true;
}
</script>

<template>
    <div class="grid grid-cols-1 gap-2" data-html-preview>
        <div class="flex items-center gap-1">
            <span class="text-muted-foreground mr-auto text-xs font-medium"
                >Preview</span
            >
            <Tip
                v-for="way in WAYS"
                :key="way.key"
                :text="`As on a ${way.label.toLowerCase()}`"
            >
                <button
                    type="button"
                    class="hover:bg-muted flex size-7 items-center justify-center rounded-md transition-colors"
                    :class="
                        as === way.key
                            ? 'bg-muted text-foreground'
                            : 'text-muted-foreground'
                    "
                    :aria-label="way.label"
                    :aria-pressed="as === way.key"
                    :data-html-preview-as="way.key"
                    @click="as = way.key"
                >
                    <component :is="way.icon" class="size-3.5" />
                </button>
            </Tip>
            <Tip text="Open it beside its HTML">
                <button
                    type="button"
                    class="text-muted-foreground hover:bg-muted flex size-7 items-center justify-center rounded-md transition-colors"
                    aria-label="Open it beside its HTML"
                    data-html-preview-large
                    @click="open"
                >
                    <Maximize2 class="size-3.5" />
                </button>
            </Tip>
        </div>

        <div
            ref="box"
            class="bg-muted/40 relative overflow-hidden rounded-md border"
            :style="{ height: `${SMALL_HEIGHT}px` }"
        >
            <pre
                v-if="as === 'text'"
                class="h-full overflow-auto p-3 text-xs leading-relaxed whitespace-pre-wrap"
                data-html-preview-text
                >{{ answer?.text ?? '' }}</pre>
            <template v-else-if="answer?.html != null">
                <iframe
                    :srcdoc="answer.html"
                    sandbox=""
                    title="Preview"
                    tabindex="-1"
                    class="pointer-events-none absolute top-0 left-1/2 origin-top border-0 bg-white"
                    :style="{
                        width: `${smallWidth}px`,
                        height: `${SMALL_HEIGHT / scale}px`,
                        transform: `translateX(-50%) scale(${scale})`,
                    }"
                    data-html-preview-frame
                />
                <!-- Too small to read: a click opens it at its real size -->
                <button
                    type="button"
                    class="absolute inset-0 cursor-zoom-in"
                    aria-label="Open it beside its HTML"
                    @click="open"
                />
            </template>
            <p v-else-if="failed" class="text-muted-foreground p-3 text-xs">
                The preview could not be made.
            </p>
        </div>

        <p v-if="noData" class="text-muted-foreground text-xs">
            Filled from a run's test data: run it once to see real values in it.
        </p>
        <ul
            v-if="answer?.problems.length"
            class="grid gap-1 text-xs text-amber-700 dark:text-amber-400"
            data-html-preview-problems
        >
            <li v-for="(one, at) in answer.problems.slice(0, 3)" :key="at">
                <code v-if="one.formula">{{ asWritten(one.formula) }}</code>
                {{ one.problem }}
            </li>
        </ul>

        <!-- Opened: the HTML and the page side by side, at their real size -->
        <Dialog v-model:open="large">
            <DialogContent
                class="flex h-[92dvh] w-[calc(100vw-2rem)] max-w-none flex-col gap-0 overflow-hidden p-0 sm:max-w-none lg:w-[min(96vw,1400px)]"
                data-html-preview-dialog
            >
                <div
                    class="flex flex-wrap items-center gap-2 border-b py-2.5 pr-12 pl-4"
                >
                    <div class="mr-auto min-w-0">
                        <DialogTitle class="text-sm">{{
                            label ?? 'HTML'
                        }}</DialogTitle>
                        <DialogDescription class="text-xs">
                            {{
                                noData
                                    ? 'Run it once to fill it with test data.'
                                    : 'Filled from the test data.'
                            }}
                        </DialogDescription>
                    </div>
                    <!-- On a narrow screen, one at a time -->
                    <div class="bg-muted flex rounded-md p-0.5 lg:hidden">
                        <button
                            v-for="[key, text] in [
                                ['html', 'HTML'],
                                ['page', 'Preview'],
                            ] as const"
                            :key="key"
                            type="button"
                            class="rounded px-2.5 py-1 text-xs font-medium"
                            :class="
                                largeTab === key
                                    ? 'bg-background shadow-sm'
                                    : 'text-muted-foreground'
                            "
                            @click="largeTab = key"
                        >
                            {{ text }}
                        </button>
                    </div>
                    <div class="bg-muted flex rounded-md p-0.5">
                        <button
                            v-for="way in WAYS"
                            :key="way.key"
                            type="button"
                            class="flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors"
                            :class="
                                as === way.key
                                    ? 'bg-background text-foreground shadow-sm'
                                    : 'text-muted-foreground'
                            "
                            :aria-pressed="as === way.key"
                            :data-html-preview-large-as="way.key"
                            @click="as = way.key"
                        >
                            <component :is="way.icon" class="size-3.5" />
                            <span class="hidden sm:inline">{{
                                way.label
                            }}</span>
                        </button>
                    </div>
                </div>

                <div
                    class="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]"
                >
                    <!-- The HTML -->
                    <div
                        class="min-h-0 flex-col border-r lg:flex"
                        :class="largeTab === 'html' ? 'flex' : 'hidden'"
                    >
                        <div
                            class="text-muted-foreground flex items-center gap-3 border-b px-3 py-1.5 text-xs"
                        >
                            <span class="mr-auto"
                                >Ctrl+F finds · Ctrl+Space offers names</span
                            >
                            <label class="flex items-center gap-1.5">
                                <Switch v-model="wrap" />
                                Wrap lines
                            </label>
                        </div>
                        <CodeEditor
                            :model-value="html"
                            language="html"
                            :label="label ?? 'HTML'"
                            :readonly="!editable"
                            :wrap="wrap"
                            :names="formulaNames(samples)"
                            height="fill"
                            class="rounded-none border-0"
                            data-html-preview-source
                            @update:model-value="emit('update', $event)"
                        />
                        <ul
                            v-if="answer?.problems.length"
                            class="grid max-h-28 gap-1 overflow-auto border-t px-4 py-2 text-xs text-amber-700 dark:text-amber-400"
                        >
                            <li v-for="(one, at) in answer.problems" :key="at">
                                <code v-if="one.formula">{{
                                    asWritten(one.formula)
                                }}</code>
                                {{ one.problem }}
                            </li>
                        </ul>
                    </div>

                    <!-- The page -->
                    <div
                        class="bg-muted/50 min-h-0 overflow-auto lg:block"
                        :class="largeTab === 'page' ? 'block' : 'hidden'"
                    >
                        <pre
                            v-if="as === 'text'"
                            class="bg-background mx-auto my-6 max-w-2xl rounded-lg border p-6 text-sm leading-relaxed whitespace-pre-wrap shadow-sm"
                            >{{ answer?.text ?? '' }}</pre>
                        <div
                            v-else-if="answer?.html != null"
                            class="flex h-full justify-center p-4 sm:p-6"
                        >
                            <iframe
                                :srcdoc="answer.html"
                                sandbox=""
                                title="Preview"
                                class="h-full border-0 bg-white shadow-sm"
                                :class="
                                    as === 'phone'
                                        ? 'max-h-[844px] rounded-[2rem] border-8 border-neutral-900'
                                        : 'rounded-lg'
                                "
                                :style="{
                                    width:
                                        as === 'phone'
                                            ? `${PHONE + 16}px`
                                            : 'min(100%, 900px)',
                                    maxWidth: '100%',
                                }"
                                data-html-preview-large-frame
                            />
                        </div>
                    </div>
                </div>
            </DialogContent>
        </Dialog>
    </div>
</template>
