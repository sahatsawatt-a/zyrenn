<script lang="ts">
export type PdfPage = {
    paper: 'a4' | 'a3' | 'a5' | 'letter' | 'legal';
    landscape: boolean;
    margin: 'narrow' | 'normal' | 'wide';
};
</script>

<script setup lang="ts">
import TicketPick from '@/features/tickets/components/TicketPick.vue';

// The paper a note prints on: NotePdf::PAPERS and NotePdf::MARGINS.
const page = defineModel<PdfPage>({ required: true });

const PAPERS = [
    { value: 'a4', label: 'A4' },
    { value: 'a3', label: 'A3' },
    { value: 'a5', label: 'A5' },
    { value: 'letter', label: 'Letter' },
    { value: 'legal', label: 'Legal' },
];

const WAYS = [
    { value: 'upright', label: 'Upright' },
    { value: 'sideways', label: 'Sideways' },
];

const MARGINS = [
    { value: 'narrow', label: 'Narrow margins' },
    { value: 'normal', label: 'Normal margins' },
    { value: 'wide', label: 'Wide margins' },
];
</script>

<template>
    <div class="flex flex-wrap items-center gap-1.5" data-test="note-pdf-page">
        <TicketPick
            compact
            label="Paper"
            data-test="note-pdf-paper"
            :model-value="page.paper"
            :options="PAPERS"
            @update:model-value="
                page = { ...page, paper: $event as PdfPage['paper'] }
            "
        />
        <TicketPick
            compact
            label="Which way round"
            data-test="note-pdf-way"
            :model-value="page.landscape ? 'sideways' : 'upright'"
            :options="WAYS"
            @update:model-value="
                page = { ...page, landscape: $event === 'sideways' }
            "
        />
        <TicketPick
            compact
            label="Margins"
            data-test="note-pdf-margin"
            :model-value="page.margin"
            :options="MARGINS"
            @update:model-value="
                page = { ...page, margin: $event as PdfPage['margin'] }
            "
        />
    </div>
</template>
