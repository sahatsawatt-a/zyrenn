<script setup lang="ts">
import { Head } from '@inertiajs/vue3';
import { onMounted } from 'vue';
import {
    blobOf,
    drawPage,
    pdfOfPages,
    scaleFor,
} from '@/components/graphic/designRender';
import type { Page, Size } from '@/lib/graphic/designs';

// A design's pages made into a file for the renderer
// (App\Support\Graphic\GraphicRender) and nothing else: one page as a
// picture, or the pages as a PDF, drawn as the design editor draws them. The
// file is written on the page's root (data-run-done) for the browser to take
// back.
const props = defineProps<{
    /** Their pictures by links this page may follow. */
    pages: Page[];
    size: Size;
    format: 'png' | 'jpg' | 'pdf';
    /** The longest side drawn, in pixels. */
    side: number;
}>();

const dataUrl = (blob: Blob) =>
    new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = () => reject(new Error('It couldn’t be read back.'));
        reader.readAsDataURL(blob);
    });

const made = async () => {
    const scale = scaleFor(props.size, props.side);

    return props.format === 'pdf'
        ? pdfOfPages(props.pages, props.size, scale)
        : blobOf(
              await drawPage(props.pages[0], props.size, scale),
              props.format === 'png' ? 'image/png' : 'image/jpeg',
          );
};

onMounted(async () => {
    const said = await made()
        .then(dataUrl)
        .then((file) => ({ file }))
        .catch((error: Error) => ({ error: error.message }));
    document.documentElement.dataset.runDone = JSON.stringify(said);
});
</script>

<template>
    <Head title="Design" />
</template>
