<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import RangeField from '@/components/common/RangeField.vue';
import { Label } from '@/components/ui/label';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import MasterChainControls from './MasterChainControls.vue';
import LoudnessReadout from './LoudnessReadout.vue';
import TuningPanel from './TuningPanel.vue';
import type { Studio } from '../../engine/studio';
import {
    ECHO_TIMES,
    echoRepeats,
    masterLevel,
    roomSeconds,
} from '../../lib/mix';
import type { SongContent } from '../../lib/song';

// What the whole song shares: how loud it is, how long the room rings, and what
// the echo does.

const props = defineProps<{
    content: SongContent;
    editable: boolean;
    // For its meters; without them, only its settings
    studio?: Studio;
    playing?: boolean;
}>();

const db = (value: number) => `${value > 0 ? '+' : ''}${value} dB`;
const seconds = (value: number) => `${value.toFixed(1)} s`;
const percent = (value: number) => `${Math.round(value * 100)}%`;

// Remaking the room takes a moment: done when the slider is let go, not on each
// step of the way
const room = ref(roomSeconds(props.content));
watch(
    () => roomSeconds(props.content),
    (now) => (room.value = now),
);

const fx = () => (props.content.fx ??= {});

const echoTime = computed({
    get: () => String(props.content.fx?.echo ?? 'fixed'),
    set: (value: string) => {
        if (value === 'fixed') {
            delete fx().echo;
        } else {
            fx().echo = Number(value);
        }
    },
});
</script>

<template>
    <div class="grid gap-4" data-test="music-master">
        <LoudnessReadout
            v-if="studio"
            :content="content"
            :editable="editable"
            :studio="studio"
            :playing="Boolean(playing)"
        />
        <section class="grid gap-1">
            <Label>Whole song</Label>
            <RangeField
                :model-value="masterLevel(content)"
                label="Whole song"
                :min="-24"
                :max="12"
                :step="0.5"
                :format="db"
                :disabled="!editable"
                data-test="music-master-level"
                @update:model-value="content.master = $event"
            />
        </section>
        <section class="grid gap-1">
            <Label>Reverb length</Label>
            <RangeField
                v-model="room"
                label="Reverb length"
                :min="0.2"
                :max="10"
                :step="0.1"
                :format="seconds"
                :disabled="!editable"
                data-test="music-room"
                @change="fx().room = $event"
            />
        </section>
        <section class="grid gap-2">
            <div class="grid gap-1">
                <Label>Echo time</Label>
                <Select v-model="echoTime" :disabled="!editable">
                    <SelectTrigger class="w-full" data-test="music-echo-time">
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="fixed">
                            A quarter second
                        </SelectItem>
                        <SelectItem
                            v-for="one in ECHO_TIMES"
                            :key="one.value"
                            :value="String(one.value)"
                        >
                            {{ one.label }}
                        </SelectItem>
                    </SelectContent>
                </Select>
            </div>
            <div class="grid gap-1">
                <Label>Echo repeats</Label>
                <RangeField
                    :model-value="echoRepeats(content)"
                    label="Echo repeats"
                    :min="0"
                    :max="0.9"
                    :step="0.05"
                    :format="percent"
                    :disabled="!editable"
                    data-test="music-echo-repeats"
                    @update:model-value="fx().repeats = $event"
                />
            </div>
        </section>
        <MasterChainControls
            :holder="content"
            field="mastering"
            named="Master"
            :editable="editable"
            :reading="studio ? () => studio!.masterReduction : undefined"
            :playing="Boolean(playing)"
        />
        <TuningPanel :content="content" :editable="editable" />
    </div>
</template>
