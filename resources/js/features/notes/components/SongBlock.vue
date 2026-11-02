<script setup lang="ts">
import { NodeViewWrapper } from '@tiptap/vue-3';
import type { NodeViewProps } from '@tiptap/vue-3';
import { LoaderCircle, Music, Play, Square } from '@lucide/vue';
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { toast } from 'vue-sonner';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import type { SongContent } from '@/features/music/lib/song';
import {
    caretAfterBlock,
    readFence,
    writeFence,
} from '@/features/notes/lib/links';
import { owned } from '@/lib/projects';
import { show as driveFile } from '@/routes/drive/files';
import { pick as projectPick } from '@/routes/projects/songs';
import { content as songContent, pick, show } from '@/routes/songs';

// One of the Music app's songs, played in the note: a ```song fence naming
// it -- "ref: k3x9m2p7qa", and its title for whoever reads the Markdown.
// Played once through as it is now, one song on the page at a time; the
// sound engine is fetched only when it is first played.
const props = defineProps<NodeViewProps>();

const kept = computed(() => {
    const values = readFence(props.node.textContent);
    const ref = values.ref?.trim() ?? '';

    return /^[A-Za-z0-9]{6,16}$/.test(ref)
        ? { ref, title: values.title ?? '' }
        : null;
});
const editable = computed(() => props.editor.isEditable);

type Found = {
    title: string;
    summary: string;
    content: SongContent;
};

const song = ref<Found | null>(null);
const problem = ref('');

watch(
    () => kept.value?.ref,
    async (ref) => {
        song.value = null;
        problem.value = '';

        if (!ref) {
            return;
        }

        try {
            const response = await fetch(songContent.url(ref), {
                headers: { Accept: 'application/json' },
                credentials: 'same-origin',
            });

            if (!response.ok) {
                problem.value =
                    response.status === 403 || response.status === 404
                        ? 'This song isn’t there, or isn’t yours to hear.'
                        : 'The song couldn’t be loaded.';

                return;
            }

            song.value = await response.json();
        } catch {
            problem.value = 'The song couldn’t be loaded.';
        }
    },
    { immediate: true },
);

// ---- choosing one ----
const choices = ref<{ ref_id: string; title: string }[]>([]);

watch(
    () => !kept.value && editable.value,
    async (choosing) => {
        if (!choosing) {
            return;
        }

        const response = await fetch(owned(pick, projectPick).url(), {
            headers: { Accept: 'application/json' },
            credentials: 'same-origin',
        }).catch(() => null);
        choices.value = response?.ok ? (await response.json()).songs : [];
    },
    { immediate: true },
);

const choose = (ref: string) => {
    const from = props.getPos();
    const chosen = choices.value.find((one) => one.ref_id === ref);

    if (typeof from !== 'number' || !chosen) {
        return;
    }

    props.editor
        .chain()
        .focus()
        .insertContentAt(
            { from: from + 1, to: from + props.node.nodeSize - 1 },
            writeFence({ ref: chosen.ref_id, title: chosen.title }),
        )
        .run();
    caretAfterBlock(props.editor, from);
};

// ---- playing it ----
const state = ref<'stopped' | 'starting' | 'playing'>('stopped');
const fraction = ref(0);
let engine: typeof import('@/features/music/engine/blockPlayer') | null = null;

/** Plays it from beat `from`, stopping it first if it is playing. */
const playFrom = async (from: number) => {
    if (!song.value) {
        return;
    }

    engine ??= await import('@/features/music/engine/blockPlayer');
    engine.stopSong();
    state.value = 'starting';

    try {
        await engine.playSong(
            song.value.content,
            (file) => driveFile.url(file),
            (at) => {
                state.value = 'playing';
                fraction.value = at;
            },
            () => {
                state.value = 'stopped';
                fraction.value = 0;
            },
            from,
        );
    } catch {
        state.value = 'stopped';
        toast.error('The song couldn’t be played.');
    }
};

/** Play from the start, or stop. */
const toggle = () =>
    state.value === 'stopped' ? void playFrom(0) : engine?.stopSong();

/** Tapped along its bar: played from the start of that bar. */
const seek = (event: MouseEvent) => {
    if (!song.value) {
        return;
    }

    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const { bars, beats } = song.value.content;
    const bar = Math.floor(
        Math.max(0, Math.min(0.999, (event.clientX - box.left) / box.width)) *
            bars,
    );
    fraction.value = bar / bars;
    void playFrom(bar * beats);
};

onBeforeUnmount(() => {
    if (state.value !== 'stopped') {
        engine?.stopSong();
    }
});
</script>

<template>
    <NodeViewWrapper
        class="not-prose my-3 rounded-xl border p-3"
        contenteditable="false"
        data-test="song-block"
    >
        <!-- Not chosen yet -->
        <div v-if="!kept" class="flex flex-wrap items-center gap-2 text-sm">
            <Music class="text-muted-foreground size-4" />
            <template v-if="editable">
                <span>Play a song here:</span>
                <Select
                    :model-value="''"
                    @update:model-value="choose(String($event))"
                >
                    <SelectTrigger class="h-8 w-60" data-test="song-block-pick">
                        <SelectValue
                            :placeholder="
                                choices.length
                                    ? 'Choose a song'
                                    : 'No songs yet: make one in Music'
                            "
                        />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem
                            v-for="one in choices"
                            :key="one.ref_id"
                            :value="one.ref_id"
                        >
                            {{ one.title || 'Untitled song' }}
                        </SelectItem>
                    </SelectContent>
                </Select>
            </template>
            <span v-else class="text-muted-foreground">No song chosen.</span>
        </div>

        <p v-else-if="problem" class="text-muted-foreground text-sm">
            {{ problem }}
        </p>

        <!-- The song -->
        <div v-else class="flex items-center gap-3">
            <Button
                size="icon"
                class="shrink-0 rounded-full"
                :aria-label="state === 'stopped' ? 'Play' : 'Stop'"
                :aria-pressed="state !== 'stopped'"
                :disabled="!song"
                data-test="song-block-play"
                @click="toggle()"
            >
                <LoaderCircle
                    v-if="state === 'starting'"
                    class="animate-spin"
                />
                <Square v-else-if="state === 'playing'" />
                <Play v-else />
            </Button>
            <div class="min-w-0 flex-1">
                <a
                    :href="show.url(kept.ref)"
                    class="block truncate text-sm font-medium hover:underline"
                    >{{ song?.title || kept.title || 'A song' }}</a
                >
                <p class="text-muted-foreground text-xs">
                    {{ song?.summary ?? 'Loading…' }}
                </p>
                <!-- Tapped, it plays from that bar -->
                <button
                    type="button"
                    class="group mt-1 flex h-4 w-full cursor-pointer items-center"
                    aria-label="Play from here"
                    data-test="song-block-seek"
                    @click="seek"
                >
                    <span
                        class="bg-muted h-1 w-full overflow-hidden rounded-full group-hover:h-1.5"
                    >
                        <span
                            class="bg-primary block h-full"
                            :style="{ width: `${fraction * 100}%` }"
                            data-test="song-block-progress"
                        />
                    </span>
                </button>
            </div>
        </div>
    </NodeViewWrapper>
</template>
