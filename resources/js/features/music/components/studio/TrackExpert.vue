<script setup lang="ts">
import { computed, ref } from 'vue';
import RangeField from '@/components/common/RangeField.vue';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { uploadToDrive } from '@/lib/drive';
import type { DriveFile } from '@/lib/drive';
import { USUAL_SYNTH } from '../../engine/instruments';
import { SWING_PRESETS } from '../../lib/perform';
import type { AutoLane, SongContent, Track } from '../../lib/song';
import SoundSource from '../SoundSource.vue';
import LevelLane from './LevelLane.vue';

// What an expert reaches for on a track, each folded away until it is switched on:
// a filter, settings drawn over the song, its groove and pedal, and its own synth
// or sample.

const props = defineProps<{
    track: Track;
    content: SongContent;
    editable: boolean;
}>();

const percent = (value: number) => `${Math.round(value * 100)}%`;
const hz = (value: number) =>
    value >= 1000 ? `${(value / 1000).toFixed(1)} kHz` : `${value} Hz`;
const seconds = (value: number) =>
    value < 1 ? `${Math.round(value * 1000)} ms` : `${value.toFixed(1)} s`;
const side = (value: number) =>
    value === 0
        ? 'Middle'
        : `${Math.round(Math.abs(value) * 100)}% ${value < 0 ? 'left' : 'right'}`;

// ---- Filter
const filterOn = computed({
    get: () => Boolean(props.track.filter?.on),
    set: (on: boolean) => {
        props.track.filter = {
            type: 'lowpass',
            freq: 2000,
            q: 1,
            ...props.track.filter,
            on,
        };
    },
});

// ---- Settings drawn over the song
const LANES = computed(() => [
    {
        key: 'pan' as AutoLane,
        label: 'Left or right',
        top: 1,
        bottom: -1,
        step: 0.05,
        say: side,
        hint: '',
    },
    {
        key: 'reverb' as AutoLane,
        label: 'Reverb',
        top: 1,
        bottom: 0,
        step: 0.05,
        say: percent,
        hint: '',
    },
    {
        key: 'delay' as AutoLane,
        label: 'Echo',
        top: 1,
        bottom: 0,
        step: 0.05,
        say: percent,
        hint: '',
    },
    ...(props.track.filter?.on
        ? [
              {
                  key: 'filter' as AutoLane,
                  label: 'Filter',
                  top: 20000,
                  bottom: 20,
                  step: 20,
                  say: hz,
                  hint: '',
              },
          ]
        : []),
]);
const lane = ref<AutoLane>('pan');
const shownLane = computed(
    () => LANES.value.find((one) => one.key === lane.value) ?? LANES.value[0],
);

// ---- Groove
const grooveOn = computed({
    get: () => Boolean(props.track.groove),
    set: (on: boolean) => {
        props.track.groove = on ? { swing: 0.5, grid: 16 } : undefined;
    },
});
const grid = computed({
    get: () => String(props.track.groove?.grid ?? 16),
    set: (value: string) => {
        props.track.groove = {
            ...props.track.groove,
            grid: Number(value) as 8 | 16,
        };
    },
});
const setGroove = (name: 'swing' | 'timing' | 'velocity', value: number) => {
    props.track.groove = { ...props.track.groove, [name]: value };
};
const reroll = () => {
    props.track.groove = {
        ...props.track.groove,
        seed: (props.track.groove?.seed ?? 0) + 1,
    };
};

// ---- Pedal, a bar at a time
const barsToShow = computed(() =>
    Array.from({ length: props.content.bars }, (_, at) => at),
);
const pedalDown = (bar: number) =>
    (props.track.pedal ?? []).some(
        ([from]) => from === bar * props.content.beats,
    );
const togglePedal = (bar: number) => {
    const from = bar * props.content.beats;
    const others = (props.track.pedal ?? []).filter(([one]) => one !== from);

    props.track.pedal = pedalDown(bar)
        ? others
        : [
              ...others,
              [from, from + props.content.beats] as [number, number],
          ].sort((a, b) => a[0] - b[0]);
};

// ---- Its own synth
const synth = computed(() => ({ ...USUAL_SYNTH, ...props.track.synth }));
const setSynth = (name: string, value: number | string) => {
    props.track.synth = { ...synth.value, [name]: value };
};
const SYNTH_ROWS = [
    { name: 'voices', label: 'Oscillators stacked', min: 1, max: 8, step: 1 },
    {
        name: 'spread',
        label: 'How far apart (cents)',
        min: 0,
        max: 100,
        step: 1,
    },
    {
        name: 'attack',
        label: 'Attack',
        min: 0.001,
        max: 2,
        step: 0.001,
        say: seconds,
    },
    {
        name: 'decay',
        label: 'Decay',
        min: 0.001,
        max: 2,
        step: 0.001,
        say: seconds,
    },
    {
        name: 'sustain',
        label: 'Sustain',
        min: 0,
        max: 1,
        step: 0.01,
        say: percent,
    },
    {
        name: 'release',
        label: 'Release',
        min: 0.001,
        max: 5,
        step: 0.001,
        say: seconds,
    },
    {
        name: 'cutoff',
        label: 'Filter cutoff',
        min: 20,
        max: 12000,
        step: 10,
        say: hz,
    },
    {
        name: 'resonance',
        label: 'Filter resonance',
        min: 0.1,
        max: 18,
        step: 0.1,
    },
    {
        name: 'sweep',
        label: 'Filter sweep (octaves)',
        min: 0,
        max: 8,
        step: 0.1,
    },
    { name: 'wobble', label: 'Vibrato depth', min: 0, max: 2, step: 0.01 },
    {
        name: 'wobbleRate',
        label: 'Vibrato speed (Hz)',
        min: 0.1,
        max: 20,
        step: 0.1,
    },
] as const;

// ---- Its own sample
const source = ref<InstanceType<typeof SoundSource> | null>(null);
const useSample = async (chosen: File | DriveFile) => {
    const kept = chosen instanceof File ? await uploadToDrive(chosen) : chosen;

    if (!kept) {
        return;
    }

    props.track.sampler = {
        root: 60,
        attack: 0.002,
        release: 0.1,
        ...props.track.sampler,
        file: kept.ref_id,
    };
};
const setSampler = (name: 'root' | 'attack' | 'release', value: number) => {
    if (props.track.sampler) {
        props.track.sampler = { ...props.track.sampler, [name]: value };
    }
};
const hasNotes = computed(
    () => props.track.kind !== 'audio' && props.track.kind !== 'noise',
);
</script>

<template>
    <div class="grid gap-3 border-t pt-3" data-test="music-track-expert">
        <!-- Its own synth -->
        <section
            v-if="track.instrument === 'synth'"
            class="grid gap-1.5"
            data-test="music-synth"
        >
            <Label>Your own synth</Label>
            <div class="grid gap-0.5">
                <span class="text-muted-foreground text-xs">Wave</span>
                <Select
                    :model-value="synth.wave"
                    :disabled="!editable"
                    @update:model-value="setSynth('wave', String($event))"
                >
                    <SelectTrigger class="w-full" data-test="music-synth-wave">
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="sine">Sine</SelectItem>
                        <SelectItem value="triangle">Triangle</SelectItem>
                        <SelectItem value="sawtooth">Sawtooth</SelectItem>
                        <SelectItem value="square">Square</SelectItem>
                    </SelectContent>
                </Select>
            </div>
            <div v-for="row in SYNTH_ROWS" :key="row.name" class="grid gap-0.5">
                <span class="text-muted-foreground text-xs">{{
                    row.label
                }}</span>
                <RangeField
                    :model-value="synth[row.name]"
                    :label="row.label"
                    :min="row.min"
                    :max="row.max"
                    :step="row.step"
                    :format="'say' in row ? row.say : undefined"
                    :disabled="!editable"
                    :data-test="`music-synth-${row.name}`"
                    @update:model-value="setSynth(row.name, $event)"
                />
            </div>
        </section>

        <!-- Its own sample -->
        <section
            v-if="track.instrument === 'sampler'"
            class="grid gap-1.5"
            data-test="music-sampler"
        >
            <Label>Your own sample</Label>
            <p class="text-muted-foreground text-xs">
                {{
                    track.sampler
                        ? 'Plays your file across the keys.'
                        : 'Choose a sound to play across the keys.'
                }}
            </p>
            <template v-if="editable">
                <SoundSource ref="source" @chosen="useSample" />
                <div class="flex flex-wrap gap-2">
                    <Button
                        variant="outline"
                        size="sm"
                        data-test="music-sampler-upload"
                        @click="source?.openDevice()"
                    >
                        Upload a sound
                    </Button>
                    <Button
                        variant="outline"
                        size="sm"
                        data-test="music-sampler-drive"
                        @click="source?.openDrive()"
                    >
                        From the Drive
                    </Button>
                </div>
            </template>
            <template v-if="track.sampler">
                <div class="grid gap-0.5">
                    <span class="text-muted-foreground text-xs">
                        The key it sounds as recorded
                    </span>
                    <RangeField
                        :model-value="track.sampler.root"
                        label="Root key"
                        :min="24"
                        :max="96"
                        :step="1"
                        :disabled="!editable"
                        @update:model-value="setSampler('root', $event)"
                    />
                </div>
                <div class="grid gap-0.5">
                    <span class="text-muted-foreground text-xs">Attack</span>
                    <RangeField
                        :model-value="track.sampler.attack"
                        label="Attack"
                        :min="0"
                        :max="2"
                        :step="0.001"
                        :format="seconds"
                        :disabled="!editable"
                        @update:model-value="setSampler('attack', $event)"
                    />
                </div>
                <div class="grid gap-0.5">
                    <span class="text-muted-foreground text-xs">Release</span>
                    <RangeField
                        :model-value="track.sampler.release"
                        label="Release"
                        :min="0"
                        :max="5"
                        :step="0.01"
                        :format="seconds"
                        :disabled="!editable"
                        @update:model-value="setSampler('release', $event)"
                    />
                </div>
            </template>
        </section>

        <!-- Filter -->
        <section class="grid gap-2">
            <label class="flex items-center justify-between gap-2">
                <Label>Filter</Label>
                <Switch
                    v-model="filterOn"
                    :disabled="!editable"
                    data-test="music-filter"
                />
            </label>
            <div v-if="track.filter?.on" class="grid gap-1.5">
                <Select v-model="track.filter.type" :disabled="!editable">
                    <SelectTrigger class="w-full" data-test="music-filter-type">
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="lowpass"
                            >Low-pass: keeps the lows</SelectItem
                        >
                        <SelectItem value="highpass"
                            >High-pass: keeps the highs</SelectItem
                        >
                    </SelectContent>
                </Select>
                <div class="grid gap-0.5">
                    <span class="text-muted-foreground text-xs">Frequency</span>
                    <RangeField
                        v-model="track.filter.freq"
                        label="Filter frequency"
                        :min="20"
                        :max="20000"
                        :step="10"
                        :format="hz"
                        :disabled="!editable"
                        data-test="music-filter-freq"
                    />
                </div>
                <div class="grid gap-0.5">
                    <span class="text-muted-foreground text-xs"
                        >Resonance (Q)</span
                    >
                    <RangeField
                        v-model="track.filter.q"
                        label="Filter resonance"
                        :min="0.1"
                        :max="18"
                        :step="0.1"
                        :disabled="!editable"
                    />
                </div>
            </div>
        </section>

        <!-- Drawn over the song -->
        <section class="grid gap-1.5">
            <Label>Draw a setting over the song</Label>
            <Select v-model="lane" :disabled="!editable">
                <SelectTrigger class="w-full" data-test="music-auto-lane">
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    <SelectItem
                        v-for="one in LANES"
                        :key="one.key"
                        :value="one.key"
                    >
                        {{ one.label }}
                    </SelectItem>
                </SelectContent>
            </Select>
            <LevelLane
                :key="shownLane.key"
                :track="track"
                :content="content"
                :editable="editable"
                :lane="shownLane.key"
                :top="shownLane.top"
                :bottom="shownLane.bottom"
                :step="shownLane.step"
                :say="shownLane.say"
            />
        </section>

        <template v-if="hasNotes">
            <!-- Groove -->
            <section class="grid gap-2">
                <label class="flex items-center justify-between gap-2">
                    <Label>Its own groove</Label>
                    <Switch
                        v-model="grooveOn"
                        :disabled="!editable"
                        data-test="music-groove"
                    />
                </label>
                <div v-if="track.groove" class="grid gap-1.5">
                    <div class="flex flex-wrap gap-1">
                        <Button
                            v-for="one in SWING_PRESETS"
                            :key="one.label"
                            variant="outline"
                            size="sm"
                            :disabled="!editable"
                            :data-test="`music-swing-${one.label}`"
                            @click="setGroove('swing', one.swing)"
                        >
                            {{ one.label }}
                        </Button>
                    </div>
                    <div class="grid gap-0.5">
                        <span class="text-muted-foreground text-xs">Swing</span>
                        <RangeField
                            :model-value="track.groove.swing ?? 0.5"
                            label="Swing"
                            :min="0.5"
                            :max="0.8"
                            :step="0.01"
                            :format="percent"
                            :disabled="!editable"
                            data-test="music-swing"
                            @update:model-value="setGroove('swing', $event)"
                        />
                    </div>
                    <div class="grid gap-0.5">
                        <span class="text-muted-foreground text-xs"
                            >What swings</span
                        >
                        <Select v-model="grid" :disabled="!editable">
                            <SelectTrigger class="w-full">
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="16">Sixteenths</SelectItem>
                                <SelectItem value="8">Eighths</SelectItem>
                            </SelectContent>
                        </Select>
                    </div>
                    <div class="grid gap-0.5">
                        <span class="text-muted-foreground text-xs"
                            >Loose timing</span
                        >
                        <RangeField
                            :model-value="track.groove.timing ?? 0"
                            label="Loose timing"
                            :min="0"
                            :max="60"
                            :step="1"
                            :format="(value) => `${value} ms`"
                            :disabled="!editable"
                            @update:model-value="setGroove('timing', $event)"
                        />
                    </div>
                    <div class="grid gap-0.5">
                        <span class="text-muted-foreground text-xs"
                            >Loose loudness</span
                        >
                        <RangeField
                            :model-value="track.groove.velocity ?? 0"
                            label="Loose loudness"
                            :min="0"
                            :max="1"
                            :step="0.01"
                            :format="percent"
                            :disabled="!editable"
                            @update:model-value="setGroove('velocity', $event)"
                        />
                    </div>
                    <Button
                        variant="outline"
                        size="sm"
                        :disabled="!editable"
                        data-test="music-groove-reroll"
                        @click="reroll"
                    >
                        Roll the chances again
                    </Button>
                </div>
            </section>

            <!-- Pedal -->
            <section v-if="track.kind === 'notes'" class="grid gap-1.5">
                <Label>Sustain pedal, by bar</Label>
                <div class="flex flex-wrap gap-1" data-test="music-pedal">
                    <Button
                        v-for="bar in barsToShow"
                        :key="bar"
                        size="icon-sm"
                        :variant="pedalDown(bar) ? 'default' : 'outline'"
                        :aria-pressed="pedalDown(bar)"
                        :aria-label="`Pedal down in bar ${bar + 1}`"
                        :disabled="!editable"
                        @click="togglePedal(bar)"
                    >
                        {{ bar + 1 }}
                    </Button>
                </div>
            </section>
        </template>
    </div>
</template>
