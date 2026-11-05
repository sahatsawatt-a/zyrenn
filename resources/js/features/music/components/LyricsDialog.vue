<script setup lang="ts">
import { useRafFn } from '@vueuse/core';
import {
    Ear,
    Hand,
    Minus,
    Play,
    Plus,
    Square,
    Undo2,
    Wand2,
    X,
} from '@lucide/vue';
import { computed, ref, watch } from 'vue';
import { toast } from 'vue-sonner';
import SegmentTabs from '@/components/common/SegmentTabs.vue';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { useLevel } from '../composables/useLevel';
import type { StudioPlan } from '../composables/useStudio';
import {
    applyFit,
    choruses,
    groupsOf,
    ordered,
    partPlace,
    partsOf,
    placeOf,
    planFit,
    readLyrics,
    readPlace,
    spansOf,
    spread,
    writeLyrics,
} from '../lib/lyrics';
import type { LyricGroup } from '../lib/lyrics';
import type { Lyric, SongContent } from '../lib/song';
import { secondsAt } from '../lib/tempo';

// The words to sing -- the song's people's own -- written or pasted here a
// line each, in parts by "[Chorus]" or a blank line. Then one press fits them
// to the song: each part to a section, said in plain words and changed if it
// is wrong, then listened to and each line nudged by ear. By hand too, in Full:
// tapping along as the song plays (from any line, a tap taken back if it was
// wrong), spread evenly, or each line by its bar and beat. A line kept as it
// was keeps its place; a new one waits to be placed.
const props = defineProps<{ content: SongContent; studio: StudioPlan }>();
const open = defineModel<boolean>('open', { required: true });

type Tab = 'write' | 'fit' | 'place';

const tab = ref<Tab>('write');
const full = computed(() => useLevel().value !== 'simple');
const text = ref('');
const field = ref<HTMLTextAreaElement | null>(null);

const lines = computed(() => props.content.lyrics);
const keepLines = (now: Lyric[]) => {
    props.content.lyrics = ordered(now);
};

/** What is written taken in: its lines, those unchanged keeping their places. */
const keep = () => {
    if (tab.value !== 'write') {
        return;
    }

    const before = props.content.lyrics;
    const now = readLyrics(text.value, before);
    const stayed = now.filter((line) =>
        before.some((one) => one.text === line.text),
    ).length;

    // Said once, when most of what was there has just gone
    if (before.length >= 3 && stayed < before.length / 2) {
        toast.info(
            `That replaced your ${before.length} earlier lines. Undo brings them back.`,
        );
    }

    keepLines(now);
};

const written = computed(() => readLyrics(text.value, []));
const writtenParts = computed(() => partsOf(written.value).length);

watch(
    open,
    (now) => {
        if (now) {
            text.value = writeLyrics(props.content.lyrics);
            fitting.value = null;
            refitting.value = null;
            tab.value = props.content.lyrics.length ? 'fit' : 'write';
            startFit();
        }
    },
    { immediate: true },
);

const showTab = (now: Tab) => {
    if (now === tab.value) {
        return;
    }

    keep();
    text.value = writeLyrics(props.content.lyrics);
    tab.value = now;

    if (now === 'fit') {
        startFit();
    }
};

// ---- fitted to the song, each part to a section ----
const spans = computed(() =>
    spansOf(props.content.sections ?? [], props.content.bars),
);
/** The lines as they came, the plan changed against them and applied again. */
const fitting = ref<{
    lines: Lyric[];
    groups: LyricGroup[];
    plan: number[];
} | null>(null);

/** What is there now, its parts read: a plan from where each line already is. */
function startFit() {
    const lines = props.content.lyrics.map((line) => ({ ...line }));
    const groups = groupsOf(lines);
    const inSpan = (group: LyricGroup) => {
        const t = lines[group.from].t;

        return t === null
            ? -1
            : spans.value.findIndex(
                  (span) =>
                      t >= (span.bar - 1) * props.content.beats &&
                      t < span.toBar * props.content.beats,
              );
    };

    fitting.value = { lines, groups, plan: groups.map(inSpan) };
}

const applyPlan = () => {
    if (fitting.value) {
        keepLines(
            applyFit(
                fitting.value.lines,
                fitting.value.groups,
                fitting.value.plan,
                spans.value,
                props.content.beats,
            ),
        );
    }
};

/** One press: what is written, each part in the section it most likely is. */
const fitToSong = () => {
    keep();
    tab.value = 'fit';
    text.value = writeLyrics(props.content.lyrics);
    const lines = props.content.lyrics.map((line) => ({ ...line }));
    const groups = groupsOf(lines);
    const plan = planFit(groups, spans.value);
    const next = applyFit(
        lines,
        groups,
        plan,
        spans.value,
        props.content.beats,
    );
    // Places already there, some set by ear: asked before they go
    const moving = lines.filter(
        (line, at) => line.t !== null && line.t !== next[at].t,
    ).length;
    const go = () => {
        fitting.value = { lines, groups, plan };
        applyPlan();
        heardLast.value = -1;
        moved.value = '';
        refitting.value = null;
    };

    if (moving) {
        refitting.value = { moving, go };
    } else {
        go();
    }
};

/** A fit waiting on a yes, because it would move lines already placed. */
const refitting = ref<{ moving: number; go: () => void } | null>(null);

const NO_SECTION = '-1';

const changePlan = (group: number, section: string) => {
    if (fitting.value) {
        fitting.value.plan[group] = Number(section);
        applyPlan();
    }
};

/** A part's own bars and how long its lines get, to see if they fit. */
const planNote = (group: number) => {
    const plan = fitting.value;
    const place =
        plan &&
        partPlace(
            plan.lines,
            plan.groups,
            plan.plan,
            spans.value,
            props.content.beats,
            group,
        );

    if (!plan || !place) {
        return { text: 'Won’t show while playing', warn: '' };
    }

    const start = (place.fromBar - 1) * props.content.beats;
    const seconds =
        secondsAt(props.content, start + place.slot) -
        secondsAt(props.content, start);

    return {
        text:
            place.fromBar === place.toBar
                ? `Bar ${place.fromBar} · about ${seconds.toFixed(1)} s a line`
                : `Bars ${place.fromBar}–${place.toBar} · about ${seconds.toFixed(1)} s a line`,
        warn: seconds < 2.5 ? 'tight' : seconds > 12 ? 'very long' : '',
    };
};

const unsung = computed(() =>
    spans.value
        .filter((_, at) => !fitting.value?.plan.includes(at))
        .map((span) => span.name),
);

/** A chorus with no words is most likely a part in the wrong place. */
const emptyChoruses = computed(() => choruses(unsung.value));
const noSections = computed(() => !props.content.sections?.length);

/** What is being sung, listened to: nudged by ear, not by numbers. */
const heardLast = ref(-1);
const nowAt = computed(() =>
    singing.value >= 0 ? singing.value : heardLast.value,
);
const moved = ref('');

const listen = () => {
    const first = lines.value.find((line) => line.t !== null);

    if (first) {
        moved.value = '';
        // A bar early, to hear the first line come in
        props.studio.play(Math.max(0, (first.t ?? 0) - props.content.beats));
    }
};

const earlierLater = (by: number) => {
    const at = nowAt.value;

    if (at >= 0 && lines.value[at]?.t !== null) {
        const line = lines.value[at];
        moveLine(at, (line.t ?? 0) + by);
        const t = lines.value.find((one) => one.text === line.text)?.t ?? 0;
        moved.value = `Moved ${by < 0 ? 'earlier' : 'later'}, to bar ${placeOf(t, props.content.beats).replace('.', ', beat ')}`;
        startFit();
    }
};

/** The song's own parts, to start a part with one tap. */
const sectionNames = computed(() => [
    ...new Set((props.content.sections ?? []).map((one) => one.name)),
]);

const startPart = (name: string) => {
    const at = field.value?.selectionStart ?? text.value.length;
    const before = text.value.slice(0, at);
    const lead =
        !before || before.endsWith('\n\n')
            ? ''
            : before.endsWith('\n')
              ? '\n'
              : '\n\n';
    text.value = `${before}${lead}[${name}]\n${text.value.slice(at)}`;
    field.value?.focus();
};

// ---- each line's place ----
const movesLater = ref(false);

/** Line `at` moved to `t`; with those after it too, if asked. */
const moveLine = (at: number, t: number) => {
    const by = t - (lines.value[at].t ?? t);
    keepLines(
        lines.value.map((line, i) =>
            i === at
                ? { ...line, t: Math.max(0, t) }
                : movesLater.value && i > at && line.t !== null
                  ? { ...line, t: Math.max(0, line.t + by) }
                  : line,
        ),
    );
};

const typePlace = (at: number, event: Event) => {
    const input = event.target as HTMLInputElement;
    const t = readPlace(input.value, props.content.beats);

    if (t !== null) {
        moveLine(at, t);
    }

    const line = lines.value[at];
    input.value =
        line?.t === null ? '' : placeOf(line?.t ?? 0, props.content.beats);
};

const nudge = (at: number, by: number) =>
    moveLine(at, (lines.value[at].t ?? 0) + by);

const unplace = (at: number) =>
    keepLines(
        lines.value.map((line, i) => (i === at ? { ...line, t: null } : line)),
    );

/** The line being sung while it plays, to show which. */
const singing = ref(-1);

useRafFn(() => {
    if (!open.value || !props.studio.playing.value) {
        singing.value = -1;

        return;
    }

    const beat = props.studio.now();
    let now = -1;

    lines.value.forEach((line, at) => {
        if (line.t !== null && line.t <= beat + 0.05) {
            now = at;
        }
    });
    singing.value = now;
});

watch(singing, (now) => {
    if (now >= 0) {
        heardLast.value = now;
    }
});

const hear = (at: number) => props.studio.play(lines.value[at].t ?? 0);

// ---- spread evenly ----
const spreading = ref(false);
const ALL = '__all';
const NONE = '__none';
const spreadPart = ref(ALL);
const fromBar = ref(1);
const everyBars = ref(2);
const parts = computed(() => partsOf(lines.value));

watch(spreadPart, (part) => {
    const section = props.content.sections?.find((one) => one.name === part);

    if (section) {
        fromBar.value = section.bar;
    }
});

const doSpread = () => {
    keepLines(
        spread(
            lines.value,
            spreadPart.value === ALL
                ? null
                : spreadPart.value === NONE
                  ? ''
                  : spreadPart.value,
            Math.max(1, Math.round(fromBar.value) || 1),
            Math.max(0.25, Number(everyBars.value) || 1),
            props.content.beats,
        ),
    );
    spreading.value = false;
};

// ---- placing them by tapping along ----
const placing = ref(false);
const next = ref(0);
let order: Lyric[] = [];

const startPlacing = async (from?: number) => {
    keep();
    order = props.content.lyrics.map((line) => ({ ...line }));
    // From the line asked for, or the first still waiting, or the start
    const waiting = order.findIndex((line) => line.t === null);
    next.value = from ?? (waiting >= 0 ? waiting : 0);
    placing.value = true;
    // From a little before: the line before it, so the tap can be felt coming
    const before = next.value > 0 ? order[next.value - 1].t : null;
    await props.studio.play(before ?? props.studio.startAt.value);
};

const tap = () => {
    if (!placing.value || next.value >= order.length) {
        return;
    }

    order[next.value].t = Math.round(props.studio.studio.heardBeat() * 4) / 4;
    next.value++;

    if (next.value >= order.length) {
        stopPlacing();
    }
};

/** The last tap taken back, to tap that line again. */
const undoTap = () => {
    if (next.value > 0) {
        next.value--;
        order[next.value].t = props.content.lyrics[next.value]?.t ?? null;
    }
};

const stopPlacing = () => {
    props.studio.stop();
    placing.value = false;
    keepLines(order);
    text.value = writeLyrics(props.content.lyrics);
    tab.value = full.value ? 'place' : 'fit';
    startFit();
};

const placedCount = computed(
    () => lines.value.filter((line) => line.t !== null).length,
);
</script>

<template>
    <Dialog
        v-model:open="open"
        @update:open="
            (now: boolean) => !now && (placing ? stopPlacing() : keep())
        "
    >
        <DialogContent
            class="flex max-h-[90dvh] flex-col sm:max-w-lg"
            @keydown.space="placing && ($event.preventDefault(), tap())"
        >
            <DialogHeader>
                <DialogTitle>Words to sing</DialogTitle>
                <DialogDescription>
                    Paste your words, press Fit to the song, listen, and fix any
                    line that’s off.
                </DialogDescription>
            </DialogHeader>

            <template v-if="!placing">
                <div class="shrink-0">
                    <SegmentTabs
                        :model-value="tab"
                        :options="[
                            {
                                value: 'write',
                                label: 'Write',
                                test: 'music-lyrics-tab-write',
                            },
                            {
                                value: 'fit',
                                label: 'Fit',
                                test: 'music-lyrics-tab-fit',
                            },
                            ...(full
                                ? [
                                      {
                                          value: 'place' as const,
                                          label: 'Each line',
                                          test: 'music-lyrics-tab-place',
                                      },
                                  ]
                                : []),
                        ]"
                        label="Write the words, or place them"
                        @update:model-value="showTab($event as Tab)"
                    />
                </div>

                <!-- Writing -->
                <template v-if="tab === 'write'">
                    <div
                        v-if="sectionNames.length"
                        class="flex flex-wrap items-center gap-1"
                    >
                        <span class="text-muted-foreground text-xs"
                            >Start a part:</span
                        >
                        <Button
                            v-for="name in sectionNames"
                            :key="name"
                            variant="outline"
                            size="sm"
                            class="h-6 px-2 text-xs"
                            data-test="music-lyrics-start-part"
                            @mousedown.prevent
                            @click="startPart(name)"
                        >
                            {{ name }}
                        </Button>
                    </div>
                    <textarea
                        ref="field"
                        v-model="text"
                        class="border-input bg-background min-h-48 flex-1 rounded-md border p-3 text-sm leading-relaxed"
                        :placeholder="'[Verse 1]\nYour words, a line each\n\n[Chorus]\nA blank line starts a new part'"
                        aria-label="Words to sing, a line each"
                        data-test="music-lyrics-text"
                        @blur="keep"
                    />
                    <p
                        v-if="written.length"
                        class="text-muted-foreground text-xs"
                        data-test="music-lyrics-written"
                    >
                        {{ written.length }}
                        {{ written.length === 1 ? 'line' : 'lines' }} in
                        {{ writtenParts }}
                        {{ writtenParts === 1 ? 'part' : 'parts' }}. They show
                        while playing once they have a place.
                    </p>
                    <Button
                        :disabled="!text.trim()"
                        data-test="music-lyrics-fit"
                        @click="fitToSong"
                    >
                        <Wand2 /> Fit to the song
                    </Button>
                </template>

                <!-- Each part to a section -->
                <template v-else-if="tab === 'fit'">
                    <div
                        class="-mx-1 flex min-h-40 flex-1 flex-col gap-1 overflow-y-auto px-1"
                        data-test="music-lyrics-plan"
                    >
                        <p
                            v-if="!lines.length"
                            class="text-muted-foreground py-6 text-center text-sm"
                        >
                            No words yet. Write or paste them first.
                        </p>
                        <div
                            v-for="(group, g) in fitting?.groups ?? []"
                            :key="g"
                            class="grid gap-1 rounded-md border p-2 sm:grid-cols-[1fr_11rem] sm:items-center"
                            data-test="music-lyrics-plan-row"
                        >
                            <div class="min-w-0">
                                <p
                                    class="line-clamp-2 text-sm font-medium break-words"
                                >
                                    {{ fitting?.lines[group.from].text }}
                                </p>
                                <p
                                    class="text-xs"
                                    :class="
                                        planNote(g).warn
                                            ? 'text-amber-600 dark:text-amber-400'
                                            : 'text-muted-foreground'
                                    "
                                    data-test="music-lyrics-plan-note"
                                >
                                    {{ group.count }}
                                    {{ group.count === 1 ? 'line' : 'lines' }}
                                    · {{ planNote(g).text
                                    }}<template v-if="planNote(g).warn">
                                        · {{ planNote(g).warn }}</template
                                    >
                                </p>
                            </div>
                            <Select
                                :model-value="String(fitting?.plan[g] ?? -1)"
                                @update:model-value="
                                    changePlan(g, String($event))
                                "
                            >
                                <SelectTrigger
                                    class="h-8 w-full"
                                    data-test="music-lyrics-plan-section"
                                    :aria-label="`Where “${fitting?.lines[group.from].text}” goes`"
                                >
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem
                                        v-for="(span, at) in spans"
                                        :key="at"
                                        :value="String(at)"
                                    >
                                        {{ span.name }} ({{ span.bar }}–{{
                                            span.toBar
                                        }})
                                    </SelectItem>
                                    <SelectItem :value="NO_SECTION"
                                        >Don’t place it</SelectItem
                                    >
                                </SelectContent>
                            </Select>
                        </div>
                    </div>
                    <div
                        v-if="refitting"
                        class="grid shrink-0 gap-2 rounded-md border border-amber-500/50 bg-amber-500/10 p-2 text-xs"
                        data-test="music-lyrics-refit"
                    >
                        <p>
                            This moves {{ refitting.moving }}
                            {{ refitting.moving === 1 ? 'line' : 'lines' }}
                            from where you have them now, any you fixed by ear
                            too. Undo brings them back.
                        </p>
                        <div class="flex justify-end gap-1">
                            <Button
                                variant="ghost"
                                size="sm"
                                data-test="music-lyrics-refit-no"
                                @click="refitting = null"
                            >
                                Keep them where they are
                            </Button>
                            <Button
                                size="sm"
                                data-test="music-lyrics-refit-yes"
                                @click="refitting.go()"
                            >
                                Fit again
                            </Button>
                        </div>
                    </div>
                    <p
                        v-if="lines.length && emptyChoruses.length"
                        class="shrink-0 text-xs font-medium text-amber-600 dark:text-amber-400"
                        data-test="music-lyrics-empty-chorus"
                    >
                        No words on the song’s {{ emptyChoruses.join(', ') }}.
                        If a part belongs there, choose it above.
                    </p>
                    <p
                        v-if="lines.length && noSections"
                        class="text-muted-foreground shrink-0 text-xs"
                        data-test="music-lyrics-no-sections"
                    >
                        This song has no sections yet, so the words are spread
                        over all of it. Name its sections to fit them better.
                    </p>
                    <p
                        v-else-if="lines.length && unsung.length"
                        class="text-muted-foreground shrink-0 text-xs"
                    >
                        No words in: {{ unsung.join(', ') }}.
                    </p>

                    <!-- Listen, and put a line right by ear -->
                    <div
                        v-if="placedCount"
                        class="bg-muted/40 grid shrink-0 gap-2 rounded-md p-2"
                        data-test="music-lyrics-listen"
                    >
                        <template v-if="nowAt >= 0">
                            <p
                                class="truncate text-center text-sm font-medium"
                                data-test="music-lyrics-listen-line"
                            >
                                {{ lines[nowAt]?.text }}
                            </p>
                            <p
                                v-if="moved"
                                class="text-muted-foreground text-center text-xs"
                                data-test="music-lyrics-moved"
                            >
                                {{ moved }}
                            </p>
                            <div class="grid grid-cols-2 gap-1">
                                <Button
                                    variant="outline"
                                    size="sm"
                                    data-test="music-lyrics-too-early"
                                    @click="earlierLater(0.5)"
                                >
                                    Line came early
                                </Button>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    data-test="music-lyrics-too-late"
                                    @click="earlierLater(-0.5)"
                                >
                                    Line came late
                                </Button>
                            </div>
                        </template>
                        <Button
                            size="sm"
                            data-test="music-lyrics-listen-go"
                            @click="
                                studio.playing.value ? studio.stop() : listen()
                            "
                        >
                            <Square v-if="studio.playing.value" />
                            <Ear v-else />
                            {{
                                studio.playing.value
                                    ? 'Stop'
                                    : 'Listen from the first line'
                            }}
                        </Button>
                    </div>
                </template>

                <!-- Each line where it is -->
                <template v-else>
                    <div
                        class="-mx-1 flex min-h-32 flex-1 flex-col gap-1 overflow-y-auto px-1"
                        data-test="music-lyrics-lines"
                    >
                        <p
                            v-if="!lines.length"
                            class="text-muted-foreground py-6 text-center text-sm"
                        >
                            No words yet. Write them first.
                        </p>
                        <template v-for="(line, at) in lines" :key="at">
                            <p
                                v-if="
                                    line.part &&
                                    line.part !== lines[at - 1]?.part
                                "
                                class="text-muted-foreground mt-2 text-xs font-semibold first:mt-0"
                                data-test="music-lyrics-part-name"
                            >
                                {{ line.part }}
                            </p>
                            <div
                                class="flex flex-wrap items-center gap-1 rounded-md border p-1"
                                :class="{
                                    'border-primary bg-primary/5':
                                        singing === at,
                                }"
                                data-test="music-lyrics-line"
                            >
                                <p
                                    class="min-w-40 flex-1 px-1 text-sm break-words"
                                >
                                    {{ line.text }}
                                </p>
                                <Input
                                    class="h-7 w-20 px-1 text-center font-mono text-xs"
                                    :model-value="
                                        line.t === null
                                            ? ''
                                            : placeOf(line.t, content.beats)
                                    "
                                    placeholder="bar.beat"
                                    :aria-label="`Where “${line.text}” starts: bar and beat`"
                                    data-test="music-lyrics-place-at"
                                    @change="typePlace(at, $event)"
                                />
                                <Button
                                    variant="ghost"
                                    size="icon"
                                    class="size-7"
                                    :disabled="line.t === null"
                                    aria-label="A quarter beat earlier"
                                    data-test="music-lyrics-earlier"
                                    @click="nudge(at, -0.25)"
                                >
                                    <Minus />
                                </Button>
                                <Button
                                    variant="ghost"
                                    size="icon"
                                    class="size-7"
                                    :disabled="line.t === null"
                                    aria-label="A quarter beat later"
                                    data-test="music-lyrics-later"
                                    @click="nudge(at, 0.25)"
                                >
                                    <Plus />
                                </Button>
                                <Button
                                    variant="ghost"
                                    size="icon"
                                    class="size-7"
                                    :disabled="line.t === null"
                                    aria-label="Hear from this line"
                                    data-test="music-lyrics-hear"
                                    @click="hear(at)"
                                >
                                    <Play />
                                </Button>
                                <Button
                                    variant="ghost"
                                    size="icon"
                                    class="size-7"
                                    aria-label="Tap along from this line"
                                    data-test="music-lyrics-tap-from"
                                    @click="startPlacing(at)"
                                >
                                    <Hand />
                                </Button>
                                <Button
                                    variant="ghost"
                                    size="icon"
                                    class="size-7"
                                    :disabled="line.t === null"
                                    aria-label="Take its place away"
                                    @click="unplace(at)"
                                >
                                    <X />
                                </Button>
                            </div>
                        </template>
                    </div>

                    <div
                        v-if="lines.length"
                        class="flex flex-wrap items-center justify-between gap-2"
                    >
                        <Label class="flex items-center gap-2 text-xs">
                            <Switch
                                v-model="movesLater"
                                data-test="music-lyrics-moves-later"
                            />
                            Later lines move too
                        </Label>
                        <div class="flex items-center gap-1">
                            <Button
                                v-if="studio.playing.value"
                                variant="outline"
                                size="sm"
                                data-test="music-lyrics-stop"
                                @click="studio.stop()"
                            >
                                <Square /> Stop
                            </Button>
                            <Button
                                variant="outline"
                                size="sm"
                                data-test="music-lyrics-spread"
                                @click="spreading = !spreading"
                            >
                                Spread evenly
                            </Button>
                        </div>
                    </div>

                    <div
                        v-if="spreading"
                        class="bg-muted/40 grid grid-cols-2 gap-2 rounded-md p-2 sm:grid-cols-4"
                        data-test="music-lyrics-spread-form"
                    >
                        <div class="col-span-2 grid gap-1">
                            <Label class="text-xs">Which lines</Label>
                            <Select v-model="spreadPart">
                                <SelectTrigger
                                    class="h-8 w-full"
                                    data-test="music-lyrics-spread-part"
                                >
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem :value="ALL"
                                        >All of them</SelectItem
                                    >
                                    <SelectItem
                                        v-for="part in parts"
                                        :key="part"
                                        :value="part || NONE"
                                    >
                                        {{ part || 'Not in a part' }}
                                    </SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                        <div class="grid gap-1">
                            <Label class="text-xs">From bar</Label>
                            <Input
                                v-model.number="fromBar"
                                type="number"
                                min="1"
                                class="h-8"
                                data-test="music-lyrics-spread-from"
                            />
                        </div>
                        <div class="grid gap-1">
                            <Label class="text-xs">Every (bars)</Label>
                            <Input
                                v-model.number="everyBars"
                                type="number"
                                min="0.25"
                                step="0.25"
                                class="h-8"
                                data-test="music-lyrics-spread-every"
                            />
                        </div>
                        <Button
                            size="sm"
                            class="col-span-2 sm:col-span-4"
                            data-test="music-lyrics-spread-go"
                            @click="doSpread"
                        >
                            Place them
                        </Button>
                    </div>
                </template>

                <p class="text-muted-foreground shrink-0 text-xs">
                    {{ placedCount }} of {{ lines.length }} lines placed. Saved
                    as you go.
                </p>
                <div class="flex shrink-0 items-center gap-1">
                    <Button
                        v-if="tab !== 'write'"
                        variant="ghost"
                        size="sm"
                        :disabled="!lines.length"
                        data-test="music-lyrics-fit-again"
                        @click="fitToSong"
                    >
                        <Wand2 /> Fit again
                    </Button>
                    <Button
                        variant="ghost"
                        size="sm"
                        :disabled="
                            tab === 'write' ? !text.trim() : !lines.length
                        "
                        data-test="music-lyrics-place"
                        @click="startPlacing()"
                    >
                        <Hand /> Tap along
                    </Button>
                    <Button
                        v-if="tab !== 'write'"
                        size="sm"
                        class="ml-auto"
                        data-test="music-lyrics-done"
                        @click="open = false"
                    >
                        Done
                    </Button>
                </div>
            </template>

            <!-- Tapping along -->
            <template v-else>
                <p class="text-muted-foreground text-center text-sm">
                    Tap when each line starts. The song keeps playing; Take back
                    steps back one line.
                </p>
                <p
                    v-if="order[next]?.part"
                    class="text-muted-foreground text-center text-xs font-semibold"
                >
                    {{ order[next].part }}
                </p>
                <p class="text-center text-xl font-semibold">
                    {{ order[next]?.text ?? '' }}
                </p>
                <p class="text-muted-foreground text-center text-sm">
                    {{ order[next + 1]?.text ?? '' }}
                </p>
                <button
                    type="button"
                    class="bg-primary text-primary-foreground h-24 touch-none rounded-xl text-lg font-semibold"
                    data-test="music-lyrics-tap"
                    @pointerdown.prevent="tap"
                >
                    Tap · {{ next }} of {{ order.length }}
                </button>
                <div class="grid grid-cols-2 gap-2">
                    <Button
                        variant="outline"
                        :disabled="next === 0"
                        data-test="music-lyrics-undo-tap"
                        @click="undoTap"
                    >
                        <Undo2 /> Take back
                    </Button>
                    <Button variant="outline" @click="stopPlacing">
                        <Square /> Stop here
                    </Button>
                </div>
            </template>
        </DialogContent>
    </Dialog>
</template>
