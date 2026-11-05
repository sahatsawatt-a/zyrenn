<script setup lang="ts">
import { computed } from 'vue';
import type { SongContent } from '../lib/song';
import type { StudioPlan } from '../composables/useStudio';
import ChordStrip from './ChordStrip.vue';
import LyricsView from './LyricsView.vue';
import NoisePanel from './NoisePanel.vue';
import PianoRoll from './PianoRoll.vue';
import PlayKeys from './PlayKeys.vue';
import StepGrid from './StepGrid.vue';
import TakeLane from './TakeLane.vue';
import TrackList from './TrackList.vue';

// A song's tracks over its length, the chosen one's steps or notes to edit, and
// keys to play it on: the page as Simple and Full show it, and Studio's Arrange.

const props = defineProps<{
    content: SongContent;
    selected: string | null;
    studio: StudioPlan;
    editable: boolean;
}>();

defineEmits<{
    select: [id: string];
    lyrics: [];
    hear: [p: number];
}>();

const track = computed(() => props.studio.track.value);
</script>

<template>
    <LyricsView
        :lyrics="content.lyrics ?? []"
        :studio="studio"
        :editable="editable"
        @place="$emit('lyrics')"
    />

    <TrackList
        :content="content"
        :selected="selected"
        :studio="studio"
        :editable="editable"
        @select="$emit('select', $event)"
        @lyrics="$emit('lyrics')"
    />

    <section v-if="track" class="grid gap-2">
        <h2 class="text-sm font-medium">
            {{ track.name }}
            <span class="text-muted-foreground font-normal">
                ·
                {{
                    track.kind === 'drums'
                        ? 'tap a step to put a hit there'
                        : track.kind === 'audio'
                          ? 'record, then drag a take to move it or its edges to trim it'
                          : track.kind === 'noise'
                            ? 'plays for as long as the song does'
                            : 'press on the roll to put a note, drag to draw it out'
                }}
            </span>
        </h2>
        <StepGrid
            v-if="track.kind === 'drums'"
            :key="`steps-${track.id}`"
            :track="track"
            :content="content"
            :studio="studio"
            :editable="editable"
            @hear="$emit('hear', $event)"
        />
        <TakeLane
            v-else-if="track.kind === 'audio'"
            :key="`takes-${track.id}`"
            :track="track"
            :content="content"
            :studio="studio"
            :editable="editable"
            @select="$emit('select', $event)"
        />
        <NoisePanel
            v-else-if="track.kind === 'noise'"
            :track="track"
            :editable="editable"
        />
        <PianoRoll
            v-else
            :key="`roll-${track.id}`"
            :track="track"
            :content="content"
            :studio="studio"
            :editable="editable"
            @down="studio.down($event)"
            @up="studio.up($event)"
        />
    </section>

    <PlayKeys
        v-if="track && track.kind !== 'audio' && track.kind !== 'noise'"
        :studio="studio"
    />
    <ChordStrip
        v-if="track?.kind === 'notes'"
        :content="content"
        :studio="studio"
        :editable="editable"
        @select="$emit('select', $event)"
    />
</template>
