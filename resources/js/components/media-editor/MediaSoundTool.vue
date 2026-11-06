<script setup lang="ts">
import { Music, X } from '@lucide/vue';
import RangeField from '@/components/common/RangeField.vue';
import { Button } from '@/components/ui/button';
import type { EditorMedia, MediaEdit } from '@/lib/mediaEdit';
import MediaExpertFold from './MediaExpertFold.vue';
import MediaSoundExpert from './MediaSoundExpert.vue';

// The video editor's Sound tool: how loud its own sound is, music from the
// Drive under it and how loud, and the fades in and out. Folded away until
// wanted: the chosen piece's gain, loudness, ducking, low-cut and noise reduction.

defineProps<{ videos: Record<string, EditorMedia>; chosen: number }>();
const edit = defineModel<MediaEdit>('edit', { required: true });
defineEmits<{
    /** Music asked for, to be picked from the Drive. */
    music: [];
}>();
</script>

<template>
    <div class="space-y-3 text-sm" data-test="video-sound">
        <label class="block space-y-1">
            <span class="text-muted-foreground text-xs">Its own sound</span>
            <RangeField
                v-model="edit.sound.own"
                label="Its own sound"
                :min="0"
                :max="2"
                :step="0.05"
                :format="(v) => (v === 0 ? 'Off' : `${Math.round(v * 100)}%`)"
            />
        </label>
        <div class="space-y-1">
            <span class="text-muted-foreground text-xs">Music</span>
            <div v-if="edit.sound.music" class="flex items-center gap-1">
                <Music class="text-muted-foreground size-4 shrink-0" />
                <span class="min-w-0 flex-1 truncate">{{
                    videos[edit.sound.music]?.name
                }}</span>
                <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label="No music"
                    @click="edit.sound.music = null"
                >
                    <X />
                </Button>
            </div>
            <Button
                v-else
                size="sm"
                variant="outline"
                class="w-full"
                data-test="video-music"
                @click="$emit('music')"
            >
                <Music /> Music from the Drive
            </Button>
            <RangeField
                v-if="edit.sound.music"
                v-model="edit.sound.music_volume"
                label="Music"
                :min="0"
                :max="2"
                :step="0.05"
                :format="(v) => `${Math.round(v * 100)}%`"
            />
        </div>
        <label class="block space-y-1">
            <span class="text-muted-foreground text-xs"
                >Fade in from black (s)</span
            >
            <RangeField
                v-model="edit.fade.in"
                label="Fade in"
                :min="0"
                :max="5"
                :step="0.25"
                unit=" s"
            />
        </label>
        <label class="block space-y-1">
            <span class="text-muted-foreground text-xs"
                >Fade out to black (s)</span
            >
            <RangeField
                v-model="edit.fade.out"
                label="Fade out"
                :min="0"
                :max="5"
                :step="0.25"
                unit=" s"
            />
        </label>
        <MediaExpertFold name="sound" title="Expert: sound">
            <MediaSoundExpert v-model:edit="edit" :chosen="chosen" />
        </MediaExpertFold>
    </div>
</template>
