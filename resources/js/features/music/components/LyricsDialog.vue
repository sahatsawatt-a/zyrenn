<script setup lang="ts">
import { Hand, Square } from '@lucide/vue';
import { computed, ref, watch } from 'vue';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import type { StudioPlan } from '../composables/useStudio';
import { barBeat } from '../lib/song';
import type { Lyric, SongContent } from '../lib/song';

// The words to sing, written here a line each -- the song's people's own --
// then placed by tapping along: the song plays from where Play starts, and
// each tap (the pad, or Space) puts the next line where it was heard. A line
// kept as it was keeps its place; a new or changed one waits to be placed.
const props = defineProps<{ content: SongContent; studio: StudioPlan }>();
const open = defineModel<boolean>('open', { required: true });

const text = ref('');

watch(
    open,
    (now) => {
        if (now) {
            text.value = props.content.lyrics
                .map((line) => line.text)
                .join('\n');
        }
    },
    { immediate: true },
);

/** The lines written, each keeping the place it had if it is unchanged. */
const lines = computed<Lyric[]>(() => {
    const before = [...props.content.lyrics];

    return text.value
        .split('\n')
        .map((words) => words.trim())
        .filter(Boolean)
        .map((words) => {
            const same = before.findIndex((line) => line.text === words);
            const kept = same >= 0 ? before.splice(same, 1)[0] : null;

            return { text: words, t: kept?.t ?? null };
        });
});

const keep = () => {
    props.content.lyrics = lines.value;
};

// ---- placing them by tapping along ----
const placing = ref(false);
const next = ref(0);
let order: Lyric[] = [];

const startPlacing = async () => {
    keep();
    order = props.content.lyrics.map((line) => ({ ...line, t: null }));
    next.value = 0;
    placing.value = true;
    await props.studio.play(props.studio.startAt.value);
};

const tap = () => {
    if (!placing.value || next.value >= order.length) {
        return;
    }

    order[next.value].t = Math.round(props.studio.studio.heardBeat() * 4) / 4;
    next.value++;

    if (next.value >= order.length) {
        stopPlacing();
    }
};

const stopPlacing = () => {
    props.studio.stop();
    placing.value = false;
    // Those placed take their places; the rest wait as before
    props.content.lyrics = order.map((line, at) =>
        at < next.value
            ? line
            : { ...line, t: props.content.lyrics[at]?.t ?? null },
    );
    text.value = props.content.lyrics.map((line) => line.text).join('\n');
};

const placedCount = computed(
    () => props.content.lyrics.filter((line) => line.t !== null).length,
);
</script>

<template>
    <Dialog
        v-model:open="open"
        @update:open="
            (now: boolean) => !now && (placing ? stopPlacing() : keep())
        "
    >
        <DialogContent
            class="flex max-h-[90dvh] flex-col sm:max-w-lg"
            @keydown.space="placing && ($event.preventDefault(), tap())"
        >
            <DialogHeader>
                <DialogTitle>Words to sing</DialogTitle>
                <DialogDescription>
                    A line each. Then tap along as the song plays, and each line
                    shows as it is sung.
                </DialogDescription>
            </DialogHeader>

            <template v-if="!placing">
                <textarea
                    v-model="text"
                    class="border-input bg-background min-h-48 flex-1 rounded-md border p-3 text-sm leading-relaxed"
                    placeholder="Your words, a line each"
                    aria-label="Words to sing, a line each"
                    data-test="music-lyrics-text"
                    @blur="keep"
                />
                <p class="text-muted-foreground text-xs">
                    {{ placedCount }} of {{ lines.length }} lines placed.
                    Tapping starts from bar
                    {{ barBeat(studio.startAt.value, content.beats) }}.
                </p>
                <Button
                    :disabled="!lines.length"
                    data-test="music-lyrics-place"
                    @click="startPlacing"
                >
                    <Hand /> Tap along to place them
                </Button>
            </template>

            <!-- Tapping along -->
            <template v-else>
                <p class="text-muted-foreground text-center text-sm">
                    Tap as each line starts
                </p>
                <p class="text-center text-xl font-semibold">
                    {{ order[next]?.text ?? '' }}
                </p>
                <p class="text-muted-foreground text-center text-sm">
                    {{ order[next + 1]?.text ?? '' }}
                </p>
                <button
                    type="button"
                    class="bg-primary text-primary-foreground h-24 touch-none rounded-xl text-lg font-semibold"
                    data-test="music-lyrics-tap"
                    @pointerdown.prevent="tap"
                >
                    Tap · {{ next }} of {{ order.length }}
                </button>
                <Button variant="outline" @click="stopPlacing">
                    <Square /> Stop here
                </Button>
            </template>
        </DialogContent>
    </Dialog>
</template>
