<script setup lang="ts">
import { useRafFn } from '@vueuse/core';
import { Hand, Minus, Play, Plus, Square, Undo2, X } from '@lucide/vue';
import { computed, ref, watch } from 'vue';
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
import type { StudioPlan } from '../composables/useStudio';
import {
    ordered,
    partsOf,
    placeOf,
    readLyrics,
    readPlace,
    spread,
    writeLyrics,
} from '../lib/lyrics';
import { barBeat } from '../lib/song';
import type { Lyric, SongContent } from '../lib/song';

// The words to sing -- the song's people's own -- written or pasted here a
// line each, in parts by "[Chorus]" or a blank line. Then placed: by tapping
// along as the song plays (from any line, a tap taken back if it was wrong),
// spread evenly over the bars, or each line by its bar and beat and nudged.
// Any line can be heard from where it is. A line kept as it was keeps its
// place; a new or changed one waits to be placed.
const props = defineProps<{ content: SongContent; studio: StudioPlan }>();
const open = defineModel<boolean>('open', { required: true });

const tab = ref<'write' | 'place'>('write');
const text = ref('');
const field = ref<HTMLTextAreaElement | null>(null);

const lines = computed(() => props.content.lyrics);
const keepLines = (now: Lyric[]) => {
    props.content.lyrics = ordered(now);
};

/** What is written taken in: its lines, those unchanged keeping their places. */
const keep = () => {
    if (tab.value === 'write') {
        keepLines(readLyrics(text.value, props.content.lyrics));
    }
};

watch(
    open,
    (now) => {
        if (now) {
            text.value = writeLyrics(props.content.lyrics);
            tab.value = props.content.lyrics.length ? 'place' : 'write';
        }
    },
    { immediate: true },
);

const showTab = (now: 'write' | 'place') => {
    if (now === tab.value) {
        return;
    }

    keep();
    text.value = writeLyrics(props.content.lyrics);
    tab.value = now;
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
    tab.value = 'place';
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
                    Write or paste them a line each, then place them along the
                    song.
                </DialogDescription>
            </DialogHeader>

            <template v-if="!placing">
                <SegmentTabs
                    :model-value="tab"
                    :options="[
                        {
                            value: 'write',
                            label: 'Write',
                            test: 'music-lyrics-tab-write',
                        },
                        {
                            value: 'place',
                            label: 'Place',
                            test: 'music-lyrics-tab-place',
                        },
                    ]"
                    label="Write the words, or place them"
                    @update:model-value="showTab($event as 'write' | 'place')"
                />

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

                <p class="text-muted-foreground text-xs">
                    {{ placedCount }} of {{ lines.length }} lines placed.
                    Tapping starts from bar
                    {{ barBeat(studio.startAt.value, content.beats) }}, or the
                    line before the one you tap from.
                </p>
                <Button
                    :disabled="tab === 'write' ? !text.trim() : !lines.length"
                    data-test="music-lyrics-place"
                    @click="startPlacing()"
                >
                    <Hand /> Tap along to place them
                </Button>
            </template>

            <!-- Tapping along -->
            <template v-else>
                <p class="text-muted-foreground text-center text-sm">
                    Tap as each line starts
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
