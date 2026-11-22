<script setup lang="ts">
import { Copy, FileText } from '@lucide/vue';
import { computed, ref } from 'vue';
import { toast } from 'vue-sonner';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import PdfContent from '@/features/drive/components/PdfContent.vue';
import type { LabPick, PdfRead } from '@/features/lab/api';
import { readPdf } from '@/features/lab/api';
import LabFile from '@/features/lab/components/LabFile.vue';
import { copyToClipboard } from '@/lib/utils';

// A digital PDF taken apart as the Drive does it (#77): each page's own text,
// what a page is when it has none, and the pictures it holds. No OCR yet --
// this is where reading scans will be tried beside it. Nothing is kept.
const document = ref<LabPick | null>(null);
const busy = ref(false);
const problem = ref<string | null>(null);
const result = ref<PdfRead | null>(null);
const tab = ref<'text' | 'pictures'>('text');

async function read(): Promise<void> {
    if (!document.value) return;

    busy.value = true;
    problem.value = null;
    result.value = null;

    try {
        result.value = await readPdf(document.value);
        tab.value = 'text';
    } catch (error) {
        problem.value = (error as Error).message;
    } finally {
        busy.value = false;
    }
}

const KIND: Record<string, string> = {
    digital: 'Digital',
    mixed: 'Digital, with some scanned pages',
    scanned: 'Scanned: no text of its own',
    empty: 'No pages with anything on them',
};

const about = computed(() => {
    if (!result.value) return null;

    const pages = result.value.pages;
    const count = (kind: string) => pages.filter((p) => p.kind === kind).length;
    const bits = [
        result.value.kind ? KIND[result.value.kind] : null,
        `${pages.length} page${pages.length === 1 ? '' : 's'}`,
        count('scan') ? `${count('scan')} scanned` : null,
        count('ocr-layer')
            ? `${count('ocr-layer')} with an old OCR layer`
            : null,
        `${result.value.pictures.length} picture${result.value.pictures.length === 1 ? '' : 's'}`,
        result.value.ms < 1000
            ? `${result.value.ms} ms`
            : `${(result.value.ms / 1000).toFixed(1)} s`,
    ];

    return bits.filter(Boolean).join(' · ');
});

const allText = computed(() =>
    (result.value?.pages ?? [])
        .map((page) => page.text)
        .filter(Boolean)
        .join('\n\n'),
);

async function copyAll(): Promise<void> {
    await copyToClipboard(allText.value);
    toast.success('Copied the text');
}
</script>

<template>
    <div class="flex flex-col gap-5">
        <p class="text-muted-foreground text-sm">
            Takes a digital PDF apart as the Drive does: each page's own words,
            which pages are scans, and every picture inside. Scans aren't read
            yet.
        </p>

        <div class="flex flex-wrap items-end gap-3">
            <LabFile
                v-model="document"
                label="A PDF"
                accept="application/pdf"
                :kinds="['pdf']"
                class="min-w-0 flex-1"
            />
            <Button
                :disabled="!document || busy"
                data-test="lab-pdf-read"
                @click="read"
            >
                <Spinner v-if="busy" />
                <FileText v-else />
                Take it apart
            </Button>
        </div>

        <p
            v-if="problem"
            class="text-destructive text-sm"
            data-test="lab-pdf-problem"
        >
            {{ problem }}
        </p>

        <div
            v-if="result"
            class="flex max-h-[75dvh] min-h-0 flex-col gap-3"
            data-test="lab-pdf-result"
        >
            <div class="flex flex-wrap items-center justify-between gap-2">
                <p
                    class="text-muted-foreground text-sm"
                    data-test="lab-pdf-about"
                >
                    {{ about }}
                </p>
                <Button
                    v-if="tab === 'text' && allText"
                    variant="ghost"
                    size="sm"
                    @click="copyAll"
                >
                    <Copy /> Copy the text
                </Button>
            </div>
            <PdfContent
                v-model:tab="tab"
                :pages="result.pages"
                :pictures="result.pictures"
            />
        </div>
    </div>
</template>
