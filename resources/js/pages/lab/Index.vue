<script setup lang="ts">
import { Head, router } from '@inertiajs/vue3';
import {
    AudioLines,
    Clapperboard,
    FileSearch,
    FileText,
    FlaskConical,
    Image,
    MicVocal,
    MonitorDown,
    Hand,
    ScanEye,
    ScanText,
} from '@lucide/vue';
import { defineAsyncComponent, ref, watch } from 'vue';
import EmptyState from '@/components/common/EmptyState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import SegmentTabs from '@/components/common/SegmentTabs.vue';
import LabDocuments from '@/features/lab/components/LabDocuments.vue';
import LabPdf from '@/features/lab/components/LabPdf.vue';
import LabPictures from '@/features/lab/components/LabPictures.vue';
import LabSpeech from '@/features/lab/components/LabSpeech.vue';
import LabText from '@/features/lab/components/LabText.vue';
import LabVideos from '@/features/lab/components/LabVideos.vue';
import LabVoice from '@/features/lab/components/LabVoice.vue';
import { index } from '@/routes/lab';

type Tab =
    | 'pictures'
    | 'speech'
    | 'text'
    | 'documents'
    | 'pdf'
    | 'voice'
    | 'videos'
    | 'live'
    | 'hands'
    | 'animation';

const props = defineProps<{
    tab: Tab;
    // Which models this machine has
    on: Record<Tab, boolean>;
    languages: Record<string, string>;
}>();

// The camera's tabs and the moving person bring 3D, hand tracking and the
// circuits with them: each fetched when its tab is opened
const LabAnimation = defineAsyncComponent(
    () => import('@/features/lab/components/LabAnimation.vue'),
);
const LabHands = defineAsyncComponent(
    () => import('@/features/lab/components/LabHands.vue'),
);
const LabLive = defineAsyncComponent(
    () => import('@/features/lab/components/LabLive.vue'),
);

const tab = ref<Tab>(props.tab);

// The tab is kept in the address, so a reload or a link opens it
watch(tab, (next) =>
    router.replace({
        url: index.url({ query: { tab: next } }),
        preserveState: true,
        preserveScroll: true,
    }),
);

const TABS = [
    {
        value: 'pictures' as const,
        label: 'Pictures',
        icon: Image,
        test: 'lab-tab-pictures',
    },
    {
        value: 'speech' as const,
        label: 'Speech',
        icon: AudioLines,
        test: 'lab-tab-speech',
    },
    {
        value: 'text' as const,
        label: 'Text',
        icon: ScanText,
        test: 'lab-tab-text',
    },
    {
        value: 'documents' as const,
        label: 'Documents',
        icon: FileText,
        test: 'lab-tab-documents',
    },
    {
        value: 'pdf' as const,
        label: 'PDF',
        icon: FileSearch,
        test: 'lab-tab-pdf',
    },
    {
        value: 'voice' as const,
        label: 'Voice',
        icon: MicVocal,
        test: 'lab-tab-voice',
    },
    {
        value: 'videos' as const,
        label: 'Videos',
        icon: MonitorDown,
        test: 'lab-tab-videos',
    },
    {
        value: 'live' as const,
        label: 'Live',
        icon: ScanEye,
        test: 'lab-tab-live',
    },
    {
        value: 'hands' as const,
        label: 'Hands',
        icon: Hand,
        test: 'lab-tab-hands',
    },
    {
        value: 'animation' as const,
        label: 'Animation',
        icon: Clapperboard,
        test: 'lab-tab-animation',
    },
];

// What to load on a machine without it (Live runs in the browser, so is always there)
const OVERLAY: Record<
    Exclude<Tab, 'live' | 'hands' | 'animation'>,
    { name: string; file: string; env: string }
> = {
    pictures: {
        name: 'The picture model (DINOv2)',
        file: 'docker/dino/compose.yml',
        env: 'DINO_URL',
    },
    speech: {
        name: 'Speech-to-text (Whisper)',
        file: 'docker/whisper/compose.yml',
        env: 'WHISPER_URL',
    },
    text: {
        name: 'The text reader (Tesseract)',
        file: 'docker/ocr/compose.yml',
        env: 'OCR_URL',
    },
    documents: {
        name: 'The document reader',
        file: 'docker/layout/compose.yml',
        env: 'LAYOUT_URL',
    },
    pdf: {
        name: 'The PDF reader (the text reader service)',
        file: 'docker/ocr/compose.yml',
        env: 'OCR_URL',
    },
    voice: {
        name: 'Text-to-speech',
        file: 'docker/tts/compose.yml',
        env: 'TTS_URL',
    },
    videos: {
        name: 'The video downloader',
        file: 'docker/video/compose.yml',
        env: 'VIDEO_URL',
    },
};
</script>

<template>
    <Head title="Lab" />

    <div
        class="mx-auto flex w-full max-w-5xl min-w-0 flex-1 flex-col gap-6 p-4 md:p-6"
    >
        <PageHeader
            :icon="FlaskConical"
            title="Lab"
            description="Try the models on this machine, plainly. Nothing you give them is kept, except videos you download."
        />

        <SegmentTabs
            v-model="tab"
            :options="TABS"
            label="Model"
            class="max-w-full self-start"
        />

        <EmptyState
            v-if="
                tab !== 'live' &&
                tab !== 'hands' &&
                tab !== 'animation' &&
                !on[tab]
            "
            :icon="FlaskConical"
            :title="`${OVERLAY[tab].name} isn’t set up on this machine`"
        >
            <p class="text-muted-foreground max-w-md text-sm">
                Add {{ OVERLAY[tab].file }} to COMPOSE_FILE and set
                {{ OVERLAY[tab].env }} in .env, then start it.
            </p>
        </EmptyState>

        <LabPictures v-else-if="tab === 'pictures'" />
        <LabSpeech v-else-if="tab === 'speech'" />
        <LabText v-else-if="tab === 'text'" :languages="languages" />
        <LabDocuments v-else-if="tab === 'documents'" />
        <LabPdf v-else-if="tab === 'pdf'" />
        <LabLive v-else-if="tab === 'live'" />
        <LabVideos v-else-if="tab === 'videos'" />
        <LabHands v-else-if="tab === 'hands'" />
        <LabAnimation v-else-if="tab === 'animation'" />
        <LabVoice v-else />
    </div>
</template>
