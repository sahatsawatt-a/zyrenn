<script setup lang="ts">
import { Button } from '@/components/ui/button';
import type { Track } from '../../lib/song';

// A channel's M and S, the same on a phone's card and a console's strip.

const props = defineProps<{ track: Track; editable: boolean }>();
</script>

<template>
    <Button
        variant="ghost"
        size="icon-sm"
        :aria-pressed="track.mute"
        aria-label="Mute"
        :class="track.mute ? 'bg-destructive/15 text-destructive' : ''"
        :disabled="!editable"
        data-test="music-channel-mute"
        @click="props.track.mute = !props.track.mute"
    >
        M
    </Button>
    <Button
        variant="ghost"
        size="icon-sm"
        :aria-pressed="track.solo"
        aria-label="Solo"
        :class="track.solo ? 'bg-primary/15 text-primary' : ''"
        :disabled="!editable"
        data-test="music-channel-solo"
        @click="props.track.solo = !props.track.solo"
    >
        S
    </Button>
</template>
