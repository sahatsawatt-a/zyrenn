<script setup lang="ts">
import {
    Circle,
    Download,
    LoaderCircle,
    Pause,
    Piano,
    Play,
    Redo2,
    Repeat,
    SlidersHorizontal,
    Square,
    Timer,
    Undo2,
    X,
} from '@lucide/vue';
import { computed, nextTick, ref } from 'vue';
import RangeField from '@/components/common/RangeField.vue';
import Tip from '@/components/common/Tip.vue';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from '@/components/ui/popover';
import { Switch } from '@/components/ui/switch';
import type { SongPlan } from '../composables/useSong';
import type { StudioPlan } from '../composables/useStudio';
import type { SoundMode } from '../engine/audioContext';
import { useLevel } from '../composables/useLevel';
import LatencyInfo from './LatencyInfo.vue';
import SongParts from './SongParts.vue';
import { tapped, tempoOf } from '@/features/music/lib/tapTempo';
import { CLICK_LEVELS, clickDb } from '@/features/music/lib/clickLevel';

// The song's controls along its top: play and record, where it is, its
// tempo, the metronome; behind Song, its beats to a bar, its bars and the
// count-in; then the device's delay, a MIDI keyboard, undo, and export.
const props = defineProps<{
    song: SongPlan;
    studio: StudioPlan;
    editable: boolean;
    exporting: boolean;
    /** How many of its bars an export has done. */
    exportedBars?: number;
}>();

// Simple shows what a song needs; Full every setting
const full = computed(() => useLevel().value !== 'simple');

const emit = defineEmits<{
    export: [kind: 'wav' | 'midi'];
    stopExport: [];
    mode: [mode: SoundMode];
}>();

const clamp = (value: number, least: number, most: number) =>
    Math.min(most, Math.max(least, Math.round(value) || least));

// A bar typed in the position box: "12", or "12.3" for its third beat
const typing = ref(false);
const typed = ref('');

const startTyping = () => {
    if (props.studio.playing.value) {
        return;
    }

    typed.value = props.studio.position.value;
    typing.value = true;
    void nextTick(() =>
        document
            .querySelector<HTMLInputElement>(
                '[data-test="music-position-input"]',
            )
            ?.select(),
    );
};

const goTo = () => {
    if (!typing.value) {
        return;
    }

    typing.value = false;
    const [bar, beat] = typed.value.split('.').map(Number);

    if (Number.isFinite(bar) && bar >= 1) {
        const beats = props.song.content.value.beats;
        props.studio.seek(
            (bar - 1) * beats + Math.min(beats, Math.max(1, beat || 1)) - 1,
        );
    }
};

/** A tempo change from the bar where Play starts (bar 2 at the earliest). */
const addTempo = () => {
    const content = props.song.content.value;
    const bar = Math.max(
        2,
        Math.floor(props.studio.startAt.value / content.beats) + 1,
    );

    if (!content.tempos.some((change) => change.bar === bar)) {
        content.tempos.push({ bar, bpm: content.tempo, ramp: false });
        content.tempos.sort((a, b) => a.bar - b.bar);
    }
};

const setTempo = (value: string | number) =>
    (props.song.content.value.tempo = clamp(Number(value), 30, 300));

// Tapped in time: from the second tap, the song goes at the taps' tempo
const taps = ref<number[]>([]);
const tap = () => {
    taps.value = tapped(taps.value, performance.now());
    const tempo = tempoOf(taps.value);

    if (tempo !== null) {
        setTempo(tempo);
    }
};
</script>

<template>
    <div
        class="flex flex-wrap items-center gap-1.5"
        data-test="music-transport"
    >
        <!-- Play and Pause (Space); Stop (Esc) goes back to where Play starts -->
        <Button
            :variant="studio.playing.value ? 'secondary' : 'default'"
            size="icon"
            :aria-label="studio.playing.value ? 'Pause' : 'Play'"
            :aria-pressed="studio.playing.value"
            data-test="music-play"
            @click="studio.toggle()"
        >
            <Pause v-if="studio.playing.value" />
            <Play v-else />
        </Button>
        <Button
            variant="outline"
            size="icon"
            aria-label="Stop"
            :disabled="!studio.playing.value && studio.paused.value === null"
            data-test="music-stop"
            @click="studio.stop()"
        >
            <Square />
        </Button>
        <Tip v-if="editable" text="Record what you play into the track (R)">
            <Button
                variant="outline"
                size="icon"
                aria-label="Record"
                :aria-pressed="studio.recording.value"
                data-test="music-record"
                @click="
                    studio.recording.value ? studio.stop() : studio.record()
                "
            >
                <Circle
                    class="text-destructive"
                    :class="{
                        'fill-destructive animate-pulse':
                            studio.recording.value,
                    }"
                />
            </Button>
        </Tip>

        <!-- Where it is; tapped while stopped, a bar to start from is typed -->
        <Input
            v-if="typing"
            v-model="typed"
            class="h-9 w-20 text-center font-mono tabular-nums"
            aria-label="Start from bar"
            placeholder="bar"
            data-test="music-position-input"
            @keydown.enter.prevent="goTo"
            @keydown.escape.prevent="typing = false"
            @blur="goTo"
        />
        <button
            v-else
            type="button"
            class="bg-muted min-w-14 cursor-text rounded-md px-2 py-1.5 text-center font-mono text-sm tabular-nums"
            :aria-label="`At ${studio.position.value}; type a bar to start from`"
            data-test="music-position"
            @click="startTyping"
        >
            {{ studio.position.value }}
        </button>
        <Button
            v-if="studio.loop.value"
            variant="secondary"
            size="sm"
            class="gap-1"
            :aria-label="`Going round bars ${studio.loop.value[0] / song.content.value.beats + 1} to ${studio.loop.value[1] / song.content.value.beats}; stop going round them`"
            data-test="music-loop-clear"
            @click="studio.loopRange(null)"
        >
            <Repeat />
            {{ studio.loop.value[0] / song.content.value.beats + 1 }}–{{
                studio.loop.value[1] / song.content.value.beats
            }}
            <X class="size-3.5" />
        </Button>

        <label class="flex items-center gap-1 text-sm">
            <Input
                type="number"
                class="h-9 w-20 tabular-nums"
                :min="30"
                :max="300"
                :model-value="song.content.value.tempo"
                :disabled="!editable"
                aria-label="Tempo, beats a minute"
                data-test="music-tempo"
                @change="setTempo(($event.target as HTMLInputElement).value)"
            />
            <Tip
                text="Beats a minute: how fast the song goes. 60 is slow, 120 is lively."
            >
                <span class="text-muted-foreground cursor-help max-sm:sr-only"
                    >bpm</span
                >
            </Tip>
        </label>

        <Tip text="Metronome">
            <Button
                variant="ghost"
                size="icon"
                aria-label="Metronome"
                :aria-pressed="song.content.value.metronome"
                :class="{ 'bg-accent': song.content.value.metronome }"
                :disabled="!editable"
                data-test="music-metronome"
                @click="
                    song.content.value.metronome = !song.content.value.metronome
                "
            >
                <Timer />
            </Button>
        </Tip>

        <Popover>
            <PopoverTrigger as-child>
                <Button
                    variant="ghost"
                    size="sm"
                    aria-label="Song"
                    data-test="music-song-settings"
                >
                    <SlidersHorizontal />
                    <span class="max-sm:sr-only">Song</span>
                </Button>
            </PopoverTrigger>
            <PopoverContent
                align="start"
                class="grid max-h-[70vh] w-80 gap-3 overflow-y-auto text-sm"
            >
                <div class="grid grid-cols-2 gap-2">
                    <div v-if="full" class="grid gap-1">
                        <Label for="music-beats">Beats a bar</Label>
                        <Input
                            id="music-beats"
                            type="number"
                            :min="2"
                            :max="7"
                            :model-value="song.content.value.beats"
                            :disabled="!editable"
                            data-test="music-beats"
                            @change="
                                song.content.value.beats = clamp(
                                    Number(
                                        ($event.target as HTMLInputElement)
                                            .value,
                                    ),
                                    2,
                                    7,
                                )
                            "
                        />
                    </div>
                    <div class="grid gap-1">
                        <Label for="music-bars">Bars</Label>
                        <Input
                            id="music-bars"
                            type="number"
                            :min="1"
                            :max="256"
                            :model-value="song.content.value.bars"
                            :disabled="!editable"
                            data-test="music-bars"
                            @change="
                                song.content.value.bars = clamp(
                                    Number(
                                        ($event.target as HTMLInputElement)
                                            .value,
                                    ),
                                    1,
                                    256,
                                )
                            "
                        />
                    </div>
                </div>
                <div v-if="full" class="grid gap-1">
                    <Label>Swing</Label>
                    <RangeField
                        v-model="song.content.value.swing"
                        label="Swing"
                        :min="0"
                        :max="1"
                        :step="0.05"
                        :disabled="!editable"
                        :format="
                            (v) =>
                                v === 0 ? 'Straight' : `${Math.round(v * 100)}%`
                        "
                        data-test="music-swing"
                    />
                </div>

                <!-- The tempo changing along the song -->
                <div v-if="full" class="grid gap-1.5" data-test="music-tempos">
                    <Label>Tempo changes</Label>
                    <div
                        v-for="(change, at) in song.content.value.tempos"
                        :key="at"
                        class="flex items-center gap-1.5 text-xs"
                        data-test="music-tempo-change"
                    >
                        <span class="text-muted-foreground">Bar</span>
                        <Input
                            v-model.number="change.bar"
                            type="number"
                            class="h-8 w-14"
                            :min="2"
                            :max="song.content.value.bars"
                            aria-label="From bar"
                        />
                        <Input
                            v-model.number="change.bpm"
                            type="number"
                            class="h-8 w-16"
                            :min="30"
                            :max="300"
                            aria-label="Tempo"
                        />
                        <span class="text-muted-foreground">bpm</span>
                        <label class="ml-auto flex items-center gap-1">
                            <span>Glide</span>
                            <Switch v-model="change.ramp" />
                        </label>
                        <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label="Take the change away"
                            @click="song.content.value.tempos.splice(at, 1)"
                        >
                            <X />
                        </Button>
                    </div>
                    <Button
                        v-if="editable"
                        variant="outline"
                        size="sm"
                        data-test="music-tempo-add"
                        @click="addTempo"
                    >
                        Change the tempo from bar
                        {{
                            Math.max(
                                2,
                                Math.floor(
                                    studio.startAt.value /
                                        song.content.value.beats,
                                ) + 1,
                            )
                        }}
                    </Button>
                </div>

                <div class="flex items-center justify-between gap-2">
                    <span>Clicks before recording</span>
                    <div
                        class="bg-muted flex gap-0.5 rounded-md p-0.5"
                        role="group"
                        aria-label="Bars of clicks before recording"
                        data-test="music-count-in"
                    >
                        <button
                            v-for="bars in [0, 1, 2, 4]"
                            :key="bars"
                            type="button"
                            class="rounded px-2 py-0.5 text-xs font-medium tabular-nums transition-colors"
                            :class="
                                studio.countIn.value === bars
                                    ? 'bg-background shadow-sm'
                                    : 'text-muted-foreground hover:text-foreground'
                            "
                            :aria-pressed="studio.countIn.value === bars"
                            :data-test="`music-count-in-${bars}`"
                            @click="studio.countIn.value = bars"
                        >
                            {{
                                bars === 0
                                    ? 'Off'
                                    : `${bars} bar${bars > 1 ? 's' : ''}`
                            }}
                        </button>
                    </div>
                </div>

                <div class="flex items-center justify-between gap-2">
                    <span>Click volume</span>
                    <div
                        class="bg-muted flex gap-0.5 rounded-md p-0.5"
                        role="group"
                        aria-label="How loud the clicks are"
                        data-test="music-click-level"
                    >
                        <button
                            v-for="level in CLICK_LEVELS"
                            :key="level.name"
                            type="button"
                            class="rounded px-2 py-0.5 text-xs font-medium transition-colors"
                            :class="
                                clickDb(studio.clickLevel.value) === level.db
                                    ? 'bg-background shadow-sm'
                                    : 'text-muted-foreground hover:text-foreground'
                            "
                            :aria-pressed="
                                clickDb(studio.clickLevel.value) === level.db
                            "
                            :data-test="`music-click-level-${level.name}`"
                            @click="studio.clickLevel.value = level.db"
                        >
                            {{ level.label }}
                        </button>
                    </div>
                </div>

                <!-- Tapped in time: the song takes the tempo of the taps -->
                <div class="flex items-center justify-between gap-2">
                    <span>Tap the tempo</span>
                    <Button
                        variant="outline"
                        size="sm"
                        class="h-7 min-w-24 px-2 text-xs tabular-nums"
                        :disabled="!editable"
                        data-test="music-tap-tempo"
                        @click="tap"
                    >
                        {{ taps.length > 1 ? `${tempoOf(taps)} bpm` : 'Tap' }}
                    </Button>
                </div>
            </PopoverContent>
        </Popover>

        <SongParts
            v-if="editable && full"
            :content="song.content.value"
            :studio="studio"
            :track="studio.track.value?.id ?? null"
        />

        <div class="ml-auto flex items-center gap-1">
            <LatencyInfo :studio="studio" @mode="emit('mode', $event)" />
            <Tip
                :text="
                    studio.midi.value.length
                        ? `Listening to ${studio.midi.value.join(', ')}`
                        : 'Play from a MIDI keyboard'
                "
            >
                <Button
                    variant="ghost"
                    size="icon"
                    aria-label="MIDI keyboard"
                    :class="{ 'bg-accent': studio.midi.value.length }"
                    data-test="music-midi"
                    @click="studio.connectMidi()"
                >
                    <Piano />
                </Button>
            </Tip>
            <template v-if="editable">
                <Tip text="Undo (Ctrl+Z)">
                    <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Undo"
                        @click="song.undo()"
                    >
                        <Undo2 />
                    </Button>
                </Tip>
                <Tip text="Redo (Ctrl+Shift+Z)">
                    <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Redo"
                        @click="song.redo()"
                    >
                        <Redo2 />
                    </Button>
                </Tip>
            </template>
            <!-- The song out: its sound to the Drive, or a MIDI file -->
            <Button
                v-if="exporting"
                variant="outline"
                size="sm"
                aria-label="Stop the export"
                data-test="music-export-stop"
                @click="emit('stopExport')"
            >
                <LoaderCircle class="animate-spin" />
                <span data-test="music-export-progress"
                    >{{ exportedBars ?? 0 }} /
                    {{ song.content.value.bars }} bars</span
                >
                <X />
            </Button>
            <DropdownMenu v-else>
                <DropdownMenuTrigger as-child>
                    <Button
                        variant="outline"
                        size="sm"
                        aria-label="Export"
                        data-test="music-export"
                    >
                        <Download />
                        <span class="max-sm:sr-only">Export</span>
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                    <DropdownMenuItem
                        v-if="editable"
                        data-test="music-export-wav"
                        @select="emit('export', 'wav')"
                    >
                        Its sound, to the Drive (.wav)
                    </DropdownMenuItem>
                    <DropdownMenuItem
                        v-if="full"
                        data-test="music-export-midi"
                        @select="emit('export', 'midi')"
                    >
                        Its notes, for other music apps (.mid)
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
        </div>
    </div>
</template>
