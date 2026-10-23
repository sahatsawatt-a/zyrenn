<script setup lang="ts">
import { Copy, ScanText } from '@lucide/vue';
import { ref } from 'vue';
import { toast } from 'vue-sonner';
import { Button } from '@/components/ui/button';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import type { LabPick, ReadWord, TextResult } from '@/features/lab/api';
import { readText } from '@/features/lab/api';
import LabFile from '@/features/lab/components/LabFile.vue';
import { copyToClipboard } from '@/lib/utils';

// Tesseract, plainly: the words in a picture or a PDF, each boxed on the
// page by how sure it is -- and a PDF's own text beside what is read off it
defineProps<{ languages: Record<string, string> }>();

const document = ref<LabPick | null>(null);
const lang = ref('tha+eng');
const busy = ref(false);
const problem = ref<string | null>(null);
const result = ref<TextResult | null>(null);
const boxes = ref(true);
// The picture as it was chosen, for an image's boxes
const shownPicture = ref<string | null>(null);

const read = async () => {
    if (!document.value) {
        return;
    }

    busy.value = true;
    problem.value = null;

    try {
        result.value = await readText(document.value, lang.value);
        shownPicture.value = document.value.url;
    } catch (error) {
        problem.value = (error as Error).message;
        result.value = null;
    } finally {
        busy.value = false;
    }
};

// Sure (80+), unsure (50+), a guess
const tone = (word: ReadWord) =>
    word.conf >= 80 ? '#16a34a' : word.conf >= 50 ? '#d97706' : '#dc2626';

const copy = async (text: string) => {
    await copyToClipboard(text);
    toast.success('Copied the text.');
};
</script>

<template>
    <div class="flex flex-col gap-5">
        <p class="text-muted-foreground text-sm">
            Tesseract reads the words in a picture or a scanned page, on this
            machine. A PDF often holds its text already; for one, both are
            shown, side by side.
        </p>

        <div class="grid items-end gap-4 sm:grid-cols-[1fr_auto]">
            <LabFile
                v-model="document"
                label="A picture or a PDF"
                accept="image/*,application/pdf"
                :kinds="['image', 'pdf']"
            />
            <div class="flex flex-col gap-1.5">
                <p class="text-sm font-medium">Language</p>
                <Select v-model="lang">
                    <SelectTrigger class="w-full sm:w-44" aria-label="Language">
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem
                            v-for="(label, value) in languages"
                            :key="value"
                            :value="value"
                            >{{ label }}</SelectItem
                        >
                    </SelectContent>
                </Select>
            </div>
        </div>

        <div class="flex items-center gap-3">
            <Button
                :disabled="!document || busy"
                data-test="lab-read"
                @click="read"
            >
                <Spinner v-if="busy" />
                <ScanText v-else />
                Read it
            </Button>
            <p v-if="problem" class="text-destructive text-sm">{{ problem }}</p>
        </div>

        <template v-if="result">
            <div
                class="text-muted-foreground flex flex-wrap items-center gap-x-4 gap-y-2 text-xs"
            >
                <span v-if="result.kind === 'pdf'"
                    >{{ result.page_count }}
                    {{ result.page_count === 1 ? 'page' : 'pages'
                    }}{{
                        result.page_count > result.pages.length
                            ? `, the first ${result.pages.length} read`
                            : ''
                    }}</span
                >
                <span>Took {{ (result.ms / 1000).toFixed(1) }} s</span>
                <label class="flex items-center gap-2">
                    <Switch v-model="boxes" />
                    Box each word
                </label>
                <span v-if="boxes" class="flex items-center gap-3">
                    <span class="flex items-center gap-1"
                        ><i class="size-2.5 rounded-sm bg-[#16a34a]"></i
                        >sure</span
                    >
                    <span class="flex items-center gap-1"
                        ><i class="size-2.5 rounded-sm bg-[#d97706]"></i
                        >unsure</span
                    >
                    <span class="flex items-center gap-1"
                        ><i class="size-2.5 rounded-sm bg-[#dc2626]"></i>a
                        guess</span
                    >
                </span>
            </div>

            <section
                v-for="(page, at) in result.pages"
                :key="at"
                class="flex flex-col gap-3"
                data-test="lab-page"
            >
                <p v-if="result.kind === 'pdf'" class="text-sm font-medium">
                    Page {{ at + 1 }}
                </p>
                <div class="grid gap-4 lg:grid-cols-2">
                    <div class="relative min-w-0 self-start">
                        <img
                            :src="page.picture ?? shownPicture ?? ''"
                            alt=""
                            class="w-full rounded-xl border"
                        />
                        <svg
                            v-if="boxes"
                            class="absolute inset-0 size-full"
                            :viewBox="`0 0 ${page.width} ${page.height}`"
                            preserveAspectRatio="none"
                            data-test="lab-boxes"
                        >
                            <rect
                                v-for="(word, w) in page.words"
                                :key="w"
                                :x="word.box[0]"
                                :y="word.box[1]"
                                :width="word.box[2]"
                                :height="word.box[3]"
                                fill="none"
                                :stroke="tone(word)"
                                :stroke-width="Math.max(2, page.width / 500)"
                            >
                                <title>
                                    {{ word.text }} ({{
                                        Math.round(word.conf)
                                    }}%)
                                </title>
                            </rect>
                        </svg>
                    </div>

                    <div class="flex min-w-0 flex-col gap-3">
                        <div v-if="result.kind === 'pdf'" class="min-w-0">
                            <div class="mb-1 flex items-center justify-between">
                                <p class="text-sm font-medium">
                                    Held in the PDF
                                </p>
                                <Button
                                    v-if="page.embedded"
                                    variant="ghost"
                                    size="sm"
                                    @click="copy(page.embedded)"
                                >
                                    <Copy /> Copy
                                </Button>
                            </div>
                            <pre
                                class="bg-muted/40 max-h-72 overflow-auto rounded-xl border p-3 text-sm whitespace-pre-wrap"
                                data-test="lab-embedded"
                                >{{
                                    page.embedded ||
                                    'Nothing: this page is a picture of text, a scan.'
                                }}</pre>
                        </div>
                        <div class="min-w-0">
                            <div class="mb-1 flex items-center justify-between">
                                <p class="text-sm font-medium">
                                    Read by Tesseract<span
                                        v-if="page.confidence !== null"
                                        class="text-muted-foreground font-normal"
                                    >
                                        · {{ Math.round(page.confidence) }}%
                                        sure</span
                                    >
                                </p>
                                <Button
                                    v-if="page.text"
                                    variant="ghost"
                                    size="sm"
                                    @click="copy(page.text)"
                                >
                                    <Copy /> Copy
                                </Button>
                            </div>
                            <pre
                                class="bg-muted/40 max-h-96 overflow-auto rounded-xl border p-3 text-sm whitespace-pre-wrap"
                                data-test="lab-read-text"
                                >{{ page.text || 'No words found.' }}</pre>
                        </div>
                    </div>
                </div>
            </section>
        </template>
    </div>
</template>
