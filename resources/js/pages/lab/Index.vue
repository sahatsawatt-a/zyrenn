<script setup lang="ts">
import { Head, router } from '@inertiajs/vue3';
import {
    AudioLines,
    FileText,
    FlaskConical,
    Image,
    MicVocal,
    Hand,
    ScanEye,
    ScanText,
} from '@lucide/vue';
import { ref, watch } from 'vue';
import EmptyState from '@/components/common/EmptyState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import SegmentTabs from '@/components/common/SegmentTabs.vue';
import LabDocuments from '@/features/lab/components/LabDocuments.vue';
import LabHands from '@/features/lab/components/LabHands.vue';
import LabLive from '@/features/lab/components/LabLive.vue';
import LabPictures from '@/features/lab/components/LabPictures.vue';
import LabSpeech from '@/features/lab/components/LabSpeech.vue';
import LabText from '@/features/lab/components/LabText.vue';
import LabVoice from '@/features/lab/components/LabVoice.vue';
import { index } from '@/routes/lab';

type Tab =
    | 'pictures'
    | 'speech'
    | 'text'
    | 'documents'
    | 'voice'
    | 'live'
    | 'hands';

const props = defineProps<{
    tab: Tab;
    // Which models this machine has
    on: Record<Tab, boolean>;
    languages: Record<string, string>;
}>();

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
        value: 'voice' as const,
        label: 'Voice',
        icon: MicVocal,
        test: 'lab-tab-voice',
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
];

// What to load on a machine without it (Live runs in the browser, so is always there)
const OVERLAY: Record<
    Exclude<Tab, 'live' | 'hands'>,
    { name: string; file: string; env: string }
> = {
    pictures: {
        name: 'The picture model (DINOv2)',
        file: 'docker-compose.dino.yml',
        env: 'DINO_URL',
    },
    speech: {
        name: 'Speech-to-text (Whisper)',
        file: 'docker-compose.whisper.yml',
        env: 'WHISPER_URL',
    },
    text: {
        name: 'The text reader (Tesseract)',
        file: 'docker-compose.ocr.yml',
        env: 'OCR_URL',
    },
    documents: {
        name: 'The document reader',
        file: 'docker-compose.layout.yml',
        env: 'LAYOUT_URL',
    },
    voice: {
        name: 'Text-to-speech',
        file: 'docker-compose.tts.yml',
        env: 'TTS_URL',
    },
};
</script>

<template>
    <Head title="Lab" />

    <div class="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 p-4 md:p-6">
        <PageHeader
            :icon="FlaskConical"
            title="Lab"
            description="Try the models on this machine, plainly. Nothing you give them is kept."
        />

        <SegmentTabs
            v-model="tab"
            :options="TABS"
            label="Model"
            class="self-start"
        />

        <EmptyState
            v-if="tab !== 'live' && tab !== 'hands' && !on[tab]"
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
        <LabLive v-else-if="tab === 'live'" />
        <LabHands v-else-if="tab === 'hands'" />
        <LabVoice v-else />
    </div>
</template>
