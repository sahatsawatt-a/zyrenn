<script setup lang="ts">
import { router } from '@inertiajs/vue3';
import { Copy, FileText, FolderInput, RotateCcw } from '@lucide/vue';
import { useIntervalFn } from '@vueuse/core';
import { computed, ref, watch } from 'vue';
import { toast } from 'vue-sonner';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Spinner } from '@/components/ui/spinner';
import PdfContent from '@/features/drive/components/PdfContent.vue';
import type { DriveFile, PdfExtract } from '@/lib/drive';
import {
    extractPdf,
    keepPdfPictures,
    pdfExtract,
    pdfPicture,
} from '@/lib/drive';
import { canChange } from '@/lib/projects';
import { copyToClipboard } from '@/lib/utils';

// A digital PDF's own text, page by page, and the pictures it holds (#77).
// Nothing is read by OCR: a page that is a scan is said to be one.
const open = defineModel<boolean>('open', { required: true });
const props = defineProps<{ file: DriveFile }>();

const pdf = ref<PdfExtract | null>(null);
const on = ref(true);
const loaded = ref(false);
const tab = ref<'text' | 'pictures'>('text');
const keeping = ref(false);
const editable = canChange();

const going = computed(
    () => pdf.value?.state === 'waiting' || pdf.value?.state === 'working',
);

async function load(): Promise<void> {
    try {
        const got = await pdfExtract(props.file.ref_id);
        pdf.value = got.pdf;
        on.value = got.on;
    } catch (error) {
        toast.error((error as Error).message);
    } finally {
        loaded.value = true;
    }
}

// Asked again each second while it works
const { pause, resume } = useIntervalFn(load, 1000, { immediate: false });
watch(going, (now) => (now ? resume() : pause()));
watch(open, (now) => now && load(), { immediate: true });

async function again(): Promise<void> {
    try {
        pdf.value = await extractPdf(props.file.ref_id);
    } catch (error) {
        toast.error((error as Error).message);
    }
}

const KIND: Record<string, string> = {
    digital: 'Digital',
    mixed: 'Digital, with some scanned pages',
    scanned: 'Scanned: no text of its own',
    empty: 'No pages with anything on them',
};

const about = computed(() => {
    if (!pdf.value || pdf.value.state !== 'done') return null;

    const bits = [
        pdf.value.kind ? KIND[pdf.value.kind] : null,
        pdf.value.page_count
            ? `${pdf.value.page_count} page${pdf.value.page_count === 1 ? '' : 's'}`
            : null,
        `${pdf.value.pictures.length} picture${pdf.value.pictures.length === 1 ? '' : 's'}`,
    ];

    return bits.filter(Boolean).join(' · ');
});

const allText = computed(() =>
    (pdf.value?.pages ?? [])
        .map((page) => page.text)
        .filter(Boolean)
        .join('\n\n'),
);

async function copyAll(): Promise<void> {
    await copyToClipboard(allText.value);
    toast.success('Copied the text');
}

async function keep(): Promise<void> {
    keeping.value = true;

    try {
        const kept = await keepPdfPictures(props.file.ref_id);
        toast.success(
            `${kept.count} picture${kept.count === 1 ? '' : 's'} saved in “${kept.folder.name}”`,
        );
        router.reload({ only: ['files', 'folders'] });
    } catch (error) {
        toast.error((error as Error).message);
    } finally {
        keeping.value = false;
    }
}

// Its pictures, each where the page fetches it from
const pictures = computed(() =>
    (pdf.value?.pictures ?? []).map((picture, n) => ({
        ...picture,
        url: pdfPicture(props.file.ref_id, n),
    })),
);
</script>

<template>
    <Dialog v-model:open="open">
        <DialogContent
            class="flex max-h-[90dvh] flex-col sm:max-w-3xl"
            data-test="pdf-dialog"
        >
            <DialogHeader>
                <DialogTitle class="truncate pr-6">{{ file.name }}</DialogTitle>
                <DialogDescription data-test="pdf-about">
                    <template v-if="about">{{ about }}</template>
                    <template v-else-if="going">
                        Taking out its text and pictures…
                    </template>
                    <template v-else-if="pdf?.state === 'failed'">
                        It couldn’t be read.
                    </template>
                    <template v-else
                        >Its text and the pictures it holds.</template
                    >
                </DialogDescription>
            </DialogHeader>

            <div
                v-if="!loaded || going"
                class="text-muted-foreground flex items-center justify-center gap-2 py-16 text-sm"
            >
                <Spinner />
                {{ loaded ? 'Reading…' : 'Loading…' }}
            </div>

            <div
                v-else-if="!pdf || pdf.state === 'failed'"
                class="flex flex-col items-center gap-3 py-12 text-center text-sm"
            >
                <p
                    v-if="pdf?.error"
                    class="text-destructive"
                    data-test="pdf-error"
                >
                    {{ pdf.error }}
                </p>
                <p v-else-if="!on" class="text-muted-foreground">
                    Reading PDFs isn’t set up on this machine.
                </p>
                <p v-else class="text-muted-foreground">Not read yet.</p>
                <Button
                    v-if="on && editable"
                    data-test="pdf-start"
                    @click="again"
                >
                    <FileText /> Take out its text and pictures
                </Button>
            </div>

            <PdfContent
                v-else
                v-model:tab="tab"
                :pages="pdf.pages"
                :pictures="pictures"
            />

            <DialogFooter
                v-if="pdf?.state === 'done'"
                class="flex-row flex-wrap gap-2 sm:justify-between"
            >
                <Button
                    v-if="editable"
                    variant="ghost"
                    size="sm"
                    data-test="pdf-again"
                    @click="again"
                >
                    <RotateCcw /> Read again
                </Button>
                <div class="flex flex-wrap gap-2">
                    <Button
                        v-if="tab === 'text' && allText"
                        variant="outline"
                        size="sm"
                        data-test="pdf-copy"
                        @click="copyAll"
                    >
                        <Copy /> Copy the text
                    </Button>
                    <Button
                        v-if="
                            tab === 'pictures' &&
                            pdf.pictures.length &&
                            editable
                        "
                        variant="outline"
                        size="sm"
                        :disabled="keeping"
                        data-test="pdf-keep"
                        @click="keep"
                    >
                        <Spinner v-if="keeping" />
                        <FolderInput v-else />
                        Save the pictures to the Drive
                    </Button>
                </div>
            </DialogFooter>
        </DialogContent>
    </Dialog>
</template>
