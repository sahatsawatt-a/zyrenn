<script setup lang="ts">
import { computed } from 'vue';
import RangeField from '@/components/common/RangeField.vue';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { kicksOf } from '../../lib/mix';
import { INSTRUMENTS } from '../../lib/song';
import type { SongContent, Track } from '../../lib/song';
import type { Studio } from '../../engine/studio';
import LevelLane from './LevelLane.vue';
import MasterChainControls from './MasterChainControls.vue';
import TrackExpert from './TrackExpert.vue';

// All one track's sound, top to bottom in the order it goes through it. Beside
// the console on a computer; a sheet of its own on a tablet or a phone.

const props = defineProps<{
    track: Track;
    content: SongContent;
    editable: boolean;
    // For reading what it takes off; without them, only its settings
    studio?: Studio;
    playing?: boolean;
}>();

const percent = (value: number) => `${Math.round(value * 100)}%`;
const db = (value: number) => `${value > 0 ? '+' : ''}${value} dB`;
const side = (value: number) =>
    value === 0
        ? 'Middle'
        : `${Math.round(Math.abs(value) * 100)}% ${value < 0 ? 'left' : 'right'}`;

const BANDS = [
    { key: 'low', label: 'Low' },
    { key: 'mid', label: 'Middle' },
    { key: 'high', label: 'High' },
] as const;

const band = (key: 'low' | 'mid' | 'high') => props.track.eq?.[key] ?? 0;

const setBand = (key: 'low' | 'mid' | 'high', value: number) => {
    props.track.eq = {
        low: props.track.eq?.low ?? 0,
        mid: props.track.eq?.mid ?? 0,
        high: props.track.eq?.high ?? 0,
        [key]: value,
    };
};

const shaped = computed(() => BANDS.some(({ key }) => band(key) !== 0));

const hasKicks = computed(() => kicksOf(props.content).length > 0);

const buses = computed(() => props.content.buses ?? []);

// Where it goes, by a Select that can't hold nothing
const goesTo = computed({
    get: () => props.track.output ?? 'master',
    set: (id: string) => {
        props.track.output = id === 'master' ? undefined : id;
    },
});

const sendTo = (bus: string) =>
    props.track.sends?.find((one) => one.bus === bus)?.level ?? 0;

const setSend = (bus: string, level: number) => {
    const others = (props.track.sends ?? []).filter((one) => one.bus !== bus);

    props.track.sends = level > 0 ? [...others, { bus, level }] : others;
};

// What its compressor can listen to: any other track
const others = computed(() =>
    props.content.tracks
        .filter((one) => one.id !== props.track.id)
        .map((one) => ({ id: one.id, name: one.name })),
);
</script>

<template>
    <div class="grid gap-4" data-test="music-inspector">
        <div
            class="grid gap-2"
            :class="track.kind === 'audio' ? '' : 'grid-cols-2'"
        >
            <div class="grid gap-1">
                <Label :for="`studio-name-${track.id}`">Name</Label>
                <Input
                    :id="`studio-name-${track.id}`"
                    v-model="track.name"
                    :disabled="!editable"
                    maxlength="60"
                />
            </div>
            <div v-if="track.kind !== 'audio'" class="grid gap-1">
                <Label>
                    {{ track.kind === 'noise' ? 'Sound' : 'Instrument' }}
                </Label>
                <Select v-model="track.instrument" :disabled="!editable">
                    <SelectTrigger class="w-full">
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem
                            v-for="one in INSTRUMENTS[track.kind]"
                            :key="one.value"
                            :value="one.value"
                        >
                            {{ one.label }}
                        </SelectItem>
                    </SelectContent>
                </Select>
            </div>
        </div>

        <section class="grid gap-2">
            <h3 class="text-sm font-medium">Level</h3>
            <div class="grid gap-1">
                <Label>Loudness</Label>
                <RangeField
                    v-model="track.volume"
                    label="Loudness"
                    :min="-40"
                    :max="6"
                    :step="0.5"
                    :format="db"
                    :disabled="!editable"
                    data-test="music-inspector-volume"
                />
            </div>
            <div class="grid gap-1">
                <Label>Left or right</Label>
                <RangeField
                    v-model="track.pan"
                    label="Left or right"
                    :min="-1"
                    :max="1"
                    :step="0.01"
                    :format="side"
                    :disabled="!editable"
                />
            </div>
        </section>

        <section class="grid gap-2">
            <div class="flex items-center justify-between">
                <h3 class="text-sm font-medium">EQ</h3>
                <Button
                    v-if="shaped && editable"
                    variant="ghost"
                    size="sm"
                    data-test="music-eq-flat"
                    @click="track.eq = { low: 0, mid: 0, high: 0 }"
                >
                    Flat
                </Button>
            </div>
            <div v-for="{ key, label } in BANDS" :key="key" class="grid gap-1">
                <Label>{{ label }}</Label>
                <RangeField
                    :model-value="band(key)"
                    :label="`EQ ${label}`"
                    :min="-15"
                    :max="15"
                    :step="0.5"
                    :format="db"
                    :disabled="!editable"
                    :data-test="`music-eq-${key}`"
                    @update:model-value="setBand(key, $event)"
                />
            </div>
        </section>

        <section class="grid gap-2">
            <h3 class="text-sm font-medium">Dynamics</h3>
            <div class="grid gap-1">
                <Label>Compressor</Label>
                <RangeField
                    :model-value="track.comp ?? 0"
                    label="Compressor"
                    :min="0"
                    :max="1"
                    :step="0.05"
                    :format="percent"
                    :disabled="!editable"
                    data-test="music-comp"
                    @update:model-value="track.comp = $event"
                />
                <p class="text-muted-foreground text-xs">
                    Evens out loud and soft notes. Adds 6 ms of delay while on.
                </p>
            </div>
            <div v-if="track.kind !== 'drums'" class="grid gap-1">
                <Label>Duck under the kick</Label>
                <RangeField
                    :model-value="track.duck ?? 0"
                    label="Duck under the kick"
                    :min="0"
                    :max="1"
                    :step="0.05"
                    :format="percent"
                    :disabled="!editable || !hasKicks"
                    data-test="music-duck"
                    @update:model-value="track.duck = $event"
                />
                <p v-if="!hasKicks" class="text-muted-foreground text-xs">
                    This song has no kick to duck under yet.
                </p>
            </div>
        </section>

        <section class="grid gap-2">
            <h3 class="text-sm font-medium">Space</h3>
            <div class="grid gap-1">
                <Label>Reverb</Label>
                <RangeField
                    v-model="track.reverb"
                    label="Reverb"
                    :min="0"
                    :max="1"
                    :step="0.05"
                    :format="percent"
                    :disabled="!editable"
                    data-test="music-inspector-reverb"
                />
            </div>
            <div class="grid gap-1">
                <Label>Echo</Label>
                <RangeField
                    v-model="track.delay"
                    label="Echo"
                    :min="0"
                    :max="1"
                    :step="0.05"
                    :format="percent"
                    :disabled="!editable"
                    data-test="music-inspector-echo"
                />
            </div>
            <p class="text-muted-foreground text-xs">
                How long they ring is set for the whole song, under Master.
            </p>
        </section>

        <section class="grid gap-2">
            <h3 class="text-sm font-medium">Loudness over time</h3>
            <LevelLane :track="track" :content="content" :editable="editable" />
        </section>

        <!-- Every setting of its own, and where it goes -->
        <section v-if="buses.length" class="grid gap-2 border-t pt-3">
            <div class="grid gap-1">
                <Label>Goes to</Label>
                <Select v-model="goesTo" :disabled="!editable">
                    <SelectTrigger class="w-full" data-test="music-goes-to">
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="master">Master</SelectItem>
                        <SelectItem
                            v-for="bus in buses"
                            :key="bus.id"
                            :value="bus.id"
                        >
                            {{ bus.name }}
                        </SelectItem>
                    </SelectContent>
                </Select>
            </div>
            <div v-for="bus in buses" :key="bus.id" class="grid gap-0.5">
                <span class="text-muted-foreground text-xs">
                    Send to {{ bus.name }}
                </span>
                <RangeField
                    :model-value="sendTo(bus.id)"
                    :label="`Send to ${bus.name}`"
                    :min="0"
                    :max="1"
                    :step="0.01"
                    :format="percent"
                    :disabled="!editable"
                    :data-test="`music-send-${bus.id}`"
                    @update:model-value="setSend(bus.id, $event)"
                />
            </div>
        </section>
        <TrackExpert :track="track" :content="content" :editable="editable" />
        <MasterChainControls
            :holder="track"
            field="chain"
            :editable="editable"
            :playing="Boolean(playing)"
            :reading="studio ? () => studio!.trackTaken(track.id) : undefined"
            :keys="others"
        />
    </div>
</template>
