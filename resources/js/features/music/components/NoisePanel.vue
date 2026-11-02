<script setup lang="ts">
import RangeField from '@/components/common/RangeField.vue';
import { Label } from '@/components/ui/label';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { INSTRUMENTS } from '../lib/song';
import type { Track } from '../lib/song';

// A background track's whole control: on or off, which sound, how loud.
defineProps<{ track: Track; editable: boolean }>();
</script>

<template>
    <div
        class="grid max-w-md gap-3 rounded-lg border p-3"
        data-test="music-noise"
    >
        <label class="flex items-center justify-between gap-2 text-sm">
            <span>Playing with the song</span>
            <Switch
                :model-value="!track.mute"
                :disabled="!editable"
                data-test="music-noise-on"
                @update:model-value="track.mute = !$event"
            />
        </label>
        <div class="grid gap-1">
            <Label>Sound</Label>
            <Select v-model="track.instrument" :disabled="!editable">
                <SelectTrigger class="w-full" data-test="music-noise-kind">
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    <SelectItem
                        v-for="one in INSTRUMENTS.noise"
                        :key="one.value"
                        :value="one.value"
                    >
                        {{ one.label }}
                    </SelectItem>
                </SelectContent>
            </Select>
        </div>
        <div class="grid gap-1">
            <Label>Level</Label>
            <RangeField
                v-model="track.volume"
                label="Level"
                :disabled="!editable"
                :min="-40"
                :max="6"
                :format="(db) => `${db > 0 ? '+' : ''}${db} dB`"
            />
        </div>
    </div>
</template>
