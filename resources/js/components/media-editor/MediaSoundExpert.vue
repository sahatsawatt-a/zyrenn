<script setup lang="ts">
import { computed } from 'vue';
import RangeField from '@/components/common/RangeField.vue';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { setSound } from '@/lib/mediaEdit';
import type { MediaEdit } from '@/lib/mediaEdit';

// The sound for those who know sound: the chosen piece's gain, a loudness
// target, music ducked under its own sound, and its own sound's low-cut and
// noise reduction. Off is not kept, so opening this changes nothing.

const props = defineProps<{ chosen: number }>();
const edit = defineModel<MediaEdit>('edit', { required: true });

const piece = computed(() => edit.value.pieces[props.chosen]);

const LOUDNESS = [
    { value: -14, label: '-14 LUFS, streaming' },
    { value: -16, label: '-16 LUFS, podcasts' },
    { value: -23, label: '-23 LUFS, broadcast' },
];

function setGain(gain: number) {
    if (gain) {
        piece.value.gain = gain;
    } else {
        delete piece.value.gain;
    }
}
</script>

<template>
    <div class="space-y-2 text-sm" data-test="video-sound-expert">
        <label v-if="piece" class="block space-y-0.5">
            <span class="text-muted-foreground text-xs"
                >Piece {{ chosen + 1 }}'s gain</span
            >
            <RangeField
                :model-value="piece.gain ?? 0"
                label="This piece's gain"
                :min="-30"
                :max="12"
                :step="0.5"
                :format="(v) => `${v > 0 ? '+' : ''}${v} dB`"
                data-test="video-piece-gain"
                @update:model-value="setGain"
            />
        </label>
        <div class="flex items-center justify-between gap-2">
            <span class="text-muted-foreground text-xs">Loudness</span>
            <Select
                :model-value="String(edit.sound.loudness ?? 0)"
                @update:model-value="
                    setSound(edit, 'loudness', Number($event) || null)
                "
            >
                <SelectTrigger
                    size="sm"
                    class="w-44"
                    aria-label="Loudness"
                    data-test="video-sound-loudness"
                >
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    <SelectItem value="0">Off</SelectItem>
                    <SelectItem
                        v-for="one in LOUDNESS"
                        :key="one.value"
                        :value="String(one.value)"
                        >{{ one.label }}</SelectItem
                    >
                </SelectContent>
            </Select>
        </div>
        <label v-if="edit.sound.music" class="block space-y-0.5">
            <span class="text-muted-foreground text-xs"
                >Music drops under its own sound</span
            >
            <RangeField
                :model-value="edit.sound.duck ?? 0"
                label="How far the music drops under its own sound"
                :min="0"
                :max="18"
                :step="1"
                :format="(v) => (v === 0 ? 'Off' : `${v} dB`)"
                data-test="video-sound-duck"
                @update:model-value="setSound(edit, 'duck', $event)"
            />
        </label>
        <label class="block space-y-0.5">
            <span class="text-muted-foreground text-xs"
                >Low-cut on its own sound</span
            >
            <RangeField
                :model-value="edit.sound.low_cut ?? 0"
                label="Low-cut on its own sound"
                :min="0"
                :max="400"
                :step="10"
                :format="(v) => (v === 0 ? 'Off' : `${v} Hz`)"
                data-test="video-sound-low-cut"
                @update:model-value="setSound(edit, 'low_cut', $event)"
            />
        </label>
        <label class="block space-y-0.5">
            <span class="text-muted-foreground text-xs"
                >Noise reduction on its own sound</span
            >
            <RangeField
                :model-value="edit.sound.noise ?? 0"
                label="Noise reduction on its own sound"
                :min="0"
                :max="40"
                :step="1"
                :format="(v) => (v === 0 ? 'Off' : `${v} dB`)"
                data-test="video-sound-noise"
                @update:model-value="setSound(edit, 'noise', $event)"
            />
        </label>
        <p class="text-muted-foreground text-xs">
            The preview plays the piece's gain. The rest you hear in the saved
            file.
        </p>
    </div>
</template>
