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
import { TRANSITIONS, transitionMost } from '@/lib/mediaEdit';
import type { MediaEdit, TransitionKind } from '@/lib/mediaEdit';

// How the chosen piece goes into the next: what kind, and for how long, up to
// as long as the pieces it joins allow. In a sound, only how long matters: it
// is a crossfade whatever the kind says.

const props = defineProps<{ chosen: number; isVideo: boolean }>();
const edit = defineModel<MediaEdit>('edit', { required: true });

const piece = computed(() => edit.value.pieces[props.chosen]);
const most = computed(() => transitionMost(edit.value.pieces, props.chosen));
const possible = computed(() => most.value >= 0.1);
const tooLong = computed(
    () => (piece.value?.transition?.duration ?? 0) > most.value + 0.001,
);

function setKind(kind: string) {
    if (kind === 'none') {
        delete piece.value.transition;

        return;
    }

    piece.value.transition = {
        kind: kind as TransitionKind,
        duration:
            piece.value.transition?.duration ??
            Math.round(Math.min(1, most.value) * 10) / 10,
    };
}

function setLength(duration: number) {
    if (piece.value.transition) {
        piece.value.transition.duration = duration;
    }
}
</script>

<template>
    <div v-if="piece" class="space-y-2 text-sm" data-test="video-transition">
        <div class="flex items-center justify-between gap-2">
            <span class="text-muted-foreground text-xs"
                >Into the next piece</span
            >
            <Select
                :model-value="piece.transition?.kind ?? 'none'"
                :disabled="!possible"
                @update:model-value="setKind(String($event))"
            >
                <SelectTrigger
                    size="sm"
                    class="w-36"
                    aria-label="Into the next piece"
                    data-test="video-transition-kind"
                >
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    <SelectItem value="none">A plain cut</SelectItem>
                    <SelectItem
                        v-for="(label, kind) in isVideo
                            ? TRANSITIONS
                            : { fade: 'Crossfade' }"
                        :key="kind"
                        :value="kind"
                        >{{ label }}</SelectItem
                    >
                </SelectContent>
            </Select>
        </div>
        <p v-if="!possible" class="text-muted-foreground text-xs">
            {{
                chosen === edit.pieces.length - 1
                    ? 'The last piece has nothing to go into.'
                    : 'These pieces are too short for one.'
            }}
        </p>
        <label v-if="piece.transition" class="block space-y-0.5">
            <span class="text-muted-foreground text-xs">How long</span>
            <RangeField
                :model-value="piece.transition.duration"
                label="How long the transition takes"
                :min="0.1"
                :max="Math.max(0.1, Math.floor(most * 10) / 10)"
                :step="0.1"
                :format="(value) => `${value.toFixed(1)} s`"
                data-test="video-transition-length"
                @update:model-value="setLength"
            />
        </label>
        <p v-if="tooLong" class="text-destructive text-xs">
            Longer than these pieces allow: make it shorter to save.
        </p>
    </div>
</template>
