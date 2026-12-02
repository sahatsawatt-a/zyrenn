<script setup lang="ts">
import {
    ArrowLeft,
    Crop,
    LoaderCircle,
    Pause,
    Play,
    Plus,
    Scissors,
    Type,
    Undo2,
    Volume2,
    X,
} from '@lucide/vue';
import { computed, ref, watch } from 'vue';
import { toast } from 'vue-sonner';
import Tip from '@/components/common/Tip.vue';
import WorkspaceShell from '@/components/common/WorkspaceShell.vue';
import { Button } from '@/components/ui/button';
import DriveFileDialog from '@/features/chat/components/DriveFileDialog.vue';
import { driveRefOf } from '@/lib/drive';
import type { DriveFile } from '@/lib/drive';
import {
    clock,
    fresh,
    makesVideo,
    total,
    mediaOf,
    mediaOriginal,
} from '@/lib/mediaEdit';
import type { EditorMedia, MediaEdit } from '@/lib/mediaEdit';
import MediaCutTool from './MediaCutTool.vue';
import MediaExportTool from './MediaExportTool.vue';
import MediaFrameTool from './MediaFrameTool.vue';
import MediaPreview from './MediaPreview.vue';
import MediaSaveButton from './MediaSaveButton.vue';
import MediaSoundTool from './MediaSoundTool.vue';
import MediaTimeline from './MediaTimeline.vue';
import MediaWordsTool from './MediaWordsTool.vue';
import { splitAt } from './pieces';
import { useEditHistory } from './useEditHistory';
import { useMediaSave } from './useMediaSave';

// The video editor: a Drive video cut, joined with others, framed, worded
// and scored, played here as it will be, then made by the video service into
// the Drive -- as a copy, or in this video's place, the original kept beside
// it either way. One tool open at a time, as in the photo editor; it takes
// the whole page, or the whole screen over where it was opened, as the photo
// editor does (WorkspaceShell).

const props = defineProps<{
    src: string;
    /** A page of its own, rather than over the one it was opened from. */
    page?: boolean;
}>();
const open = defineModel<boolean>('open', { required: true });
const emit = defineEmits<{
    /** The video made: where it is, and its Drive file. */
    saved: [video: { src: string; file: DriveFile }];
}>();

const loading = ref(true);
const problem = ref<string | null>(null);
const opened = ref<DriveFile | null>(null);
const videos = ref<Record<string, EditorMedia>>({});
const edit = ref<MediaEdit | null>(null);
const time = ref(0);
const playing = ref(false);
const chosen = ref(0);
const chosenWords = ref<number | null>(null);

type Tool = 'cut' | 'words' | 'frame' | 'sound';
const tool = ref<Tool>('cut');

const { steps, changed, forget, begin, undo: back } = useEditHistory(edit);

watch(
    open,
    async (now) => {
        if (!now) {
            playing.value = false;

            return;
        }

        loading.value = true;
        problem.value = null;
        time.value = 0;
        chosen.value = 0;
        chosenWords.value = null;
        forget();

        try {
            const ref = driveRefOf(props.src);

            if (!ref) {
                throw new Error('Only a video in the Drive can be edited.');
            }

            const found = await mediaOriginal(ref);
            opened.value = found.file;
            videos.value = found.media;
            edit.value = found.edit ?? fresh(found.media[found.file.ref_id]);
            begin();
        } catch (error) {
            problem.value = (error as Error).message;
        } finally {
            loading.value = false;
        }
    },
    { immediate: true },
);

const length = computed(() => (edit.value ? total(edit.value.pieces) : 0));

function undo() {
    if (back()) {
        chosen.value = Math.min(chosen.value, edit.value!.pieces.length - 1);
    }
}

/** The piece under the playhead cut in two there. */
function split() {
    const at = splitAt(edit.value!.pieces, time.value);

    if (at === null) {
        toast.message('Move the playhead into the piece to cut it there.');

        return;
    }

    chosen.value = at;
}

// ------------------------------------------------------------ Another video, or music
const picking = ref<'video' | 'music' | null>(null);
const pickOpen = computed({
    get: () => picking.value !== null,
    set: (now) => !now && (picking.value = null),
});

async function picked(file: DriveFile) {
    const what = picking.value;
    picking.value = null;

    try {
        const video = videos.value[file.ref_id] ?? (await mediaOf(file.ref_id));
        videos.value = { ...videos.value, [file.ref_id]: video };

        if (what === 'video') {
            if (!video.info.video && !video.info.audio) {
                throw new Error(`“${file.name}” is not a video or a sound.`);
            }

            edit.value!.pieces.push({
                source: file.ref_id,
                from: 0,
                to: Math.round(video.info.duration * 1000) / 1000,
                speed: 1,
                mute: false,
            });
            chosen.value = edit.value!.pieces.length - 1;
        } else {
            if (!video.info.audio) {
                throw new Error(`“${file.name}” has no sound.`);
            }

            edit.value!.sound.music = file.ref_id;
        }
    } catch (error) {
        toast.error((error as Error).message);
    }
}

function chooseWords(n: number) {
    chosenWords.value = n;
    tool.value = 'words';
    time.value = edit.value!.texts[n].from;
}

// ------------------------------------------------------------ Tools
const TOOLS: { id: Tool; label: string; icon: typeof Scissors }[] = [
    { id: 'cut', label: 'Cut', icon: Scissors },
    { id: 'words', label: 'Words', icon: Type },
    { id: 'frame', label: 'Frame', icon: Crop },
    { id: 'sound', label: 'Sound', icon: Volume2 },
];

// A sound has no picture to put words on or frame
const isVideo = computed(() =>
    edit.value ? makesVideo(edit.value, videos.value) : true,
);
const tools = computed(() =>
    TOOLS.filter(
        (each) => isVideo.value || (each.id !== 'words' && each.id !== 'frame'),
    ),
);
watch(isVideo, (now) => {
    if (!now && (tool.value === 'words' || tool.value === 'frame')) {
        tool.value = 'cut';
    }
});

function onKey(event: KeyboardEvent) {
    const typing = (event.target as HTMLElement).closest(
        'input, textarea, [role="combobox"]',
    );

    if (typing || event.type !== 'keydown' || !edit.value) {
        return;
    }

    if (event.key === ' ') {
        event.preventDefault();
        playing.value = !playing.value;
    } else if (event.key === 's' || event.key === 'S') {
        split();
    } else if ((event.metaKey || event.ctrlKey) && event.key === 'z') {
        event.preventDefault();
        undo();
    }
}

// ------------------------------------------------------------ Saving
const { saveAs, render, saving, save } = useMediaSave(
    edit,
    opened,
    playing,
    (file) => {
        emit('saved', { src: file.url, file });
        open.value = false;
    },
);
</script>

<template>
    <WorkspaceShell
        v-model:open="open"
        :page="page"
        :title="isVideo ? 'Edit video' : 'Edit sound'"
        :description="
            isVideo
                ? 'Cut it, join others to it, put words on it, frame it and give it music. The original stays in your Drive.'
                : 'Cut it, join others to it, make it louder or softer, fade it and put music under it. The original stays in your Drive.'
        "
        data-test="video-editor"
        @keydown="onKey"
    >
        <!-- Leaving, its name, undoing, and keeping it -->
        <header
            class="flex h-12 shrink-0 items-center gap-1 border-b px-2"
            data-test="video-top"
        >
            <Tip :text="page ? 'Back' : 'Close (Esc)'">
                <Button
                    variant="ghost"
                    size="icon"
                    :aria-label="page ? 'Back' : 'Close'"
                    data-test="video-close"
                    @click="open = false"
                >
                    <ArrowLeft v-if="page" class="size-4" />
                    <X v-else class="size-4" />
                </Button>
            </Tip>
            <div class="mr-2 min-w-0">
                <p class="text-sm leading-tight font-medium">
                    {{ isVideo ? 'Edit video' : 'Edit sound' }}
                </p>
                <p
                    class="text-muted-foreground max-w-[30vw] truncate text-xs leading-tight"
                >
                    {{ opened?.name ?? '' }}
                </p>
            </div>
            <Tip text="Undo (Ctrl+Z)">
                <Button
                    size="icon"
                    variant="ghost"
                    aria-label="Undo"
                    :disabled="!steps.length"
                    data-test="video-undo"
                    @click="undo"
                >
                    <Undo2 class="size-4" />
                </Button>
            </Tip>

            <div class="ml-auto flex min-w-0 items-center gap-2">
                <p
                    v-if="render"
                    class="text-muted-foreground hidden items-center gap-2 text-xs sm:flex"
                    data-test="video-making"
                >
                    <LoaderCircle class="size-4 animate-spin" />
                    {{
                        render.state === 'making'
                            ? `Making it… ${Math.round((render.done ?? 0) * 100)}%`
                            : 'Waiting its turn…'
                    }}
                </p>
                <MediaSaveButton
                    v-model:save-as="saveAs"
                    :ready="!!edit"
                    :changed="changed"
                    :saving="saving"
                    @save="save"
                />
            </div>
        </header>

        <div
            v-if="loading || problem || !edit"
            class="flex min-h-0 flex-1 items-center justify-center text-sm"
        >
            <LoaderCircle
                v-if="loading"
                class="text-muted-foreground size-6 animate-spin"
            />
            <span v-else class="text-destructive">{{ problem }}</span>
        </div>

        <div
            v-else
            class="flex min-h-0 flex-1 flex-col overflow-y-auto md:flex-row md:overflow-hidden"
        >
            <!-- What it will be, where in it, and its pieces in time -->
            <div class="flex min-w-0 flex-col md:min-h-0 md:flex-1">
                <div
                    class="bg-muted/40 h-[40dvh] shrink-0 p-2 md:h-auto md:min-h-0 md:flex-1 md:p-4"
                >
                    <MediaPreview
                        v-model:time="time"
                        v-model:playing="playing"
                        :edit="edit"
                        :videos="videos"
                    />
                </div>
                <div class="shrink-0 space-y-2 border-t p-2 md:p-3">
                    <div class="flex items-center gap-1.5">
                        <Tip :text="playing ? 'Pause (Space)' : 'Play (Space)'">
                            <Button
                                size="icon-sm"
                                variant="outline"
                                :aria-label="playing ? 'Pause' : 'Play'"
                                data-test="video-play"
                                @click="playing = !playing"
                            >
                                <Pause v-if="playing" />
                                <Play v-else />
                            </Button>
                        </Tip>
                        <span
                            class="text-muted-foreground text-xs tabular-nums"
                            data-test="video-time"
                            >{{ clock(time, true) }} /
                            {{ clock(length, true) }}</span
                        >
                        <span class="flex-1" />
                        <Tip text="Cut in two at the playhead (S)">
                            <Button
                                size="sm"
                                variant="outline"
                                data-test="video-split"
                                @click="split"
                            >
                                <Scissors />
                                <span class="hidden sm:inline">Split</span>
                            </Button>
                        </Tip>
                        <Tip text="Join another video or sound after these">
                            <Button
                                size="sm"
                                variant="outline"
                                data-test="video-add"
                                @click="picking = 'video'"
                            >
                                <Plus />
                                <span class="hidden sm:inline">Add</span>
                            </Button>
                        </Tip>
                    </div>
                    <MediaTimeline
                        :edit="edit"
                        :videos="videos"
                        :time="time"
                        :chosen="chosen"
                        :chosen-words="chosenWords"
                        @seek="time = $event"
                        @choose="chosen = $event"
                        @choose-words="chooseWords"
                    />
                </div>
            </div>

            <!-- One tool at a time, and how it is made -->
            <div
                class="flex min-w-0 shrink-0 flex-col gap-3 border-t p-3 md:min-h-0 md:w-80 md:overflow-y-auto md:border-t-0 md:border-l"
            >
                <div
                    class="bg-muted grid grid-cols-4 gap-1 rounded-lg p-1"
                    role="tablist"
                    aria-label="Tools"
                >
                    <button
                        v-for="each in tools"
                        :key="each.id"
                        type="button"
                        role="tab"
                        class="relative flex flex-col items-center gap-0.5 rounded-md py-1.5 text-xs"
                        :class="
                            tool === each.id
                                ? 'bg-background font-medium shadow-sm'
                                : 'text-muted-foreground hover:text-foreground'
                        "
                        :aria-selected="tool === each.id"
                        :data-test="`video-tab-${each.id}`"
                        @click="tool = each.id"
                    >
                        <component :is="each.icon" class="size-4" />
                        {{ each.label }}
                        <span
                            v-if="each.id === 'words' && edit.texts.length"
                            class="bg-primary text-primary-foreground absolute top-0.5 right-1 rounded-full px-1 text-[9px] leading-tight"
                            >{{ edit.texts.length }}</span
                        >
                    </button>
                </div>

                <MediaCutTool
                    v-show="tool === 'cut'"
                    v-model:edit="edit"
                    v-model:chosen="chosen"
                    v-model:time="time"
                    :videos="videos"
                    :is-video="isVideo"
                />
                <MediaWordsTool
                    v-show="tool === 'words'"
                    v-model:edit="edit"
                    v-model:chosen-words="chosenWords"
                    :time="time"
                />
                <MediaFrameTool v-show="tool === 'frame'" v-model:edit="edit" />
                <MediaSoundTool
                    v-show="tool === 'sound'"
                    v-model:edit="edit"
                    :videos="videos"
                    :chosen="chosen"
                    @music="picking = 'music'"
                />
                <MediaExportTool v-model:edit="edit" :is-video="isVideo" />
                <p
                    v-if="render"
                    class="text-muted-foreground flex items-center gap-2 text-xs sm:hidden"
                >
                    <LoaderCircle class="size-4 animate-spin" />
                    {{
                        render.state === 'making'
                            ? `Making it… ${Math.round((render.done ?? 0) * 100)}%`
                            : 'Waiting its turn…'
                    }}
                </p>
            </div>
        </div>
    </WorkspaceShell>

    <DriveFileDialog
        v-model:open="pickOpen"
        kind="any"
        :title="
            picking === 'video'
                ? 'A video or sound to join after these'
                : 'Music for it'
        "
        :description="
            picking === 'video'
                ? 'From the Drive, newest first. It is added whole; cut it after. A sound in a video shows black.'
                : 'A sound or a video from the Drive: its sound plays under the video, looped to its length.'
        "
        @pick="picked"
    />
</template>
