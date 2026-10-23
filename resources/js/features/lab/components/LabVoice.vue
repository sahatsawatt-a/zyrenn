<script setup lang="ts">
import { GraduationCap, Play, Plus, Square, Trash2 } from '@lucide/vue';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import type {
    SentenceLang,
    Take,
    VoiceDetail,
    VoiceTab,
} from '@/features/lab/voice/api';
import {
    changeVoice,
    forgetTake,
    newVoice,
    speak,
    stopTraining,
    trainNow,
    voiceDetail,
    voiceTab,
} from '@/features/lab/voice/api';
import VoiceRecorder from '@/features/lab/voice/VoiceRecorder.vue';
import VoiceSpeak from '@/features/lab/voice/VoiceSpeak.vue';

// Voice (#83, #87): text-to-speech tried plainly, and a voice of one's own --
// record sentences, have each checked, let it learn a night at a time, listen
// to where it got to, and pick what it speaks with. One's voices are one's own.
const tab = ref<VoiceTab | null>(null);
const problem = ref<string | null>(null);
const chosen = ref('');
const voice = ref<VoiceDetail | null>(null);
const again = ref<Take | null>(null);
const skippedAfter = ref(0);

const load = async () => {
    try {
        tab.value = await voiceTab();
        chosen.value ||= tab.value.voices[0]?.ref_id ?? '';
    } catch (error) {
        problem.value = (error as Error).message;
    }
};
onMounted(load);

const refresh = async () => {
    if (chosen.value) {
        voice.value = await voiceDetail(chosen.value, skippedAfter.value);
    }
};
watch(chosen, () => {
    skippedAfter.value = 0;
    again.value = null;
    refresh();
});

// While a recording is being checked or the voice is learning, ask again now and then
let timer: number | null = null;
const busy = computed(
    () =>
        voice.value?.takes.some((t) => t.state === 'checking') ||
        voice.value?.progress?.running,
);
watch(busy, (now) => {
    if (now && timer === null) {
        timer = window.setInterval(refresh, 4000);
    } else if (!now && timer !== null) {
        window.clearInterval(timer);
        timer = null;
    }
});
onBeforeUnmount(() => timer !== null && window.clearInterval(timer));

// --- A new voice -------------------------------------------------------------------------------
const naming = ref(false);
const name = ref('My voice');
const make = async () => {
    const made = await newVoice(name.value.trim() || 'My voice');
    naming.value = false;
    await load();
    chosen.value = made.ref_id;
};

// --- Recording ---------------------------------------------------------------------------------
const kept = async () => {
    again.value = null;
    await refresh();
    await load();
};
const skip = async (n: number) => {
    skippedAfter.value = n;
    await refresh();
};
// Which sentences come up to record: any, or Thai, mixed or English only -- kept for next time
const KINDS: { value: SentenceLang | null; label: string }[] = [
    { value: null, label: 'Any' },
    { value: 'th', label: 'Thai' },
    { value: 'mixed', label: 'Mixed' },
    { value: 'en', label: 'English' },
];
const RECORDS = 'lab.voice.records';
const records = ref<SentenceLang | null>(null);

try {
    const was = localStorage.getItem(RECORDS);
    records.value = KINDS.some((k) => k.value === was)
        ? (was as SentenceLang)
        : null;
} catch {
    // Nowhere to keep it: any
}

watch(records, (now) => {
    again.value = null;

    try {
        localStorage.setItem(RECORDS, now ?? '');
    } catch {
        // Kept for this visit only
    }
});
const recent = computed(() =>
    [...(voice.value?.takes ?? [])].sort((a, b) => b.at.localeCompare(a.at)),
);
const STATE = {
    checking: 'Checking…',
    kept: 'Kept',
    again: 'Say it again',
    failed: 'Couldn’t check',
};
const letGo = async (take: Take) => {
    voice.value = await forgetTake(chosen.value, take.n);
};

// --- Learning ----------------------------------------------------------------------------------
const hours = ref('2');
const learning = ref(false);
const learnProblem = ref<string | null>(null);
const learn = async () => {
    learning.value = true;
    learnProblem.value = null;

    try {
        voice.value = await trainNow(chosen.value, Number(hours.value));
    } catch (error) {
        learnProblem.value = (error as Error).message;
    } finally {
        learning.value = false;
    }
};
// Stopping saves first, which takes half a minute: said, so it is not pressed again
const stopping = computed(
    () =>
        !!voice.value?.progress?.running &&
        voice.value.progress.state === 'stopping',
);
const stop = async () => {
    voice.value = await stopTraining(chosen.value);
};
const TIMES = Array.from(
    { length: 24 },
    (_, h) => `${String(h).padStart(2, '0')}:00`,
);
// Its learning hours, and which recording it copies
const setNight = async (fields: Partial<VoiceDetail>) => {
    voice.value = await changeVoice(chosen.value, fields);
};
const learnt = computed(() => voice.value?.progress?.saved ?? []);

// Which recording a language copies: chosen here, or left to be chosen for you
const COPIES: { lang: SentenceLang; label: string }[] = [
    { lang: 'mixed', label: 'Mixed copies' },
    { lang: 'en', label: 'English copies' },
];
// The kept recordings of a language long enough to copy, as the service takes them (3 to 9 s)
const copyable = (lang: SentenceLang) =>
    (voice.value?.takes ?? []).filter(
        (t) =>
            t.lang === lang &&
            t.state === 'kept' &&
            (t.seconds ?? 0) >= 3 &&
            (t.seconds ?? 0) <= 9,
    );
const hearTake = async (n: number) => {
    const take = voice.value?.takes.find((t) => t.n === n);

    if (take?.url) {
        audio.src = take.url;
        await audio.play();
    }
};

// --- Listening and picking ---------------------------------------------------------------------
const listenText = ref(
    'สวัสดีครับ วันนี้ผมจะเปิด Drive แล้วกด Transcribe ให้ดูครับ',
);
const playing = ref<string | null>(null);
const listenProblem = ref<string | null>(null);
const audio = new Audio();
const listen = async (at: number | 'copy') => {
    playing.value = String(at);
    listenProblem.value = null;

    try {
        const got = await speak({
            text: listenText.value,
            engine: 'f5_thai',
            voice: `${chosen.value}@${at}`,
            lang: 'mixed',
            speed: 1,
        });
        audio.src = got.url;
        await audio.play();
    } catch (error) {
        listenProblem.value = (error as Error).message;
    } finally {
        playing.value = null;
    }
};
const pick = async (at: number | null) => {
    voice.value = await changeVoice(chosen.value, { picked: at });
    await load();
};
</script>

<template>
    <div class="flex flex-col gap-8">
        <p v-if="problem" class="text-destructive text-sm">{{ problem }}</p>
        <div
            v-else-if="!tab"
            class="text-muted-foreground flex items-center gap-2 text-sm"
        >
            <Spinner /> Loading…
        </div>
        <template v-else>
            <p v-if="!tab.on" class="text-muted-foreground text-sm">
                Text-to-speech isn’t running on this machine
                (docker-compose.tts.yml, TTS_URL).
            </p>

            <section v-if="tab.on" class="flex flex-col gap-3">
                <h2 class="text-base font-semibold">Say anything</h2>
                <VoiceSpeak :engines="tab.engines" :voices="tab.voices" />
            </section>

            <section class="flex flex-col gap-4" data-test="voice-mine">
                <div class="flex flex-wrap items-end justify-between gap-3">
                    <div>
                        <h2 class="text-base font-semibold">Your own voice</h2>
                        <p class="text-muted-foreground text-sm">
                            Record the sentences shown; each is checked, and the
                            voice learns from the ones kept — a night at a time.
                            It’s yours alone; F5-TTS’s weights are for
                            non-commercial use.
                        </p>
                    </div>
                    <div class="flex items-center gap-2">
                        <Select v-if="tab.voices.length" v-model="chosen">
                            <SelectTrigger class="w-44" aria-label="Voice"
                                ><SelectValue
                            /></SelectTrigger>
                            <SelectContent>
                                <SelectItem
                                    v-for="v in tab.voices"
                                    :key="v.ref_id"
                                    :value="v.ref_id"
                                    >{{ v.name }}</SelectItem
                                >
                            </SelectContent>
                        </Select>
                        <Button
                            variant="outline"
                            data-test="voice-new"
                            @click="naming = !naming"
                        >
                            <Plus /> New voice
                        </Button>
                    </div>
                </div>
                <div v-if="naming" class="flex gap-2">
                    <Input
                        v-model="name"
                        maxlength="80"
                        aria-label="The voice’s name"
                        class="max-w-xs"
                    />
                    <Button data-test="voice-make" @click="make"
                        >Make it</Button
                    >
                </div>

                <template v-if="voice">
                    <p class="text-sm tabular-nums" data-test="voice-count">
                        <span class="font-medium">{{ voice.kept }}</span> kept ·
                        {{ voice.minutes }} minutes of about 30 to start ·
                        {{ tab.sentences - voice.takes.length }} sentences left
                    </p>

                    <div
                        class="flex flex-wrap items-center gap-1.5"
                        role="group"
                        aria-label="Sentences to record"
                        data-test="voice-records"
                    >
                        <span class="text-muted-foreground mr-1 text-sm"
                            >Record</span
                        >
                        <Button
                            v-for="k in KINDS"
                            :key="k.label"
                            size="sm"
                            :variant="
                                records === k.value ? 'default' : 'outline'
                            "
                            :aria-pressed="records === k.value"
                            :data-test="`voice-records-${k.value ?? 'any'}`"
                            @click="records = k.value"
                        >
                            {{ k.label }}
                            <span
                                v-if="k.value"
                                class="tabular-nums opacity-70"
                                >{{ voice.left[k.value] }}</span
                            >
                        </Button>
                    </div>

                    <VoiceRecorder
                        :voice="voice"
                        :again="again"
                        :lang="records"
                        @kept="kept"
                        @skip="skip"
                    />

                    <ul
                        v-if="recent.length"
                        class="flex max-h-72 flex-col divide-y overflow-auto rounded-lg border text-sm"
                    >
                        <li
                            v-for="t in recent"
                            :key="t.n"
                            class="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2"
                        >
                            <span
                                class="text-muted-foreground w-8 tabular-nums"
                                >{{ t.n }}</span
                            >
                            <span
                                class="rounded px-1.5 py-0.5 text-xs"
                                :class="{
                                    'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200':
                                        t.state === 'kept',
                                    'bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200':
                                        t.state === 'again',
                                    'bg-muted text-muted-foreground':
                                        t.state === 'checking' ||
                                        t.state === 'failed',
                                }"
                                >{{
                                    STATE[t.state as keyof typeof STATE] ??
                                    t.state
                                }}</span
                            >
                            <span class="min-w-0 flex-1 truncate">{{
                                t.text
                            }}</span>
                            <span
                                v-if="t.problems.length"
                                class="text-muted-foreground w-full text-xs sm:w-auto"
                                >{{ t.problems.join(' · ') }}</span
                            >
                            <Button
                                v-if="t.state !== 'checking'"
                                variant="ghost"
                                size="sm"
                                @click="again = t"
                                >Say again</Button
                            >
                            <Button
                                variant="ghost"
                                size="icon"
                                aria-label="Let it go"
                                @click="letGo(t)"
                                ><Trash2
                            /></Button>
                        </li>
                    </ul>

                    <div class="flex flex-col gap-3 rounded-lg border p-4">
                        <h3 class="text-sm font-semibold">Learning</h3>
                        <p
                            v-if="voice.kept < voice.learns_from"
                            class="text-muted-foreground text-sm"
                        >
                            It learns once {{ voice.learns_from }} recordings
                            are kept ({{ voice.kept }} so far). Until then it
                            speaks as a copy of your first one.
                        </p>
                        <template v-else>
                            <div class="flex flex-wrap items-center gap-2">
                                <template v-if="!voice.progress?.running">
                                    <Select v-model="hours">
                                        <SelectTrigger
                                            class="w-28"
                                            aria-label="For how long"
                                            ><SelectValue
                                        /></SelectTrigger>
                                        <SelectContent>
                                            <SelectItem
                                                v-for="h in [
                                                    '0.5',
                                                    '1',
                                                    '2',
                                                    '4',
                                                    '8',
                                                ]"
                                                :key="h"
                                                :value="h"
                                                >{{ h }} h</SelectItem
                                            >
                                        </SelectContent>
                                    </Select>
                                    <Button
                                        :disabled="learning"
                                        data-test="voice-learn"
                                        @click="learn"
                                    >
                                        <Spinner v-if="learning" />
                                        <GraduationCap v-else />
                                        Learn now
                                    </Button>
                                </template>
                                <Button
                                    v-else
                                    variant="outline"
                                    :disabled="stopping"
                                    data-test="voice-learn-stop"
                                    @click="stop"
                                >
                                    <template v-if="stopping">
                                        <Spinner /> Saving where it got to…
                                    </template>
                                    <template v-else>
                                        <Square /> Stop, keeping where it got to
                                    </template>
                                </Button>
                            </div>
                            <label
                                class="flex flex-wrap items-center gap-2 text-sm"
                            >
                                <Switch
                                    :model-value="voice.nightly"
                                    @update:model-value="
                                        (v: boolean) => setNight({ nightly: v })
                                    "
                                />
                                Learn every night, from
                                <Select
                                    :model-value="voice.train_from"
                                    @update:model-value="
                                        (v) =>
                                            setNight({ train_from: String(v) })
                                    "
                                >
                                    <SelectTrigger
                                        class="w-24"
                                        aria-label="From"
                                        ><SelectValue
                                    /></SelectTrigger>
                                    <SelectContent>
                                        <SelectItem
                                            v-for="t in TIMES"
                                            :key="t"
                                            :value="t"
                                            >{{ t }}</SelectItem
                                        >
                                    </SelectContent>
                                </Select>
                                to
                                <Select
                                    :model-value="voice.train_to"
                                    @update:model-value="
                                        (v) => setNight({ train_to: String(v) })
                                    "
                                >
                                    <SelectTrigger class="w-24" aria-label="To"
                                        ><SelectValue
                                    /></SelectTrigger>
                                    <SelectContent>
                                        <SelectItem
                                            v-for="t in TIMES"
                                            :key="t"
                                            :value="t"
                                            >{{ t }}</SelectItem
                                        >
                                    </SelectContent>
                                </Select>
                            </label>
                            <p
                                v-if="voice.progress?.state"
                                class="text-muted-foreground text-sm tabular-nums"
                                data-test="voice-progress"
                            >
                                {{
                                    stopping
                                        ? 'Stopping'
                                        : voice.progress.running
                                          ? voice.progress.state === 'preparing'
                                              ? 'Getting ready'
                                              : 'Learning'
                                          : 'Paused'
                                }}
                                · update {{ voice.progress.update ?? 0 }}
                                <template v-if="voice.progress.error">
                                    · {{ voice.progress.error }}</template
                                >
                            </p>
                            <p
                                v-if="learnProblem"
                                class="text-destructive text-sm"
                            >
                                {{ learnProblem }}
                            </p>
                        </template>
                    </div>

                    <div
                        v-if="voice.speaks"
                        class="flex flex-col gap-3 rounded-lg border p-4"
                    >
                        <h3 class="text-sm font-semibold">Listen and pick</h3>
                        <label
                            class="flex items-center gap-2 text-sm"
                            data-test="voice-clip"
                        >
                            <Switch
                                :model-value="voice.clip === 'match'"
                                @update:model-value="
                                    (v: boolean) =>
                                        setNight({
                                            clip: v ? 'match' : 'first',
                                        })
                                "
                            />
                            Copy a recording in the sentence’s language
                        </label>
                        <p class="text-muted-foreground -mt-2 text-xs">
                            English from one of your English recordings, mixed
                            from a mixed one. Off: always your first recording,
                            whose accent the English takes.
                        </p>
                        <div
                            v-if="voice.clip === 'match'"
                            class="flex flex-col gap-2"
                        >
                            <div
                                v-for="kind in COPIES"
                                :key="kind.lang"
                                class="flex flex-wrap items-center gap-2 text-sm"
                                :data-test="`voice-clip-${kind.lang}`"
                            >
                                <span class="w-28 shrink-0">{{
                                    kind.label
                                }}</span>
                                <Select
                                    :model-value="
                                        String(voice.clips[kind.lang] ?? 'auto')
                                    "
                                    @update:model-value="
                                        (v) =>
                                            setNight({
                                                clips: {
                                                    [kind.lang]:
                                                        v === 'auto'
                                                            ? null
                                                            : Number(v),
                                                },
                                            })
                                    "
                                >
                                    <SelectTrigger
                                        class="w-full min-w-0 flex-1 sm:max-w-md"
                                        :aria-label="kind.label"
                                        ><SelectValue
                                    /></SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="auto"
                                            >Chosen for you</SelectItem
                                        >
                                        <SelectItem
                                            v-for="t in copyable(kind.lang)"
                                            :key="t.n"
                                            :value="String(t.n)"
                                            class="max-w-[85vw] sm:max-w-md"
                                            ><span class="truncate"
                                                >{{ t.n }} · {{ t.text }}</span
                                            ></SelectItem
                                        >
                                    </SelectContent>
                                </Select>
                                <Button
                                    v-if="voice.clips[kind.lang]"
                                    variant="ghost"
                                    size="icon"
                                    :aria-label="`Hear recording ${voice.clips[kind.lang]}`"
                                    @click="hearTake(voice.clips[kind.lang]!)"
                                    ><Play
                                /></Button>
                            </div>
                        </div>
                        <Input
                            v-model="listenText"
                            aria-label="Words to hear"
                        />
                        <ul class="flex flex-col gap-1.5 text-sm">
                            <li
                                v-for="at in ['copy', ...learnt] as (
                                    number | 'copy'
                                )[]"
                                :key="String(at)"
                                class="flex items-center gap-2"
                            >
                                <Button
                                    variant="outline"
                                    size="sm"
                                    :disabled="playing !== null"
                                    @click="listen(at)"
                                >
                                    <Spinner v-if="playing === String(at)" />
                                    <Play v-else />
                                    {{
                                        at === 'copy'
                                            ? 'The copy (nothing learnt)'
                                            : `Learnt to update ${at}`
                                    }}
                                </Button>
                                <span
                                    v-if="
                                        (at === 'copy' ? null : at) ===
                                        voice.picked
                                    "
                                    class="text-xs font-medium"
                                    >Speaks with this</span
                                >
                                <Button
                                    v-else
                                    variant="ghost"
                                    size="sm"
                                    @click="pick(at === 'copy' ? null : at)"
                                    >Use this</Button
                                >
                            </li>
                        </ul>
                        <p
                            v-if="listenProblem"
                            class="text-destructive text-sm"
                        >
                            {{ listenProblem }}
                        </p>
                    </div>
                </template>
                <p
                    v-else-if="!tab.voices.length && !naming"
                    class="text-muted-foreground text-sm"
                >
                    No voice yet: make one, then record the first sentence.
                </p>
            </section>
        </template>
    </div>
</template>
