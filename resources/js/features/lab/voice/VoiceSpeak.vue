<script setup lang="ts">
import { AudioLines } from '@lucide/vue';
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { Button } from '@/components/ui/button';
import {
    Select,
    SelectContent,
    SelectGroup,
    SelectItem,
    SelectLabel,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import type { Engine, VoiceSummary } from '@/features/lab/voice/api';
import { speak } from '@/features/lab/voice/api';

// Text-to-speech tried plainly (#83): any words, by any engine, in any of its
// voices or one of one's own -- Thai, English, or both in one sentence.
const props = defineProps<{ engines: Engine[]; voices: VoiceSummary[] }>();

const LANGS = {
    mixed: 'Thai and English',
    th: 'Thai',
    en: 'English only',
} as const;
const SAMPLES = {
    mixed: 'วันนี้ผมจะเปิด Drive แล้วกด Transcribe ให้ดูครับ',
    th: 'สวัสดีครับ วันนี้อากาศดีมาก เหมาะกับการออกไปเดินเล่นที่สวนสาธารณะ',
    en: 'Open the Drive, then press Transcribe to see the words appear.',
};

const lang = ref<keyof typeof LANGS>('mixed');
const engineKey = ref(props.engines[0]?.key ?? '');
const engine = computed(() =>
    props.engines.find((e) => e.key === engineKey.value),
);
const voice = ref('');
const speed = ref(1);
const text = ref(SAMPLES.mixed);
const busy = ref(false);
const problem = ref<string | null>(null);
const heard = ref<{ url: string; ms: number; seconds: number } | null>(null);

// An engine that speaks the language; a voice of the engine
const usable = computed(() =>
    props.engines.filter((e) => e.langs.includes(lang.value)),
);
watch(
    usable,
    (list) => {
        if (!list.some((e) => e.key === engineKey.value)) {
            engineKey.value = list[0]?.key ?? '';
        }
    },
    { immediate: true },
);
const mine = computed(() => props.voices.filter((v) => v.speaks));
watch(
    [engine, mine],
    () => {
        const e = engine.value;

        if (!e) {
            return;
        }

        const ok = e.copies
            ? mine.value.some((v) => v.ref_id === voice.value)
            : e.voices.includes(voice.value);

        if (!ok) {
            voice.value = e.copies
                ? (mine.value[0]?.ref_id ?? '')
                : (e.voices[0] ?? '');
        }
    },
    { immediate: true },
);
watch(lang, (next, before) => {
    if (text.value === SAMPLES[before]) {
        text.value = SAMPLES[next];
    }
});

const letGo = () => {
    if (heard.value) {
        URL.revokeObjectURL(heard.value.url);
    }
};
onBeforeUnmount(letGo);

const say = async () => {
    busy.value = true;
    problem.value = null;

    try {
        const got = await speak({
            text: text.value,
            engine: engineKey.value,
            voice: voice.value,
            lang: lang.value,
            speed: speed.value,
        });
        letGo();
        heard.value = got;
    } catch (error) {
        problem.value = (error as Error).message;
    } finally {
        busy.value = false;
    }
};
</script>

<template>
    <section class="flex flex-col gap-4" data-test="voice-speak">
        <div class="grid gap-3 sm:grid-cols-3">
            <div class="flex flex-col gap-1.5">
                <p class="text-sm font-medium">Language</p>
                <Select v-model="lang">
                    <SelectTrigger aria-label="Language"
                        ><SelectValue
                    /></SelectTrigger>
                    <SelectContent>
                        <SelectItem
                            v-for="(label, key) in LANGS"
                            :key="key"
                            :value="key"
                            >{{ label }}</SelectItem
                        >
                    </SelectContent>
                </Select>
            </div>
            <div class="flex flex-col gap-1.5">
                <p class="text-sm font-medium">Engine</p>
                <Select v-model="engineKey">
                    <SelectTrigger aria-label="Engine"
                        ><SelectValue
                    /></SelectTrigger>
                    <SelectContent>
                        <SelectItem
                            v-for="e in usable"
                            :key="e.key"
                            :value="e.key"
                            >{{ e.name }}</SelectItem
                        >
                    </SelectContent>
                </Select>
            </div>
            <div class="flex flex-col gap-1.5">
                <p class="text-sm font-medium">Voice</p>
                <Select
                    v-model="voice"
                    :disabled="engine?.copies && !mine.length"
                >
                    <SelectTrigger aria-label="Voice"
                        ><SelectValue placeholder="Record a voice first"
                    /></SelectTrigger>
                    <SelectContent>
                        <SelectGroup v-if="engine?.copies">
                            <SelectLabel>Your voices</SelectLabel>
                            <SelectItem
                                v-for="v in mine"
                                :key="v.ref_id"
                                :value="v.ref_id"
                                >{{ v.name
                                }}{{
                                    v.picked
                                        ? ` · learnt (${v.picked})`
                                        : ' · copied'
                                }}</SelectItem
                            >
                        </SelectGroup>
                        <template v-else>
                            <SelectItem
                                v-for="v in engine?.voices ?? []"
                                :key="v"
                                :value="v"
                                >{{ v }}</SelectItem
                            >
                        </template>
                    </SelectContent>
                </Select>
            </div>
        </div>
        <p v-if="engine" class="text-muted-foreground text-xs">
            {{ engine.about }}
        </p>

        <textarea
            v-model="text"
            rows="3"
            maxlength="2000"
            aria-label="What to say"
            class="bg-background dark:bg-input/30 border-input w-full rounded-md border px-3 py-2.5 text-sm leading-relaxed"
            data-test="voice-text"
        />

        <div class="flex flex-wrap items-center gap-3">
            <Button
                :disabled="
                    !text.trim() ||
                    !engineKey ||
                    (engine?.copies && !voice) ||
                    busy
                "
                data-test="voice-say"
                @click="say"
            >
                <Spinner v-if="busy" />
                <AudioLines v-else />
                Say it
            </Button>
            <label
                class="text-muted-foreground flex items-center gap-2 text-xs"
            >
                Speed
                <input
                    v-model.number="speed"
                    type="range"
                    min="0.6"
                    max="1.4"
                    step="0.1"
                    class="w-24"
                    aria-label="Speed"
                />
                <span class="tabular-nums">{{ speed.toFixed(1) }}×</span>
            </label>
            <p v-if="problem" class="text-destructive text-sm">{{ problem }}</p>
        </div>

        <div v-if="heard" class="flex flex-col gap-1">
            <audio :src="heard.url" controls autoplay class="w-full" />
            <p class="text-muted-foreground text-xs tabular-nums">
                {{ heard.seconds.toFixed(1) }} s of speech, made in
                {{ (heard.ms / 1000).toFixed(1) }} s
            </p>
        </div>
    </section>
</template>
