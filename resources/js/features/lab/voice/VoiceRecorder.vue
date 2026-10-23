<script setup lang="ts">
import { Check, Mic, RotateCcw, SkipForward, Square } from '@lucide/vue';
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import type { SentenceLang, VoiceDetail } from '@/features/lab/voice/api';
import { recordTake } from '@/features/lab/voice/api';

// One sentence at a time (#87): shown, recorded from the microphone, heard
// back, then kept -- sent to be checked -- or said again.
const props = defineProps<{
    voice: VoiceDetail;
    // A sentence to say again, in place of the next one
    again?: { n: number; lang: string; text: string } | null;
    // Only sentences of this language; any when left out
    lang?: SentenceLang | null;
}>();
const emit = defineEmits<{ kept: []; skip: [n: number] }>();

const sentence = computed(
    () =>
        props.again ??
        (props.lang ? props.voice.next_in[props.lang] : props.voice.next),
);
const LANG = { th: 'Thai', en: 'English', mixed: 'Thai and English' };
const NONE_LEFT = { th: 'Thai', en: 'English', mixed: 'mixed' };

const recording = ref(false);
const seconds = ref(0);
const take = ref<{ blob: Blob; url: string } | null>(null);
const sending = ref(false);
const problem = ref<string | null>(null);
let recorder: MediaRecorder | null = null;
let stream: MediaStream | null = null;
let timer: number | null = null;

const letGo = () => {
    if (take.value) {
        URL.revokeObjectURL(take.value.url);
        take.value = null;
    }
};
const stopMic = () => {
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;

    if (timer !== null) {
        window.clearInterval(timer);
        timer = null;
    }
};
onBeforeUnmount(() => {
    stopMic();
    letGo();
});
watch(sentence, () => {
    letGo();
    problem.value = null;
});

const start = async () => {
    problem.value = null;
    letGo();

    try {
        // Raw, as said: the browser's clean-up would teach the voice its artefacts
        stream = await navigator.mediaDevices.getUserMedia({
            audio: {
                echoCancellation: false,
                noiseSuppression: false,
                autoGainControl: false,
            },
        });
    } catch {
        problem.value =
            'The microphone isn’t allowed here. Allow it in the browser’s address bar, then try again.';

        return;
    }

    const chunks: Blob[] = [];
    recorder = new MediaRecorder(stream);
    recorder.ondataavailable = (e) => chunks.push(e.data);
    recorder.onstop = () => {
        const blob = new Blob(chunks, {
            type: recorder?.mimeType || 'audio/webm',
        });
        take.value = { blob, url: URL.createObjectURL(blob) };
        stopMic();
    };
    recorder.start();
    recording.value = true;
    seconds.value = 0;
    timer = window.setInterval(() => {
        seconds.value += 1;

        // A sentence takes under 15 s; past 20 it is let go of
        if (seconds.value >= 20) {
            stop();
        }
    }, 1000);
};

const stop = () => {
    recording.value = false;
    recorder?.stop();
};

const keep = async () => {
    if (!take.value || !sentence.value) {
        return;
    }

    sending.value = true;
    problem.value = null;

    try {
        await recordTake(props.voice.ref_id, sentence.value.n, take.value.blob);
        letGo();
        emit('kept');
    } catch (error) {
        problem.value = (error as Error).message;
    } finally {
        sending.value = false;
    }
};
</script>

<template>
    <div
        v-if="sentence"
        class="bg-muted/40 flex flex-col gap-3 rounded-lg border p-4"
        data-test="voice-recorder"
    >
        <p class="text-muted-foreground text-xs">
            Sentence {{ sentence.n }} ·
            {{ LANG[sentence.lang as keyof typeof LANG]
            }}{{ again ? ' · said again' : '' }}
        </p>
        <p class="text-lg leading-relaxed" data-test="voice-sentence">
            {{ sentence.text }}
        </p>

        <div class="flex flex-wrap items-center gap-2">
            <Button
                v-if="!recording"
                :variant="take ? 'outline' : 'default'"
                data-test="voice-record"
                @click="start"
            >
                <Mic v-if="!take" />
                <RotateCcw v-else />
                {{ take ? 'Again' : 'Record' }}
            </Button>
            <Button
                v-else
                variant="destructive"
                data-test="voice-stop"
                @click="stop"
            >
                <Square />
                Stop · {{ seconds }} s
            </Button>
            <Button
                v-if="take && !recording"
                :disabled="sending"
                data-test="voice-keep"
                @click="keep"
            >
                <Spinner v-if="sending" />
                <Check v-else />
                Keep it
            </Button>
            <Button
                v-if="!take && !recording && !again"
                variant="ghost"
                size="sm"
                @click="emit('skip', sentence.n)"
            >
                <SkipForward />
                Skip this one
            </Button>
        </div>
        <audio
            v-if="take && !recording"
            :src="take.url"
            controls
            class="w-full"
        />
        <p v-if="problem" class="text-destructive text-sm">{{ problem }}</p>
        <p class="text-muted-foreground text-xs">
            A quiet room, the same microphone each time, a hand’s width away.
            Read it as you’d say it.
        </p>
    </div>
    <p v-else class="text-muted-foreground text-sm" data-test="voice-none-left">
        <template v-if="lang"
            >Every {{ NONE_LEFT[lang] }} sentence is recorded. Choose another
            kind, or say any again from the list below.</template
        >
        <template v-else
            >Every sentence is recorded. Say any again from the list
            below.</template
        >
    </p>
</template>
