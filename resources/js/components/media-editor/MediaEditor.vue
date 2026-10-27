<script setup lang="ts">
import {
    ArrowLeft,
    ArrowRight,
    Check,
    ChevronDown,
    Crop,
    LoaderCircle,
    Music,
    Pause,
    Play,
    Plus,
    Scissors,
    Trash2,
    Type,
    Undo2,
    Volume2,
    X,
} from '@lucide/vue';
import { useLocalStorage } from '@vueuse/core';
import { computed, ref, watch } from 'vue';
import { toast } from 'vue-sonner';
import RangeField from '@/components/common/RangeField.vue';
import SegmentTabs from '@/components/common/SegmentTabs.vue';
import Tip from '@/components/common/Tip.vue';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import DriveFileDialog from '@/features/chat/components/DriveFileDialog.vue';
import { driveRefOf } from '@/lib/drive';
import type { DriveFile } from '@/lib/drive';
import {
    SPEEDS,
    clock,
    fresh,
    lasts,
    makeMediaEdit,
    makesVideo,
    renderOf,
    total,
    mediaOf,
    mediaOriginal,
} from '@/lib/mediaEdit';
import type {
    Aspect,
    EditorMedia,
    Render,
    MediaEdit,
    Words,
} from '@/lib/mediaEdit';
import MediaPreview from './MediaPreview.vue';
import MediaTimeline from './MediaTimeline.vue';

// The video editor: a Drive video cut, joined with others, framed, worded
// and scored, played here as it will be, then made by the video service into
// the Drive -- as a copy, or in this video's place, the original kept beside
// it either way. One tool open at a time, as in the photo editor.

const props = defineProps<{ src: string }>();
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

// What it was when opened, and each step before, for Undo -- set as it opens
let started = '';
const history = ref<string[]>([]);
let last = '';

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
        history.value = [];

        try {
            const ref = driveRefOf(props.src);

            if (!ref) {
                throw new Error('Only a video in the Drive can be edited.');
            }

            const found = await mediaOriginal(ref);
            opened.value = found.file;
            videos.value = found.media;
            edit.value = found.edit ?? fresh(found.media[found.file.ref_id]);
            started = JSON.stringify(edit.value);
        } catch (error) {
            problem.value = (error as Error).message;
        } finally {
            loading.value = false;
        }
    },
    { immediate: true },
);

const length = computed(() => (edit.value ? total(edit.value.pieces) : 0));
const piece = computed(() => edit.value?.pieces[chosen.value] ?? null);
const changed = computed(
    () => edit.value !== null && JSON.stringify(edit.value) !== started,
);

// ------------------------------------------------------------ Undo

watch(
    edit,
    (now, before) => {
        const json = JSON.stringify(now);

        if (before && last && json !== last) {
            history.value = [...history.value.slice(-49), last];
        }

        last = json;
    },
    { deep: true },
);

function undo() {
    const before = history.value.pop();

    if (before) {
        last = before;
        edit.value = JSON.parse(before);
        chosen.value = Math.min(chosen.value, edit.value!.pieces.length - 1);
    }
}

// ------------------------------------------------------------ Pieces
/** Where the playhead is in the chosen piece's own video. */
function inPiece(): { at: number; offset: number } {
    let start = 0;

    for (const [at, one] of edit.value!.pieces.entries()) {
        if (
            time.value < start + lasts(one) ||
            at === edit.value!.pieces.length - 1
        ) {
            return { at, offset: Math.max(0, time.value - start) * one.speed };
        }

        start += lasts(one);
    }

    return { at: 0, offset: 0 };
}

/** The piece under the playhead cut in two there. */
function split() {
    const { at, offset } = inPiece();
    const one = edit.value!.pieces[at];
    const cut = Math.round((one.from + offset) * 1000) / 1000;

    if (cut - one.from < 0.1 || one.to - cut < 0.1) {
        toast.message('Move the playhead into the piece to cut it there.');

        return;
    }

    edit.value!.pieces.splice(
        at,
        1,
        { ...one, to: cut },
        { ...one, from: cut },
    );
    chosen.value = at + 1;
}

function removePiece() {
    if (edit.value!.pieces.length > 1) {
        edit.value!.pieces.splice(chosen.value, 1);
        chosen.value = Math.min(chosen.value, edit.value!.pieces.length - 1);
        time.value = Math.min(time.value, length.value);
    }
}

function movePiece(by: -1 | 1) {
    const to = chosen.value + by;
    const pieces = edit.value!.pieces;

    if (to >= 0 && to < pieces.length) {
        [pieces[chosen.value], pieces[to]] = [pieces[to], pieces[chosen.value]];
        chosen.value = to;
    }
}

/** Where the chosen piece starts or ends, set to the playhead. */
function setHere(end: 'from' | 'to') {
    const { at, offset } = inPiece();
    const one = edit.value!.pieces[at];
    const here = Math.round((one.from + offset) * 1000) / 1000;
    chosen.value = at;

    if (end === 'from' && here < one.to - 0.1) {
        one.from = here;
    } else if (end === 'to' && here > one.from + 0.1) {
        one.to = here;
    }
}

const durationOf = (source: string) =>
    videos.value[source]?.info.duration ?? Infinity;

/** A piece's start or end typed in: kept within its video. */
function setEnd(end: 'from' | 'to', value: string | number) {
    const one = piece.value!;
    const seconds = Number(value);

    if (Number.isFinite(seconds)) {
        one[end] =
            end === 'from'
                ? Math.max(0, Math.min(seconds, one.to - 0.1))
                : Math.min(
                      durationOf(one.source),
                      Math.max(seconds, one.from + 0.1),
                  );
    }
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

// ------------------------------------------------------------ Words
function addWords() {
    const from =
        Math.round(Math.min(time.value, Math.max(0, length.value - 0.5)) * 10) /
        10;
    const words: Words = {
        text: '',
        from,
        to: Math.round(Math.min(length.value, from + 3) * 10) / 10,
        place: 'bottom',
        style: 'caption',
    };
    edit.value!.texts.push(words);
    chosenWords.value = edit.value!.texts.length - 1;
    tool.value = 'words';
}

function chooseWords(n: number) {
    chosenWords.value = n;
    tool.value = 'words';
    time.value = edit.value!.texts[n].from;
}

const PLACES = {
    top: 'At the top',
    middle: 'In the middle',
    bottom: 'At the bottom',
};
const STYLES = { caption: 'Caption', title: 'Title' };

// ------------------------------------------------------------ Frame
const ASPECT_TABS: { value: Aspect; label: string }[] = [
    { value: 'original', label: 'As it is' },
    { value: '16:9', label: '16:9' },
    { value: '9:16', label: '9:16' },
    { value: '1:1', label: '1:1' },
    { value: '4:5', label: '4:5' },
];
const SIZES = { 0: 'As it is', 1080: '1080p', 720: '720p', 480: '480p' };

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
type SaveAs = 'copy' | 'replace';
const saveAs = useLocalStorage<SaveAs>('media-editor.save-as', 'copy');
const render = ref<Render | null>(null);
const saving = computed(
    () =>
        render.value !== null &&
        !['done', 'failed'].includes(render.value.state),
);

async function save() {
    if (!edit.value || !opened.value) {
        return;
    }

    playing.value = false;
    render.value = { state: 'waiting', say: '' };

    try {
        // Words left empty are not words
        edit.value.texts = edit.value.texts.filter((words) =>
            words.text.trim(),
        );
        const id = await makeMediaEdit(
            opened.value.ref_id,
            edit.value,
            saveAs.value,
        );

        // Followed until it is made
        for (;;) {
            await new Promise((done) => setTimeout(done, 1000));
            render.value = await renderOf(id);

            if (render.value.state === 'done' && render.value.file) {
                toast.success(
                    saveAs.value === 'replace'
                        ? 'Replaced. The original is kept in your Drive.'
                        : `Saved as “${render.value.file.name}”.`,
                );
                emit('saved', {
                    src: render.value.file.url,
                    file: render.value.file,
                });
                open.value = false;
                break;
            }

            if (render.value.state === 'failed') {
                throw new Error(
                    render.value.error ?? 'The video could not be made.',
                );
            }
        }
    } catch (error) {
        toast.error((error as Error).message);
    } finally {
        render.value = null;
    }
}
</script>

<template>
    <Dialog v-model:open="open">
        <DialogContent
            class="max-h-[96dvh] overflow-y-auto sm:max-w-5xl"
            data-test="video-editor"
            @keydown="onKey"
        >
            <DialogHeader>
                <DialogTitle>{{
                    isVideo ? 'Edit video' : 'Edit sound'
                }}</DialogTitle>
                <DialogDescription>
                    {{
                        isVideo
                            ? 'Cut it, join others to it, put words on it, frame it and give it music.'
                            : 'Cut it, join others to it, make it louder or softer, fade it and put music under it.'
                    }}
                    The original stays in your Drive.
                </DialogDescription>
            </DialogHeader>

            <div
                v-if="loading || problem || !edit"
                class="bg-muted flex h-64 items-center justify-center rounded-md text-sm"
            >
                <LoaderCircle
                    v-if="loading"
                    class="text-muted-foreground size-6 animate-spin"
                />
                <span v-else class="text-destructive">{{ problem }}</span>
            </div>

            <template v-else>
                <div class="flex min-w-0 flex-col gap-4 md:flex-row">
                    <!-- What it will be, and where in it -->
                    <div class="flex min-w-0 flex-col gap-2 md:flex-1">
                        <div
                            class="h-[min(38dvh,320px)] shrink-0 md:h-[min(52vh,440px)]"
                        >
                            <MediaPreview
                                v-model:time="time"
                                v-model:playing="playing"
                                :edit="edit"
                                :videos="videos"
                            />
                        </div>
                        <div class="flex items-center gap-1.5">
                            <Tip
                                :text="
                                    playing ? 'Pause (Space)' : 'Play (Space)'
                                "
                            >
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
                            <Tip text="Undo (Ctrl+Z)">
                                <Button
                                    size="icon-sm"
                                    variant="ghost"
                                    aria-label="Undo"
                                    :disabled="!history.length"
                                    data-test="video-undo"
                                    @click="undo"
                                >
                                    <Undo2 />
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

                    <!-- One tool at a time -->
                    <div
                        class="flex min-w-0 flex-col gap-3 md:w-72 md:shrink-0"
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
                                    v-if="
                                        each.id === 'words' && edit.texts.length
                                    "
                                    class="bg-primary text-primary-foreground absolute top-0.5 right-1 rounded-full px-1 text-[9px] leading-tight"
                                    >{{ edit.texts.length }}</span
                                >
                            </button>
                        </div>

                        <!-- Cut: the chosen piece -->
                        <div
                            v-show="tool === 'cut'"
                            class="space-y-3 text-sm"
                            data-test="video-cut"
                        >
                            <template v-if="piece">
                                <div class="flex items-center gap-1">
                                    <span
                                        class="min-w-0 flex-1 truncate font-medium"
                                        >Piece {{ chosen + 1 }} of
                                        {{ edit.pieces.length }}
                                        <span
                                            class="text-muted-foreground font-normal"
                                            >·
                                            {{
                                                videos[piece.source]?.name
                                            }}</span
                                        ></span
                                    >
                                    <Tip text="Earlier">
                                        <Button
                                            size="icon-sm"
                                            variant="ghost"
                                            aria-label="Earlier"
                                            :disabled="chosen === 0"
                                            @click="movePiece(-1)"
                                        >
                                            <ArrowLeft />
                                        </Button>
                                    </Tip>
                                    <Tip text="Later">
                                        <Button
                                            size="icon-sm"
                                            variant="ghost"
                                            aria-label="Later"
                                            :disabled="
                                                chosen ===
                                                edit.pieces.length - 1
                                            "
                                            @click="movePiece(1)"
                                        >
                                            <ArrowRight />
                                        </Button>
                                    </Tip>
                                    <Tip text="Take this piece out">
                                        <Button
                                            size="icon-sm"
                                            variant="ghost"
                                            aria-label="Take this piece out"
                                            :disabled="edit.pieces.length === 1"
                                            data-test="video-remove-piece"
                                            @click="removePiece"
                                        >
                                            <Trash2 />
                                        </Button>
                                    </Tip>
                                </div>
                                <div class="grid grid-cols-2 gap-2">
                                    <label
                                        v-for="end in ['from', 'to'] as const"
                                        :key="end"
                                        class="space-y-1"
                                    >
                                        <span
                                            class="text-muted-foreground text-xs"
                                            >{{
                                                end === 'from'
                                                    ? 'Starts at'
                                                    : 'Ends at'
                                            }}
                                            (s)</span
                                        >
                                        <div class="flex gap-1">
                                            <Input
                                                :model-value="piece[end]"
                                                type="number"
                                                step="0.1"
                                                min="0"
                                                class="h-8 min-w-0"
                                                :data-test="`video-piece-${end}`"
                                                @change="
                                                    setEnd(
                                                        end,
                                                        (
                                                            $event.target as HTMLInputElement
                                                        ).value,
                                                    )
                                                "
                                            />
                                            <Tip text="Set to the playhead">
                                                <Button
                                                    size="icon-sm"
                                                    variant="outline"
                                                    class="h-8 shrink-0"
                                                    aria-label="Set to the playhead"
                                                    :data-test="`video-piece-${end}-here`"
                                                    @click="setHere(end)"
                                                >
                                                    <Check />
                                                </Button>
                                            </Tip>
                                        </div>
                                    </label>
                                </div>
                                <div class="flex items-center gap-3">
                                    <span class="text-muted-foreground text-xs"
                                        >Speed</span
                                    >
                                    <Select
                                        :model-value="String(piece.speed)"
                                        @update:model-value="
                                            piece.speed = Number($event)
                                        "
                                    >
                                        <SelectTrigger
                                            size="sm"
                                            class="w-24"
                                            aria-label="Speed"
                                            data-test="video-piece-speed"
                                        >
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem
                                                v-for="speed in SPEEDS"
                                                :key="speed"
                                                :value="String(speed)"
                                                >{{ speed }}×</SelectItem
                                            >
                                        </SelectContent>
                                    </Select>
                                    <label
                                        class="ml-auto flex items-center gap-2 text-xs"
                                    >
                                        <Switch
                                            v-model="piece.mute"
                                            data-test="video-piece-mute"
                                        />
                                        Muted
                                    </label>
                                </div>
                                <p class="text-muted-foreground text-xs">
                                    Split at the playhead to cut a part out,
                                    then take that piece out. Tap a piece on the
                                    line below to choose it.
                                </p>
                            </template>
                        </div>

                        <!-- Words -->
                        <div
                            v-show="tool === 'words'"
                            class="space-y-2 text-sm"
                            data-test="video-words"
                        >
                            <Button
                                size="sm"
                                variant="outline"
                                class="w-full"
                                data-test="video-add-words"
                                @click="addWords"
                            >
                                <Type /> Words at the playhead
                            </Button>
                            <div
                                v-for="(words, n) in edit.texts"
                                :key="n"
                                class="space-y-2 rounded-md border p-2"
                                :class="n === chosenWords && 'border-primary'"
                                @focusin="chosenWords = n"
                            >
                                <div class="flex gap-1">
                                    <Input
                                        v-model="words.text"
                                        placeholder="What it says"
                                        class="h-8 min-w-0"
                                        data-test="video-words-text"
                                    />
                                    <Button
                                        size="icon-sm"
                                        variant="ghost"
                                        class="h-8 shrink-0"
                                        aria-label="Take these words out"
                                        @click="
                                            edit.texts.splice(n, 1);
                                            chosenWords = null;
                                        "
                                    >
                                        <X />
                                    </Button>
                                </div>
                                <div class="grid grid-cols-2 gap-1.5">
                                    <Input
                                        v-model.number="words.from"
                                        type="number"
                                        step="0.1"
                                        min="0"
                                        aria-label="Shows from (s)"
                                        class="h-8"
                                    />
                                    <Input
                                        v-model.number="words.to"
                                        type="number"
                                        step="0.1"
                                        min="0"
                                        aria-label="Until (s)"
                                        class="h-8"
                                    />
                                    <Select v-model="words.place">
                                        <SelectTrigger
                                            size="sm"
                                            aria-label="Where"
                                        >
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem
                                                v-for="(label, place) in PLACES"
                                                :key="place"
                                                :value="place"
                                                >{{ label }}</SelectItem
                                            >
                                        </SelectContent>
                                    </Select>
                                    <Select v-model="words.style">
                                        <SelectTrigger
                                            size="sm"
                                            aria-label="Look"
                                        >
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem
                                                v-for="(label, style) in STYLES"
                                                :key="style"
                                                :value="style"
                                                >{{ label }}</SelectItem
                                            >
                                        </SelectContent>
                                    </Select>
                                </div>
                            </div>
                            <p
                                v-if="!edit.texts.length"
                                class="text-muted-foreground text-xs"
                            >
                                A caption or a title, shown for a few seconds
                                from where the playhead is. Thai is fine.
                            </p>
                        </div>

                        <!-- Frame -->
                        <div
                            v-show="tool === 'frame'"
                            class="space-y-3 text-sm"
                            data-test="video-frame"
                        >
                            <SegmentTabs
                                v-model="edit.frame.aspect"
                                :options="ASPECT_TABS"
                                label="Shape"
                            />
                            <template v-if="edit.frame.aspect !== 'original'">
                                <RangeField
                                    v-model="edit.frame.x"
                                    label="Across"
                                    :min="0"
                                    :max="1"
                                    :step="0.01"
                                    :format="
                                        (v) =>
                                            v < 0.4
                                                ? 'Left'
                                                : v > 0.6
                                                  ? 'Right'
                                                  : 'Middle'
                                    "
                                />
                                <RangeField
                                    v-model="edit.frame.y"
                                    label="Up and down"
                                    :min="0"
                                    :max="1"
                                    :step="0.01"
                                    :format="
                                        (v) =>
                                            v < 0.4
                                                ? 'Top'
                                                : v > 0.6
                                                  ? 'Bottom'
                                                  : 'Middle'
                                    "
                                />
                                <p class="text-muted-foreground text-xs">
                                    Where the cut is taken from the video.
                                </p>
                            </template>
                            <div class="flex items-center gap-3">
                                <span class="text-muted-foreground text-xs"
                                    >Made at</span
                                >
                                <Select
                                    :model-value="String(edit.frame.size)"
                                    @update:model-value="
                                        edit.frame.size = Number(
                                            $event,
                                        ) as MediaEdit['frame']['size']
                                    "
                                >
                                    <SelectTrigger
                                        size="sm"
                                        class="w-32"
                                        aria-label="Size"
                                        data-test="video-size"
                                    >
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem
                                            v-for="(label, size) in SIZES"
                                            :key="size"
                                            :value="String(size)"
                                            >{{ label }}</SelectItem
                                        >
                                    </SelectContent>
                                </Select>
                            </div>
                        </div>

                        <!-- Sound -->
                        <div
                            v-show="tool === 'sound'"
                            class="space-y-3 text-sm"
                            data-test="video-sound"
                        >
                            <label class="block space-y-1">
                                <span class="text-muted-foreground text-xs"
                                    >Its own sound</span
                                >
                                <RangeField
                                    v-model="edit.sound.own"
                                    label="Its own sound"
                                    :min="0"
                                    :max="2"
                                    :step="0.05"
                                    :format="
                                        (v) =>
                                            v === 0
                                                ? 'Off'
                                                : `${Math.round(v * 100)}%`
                                    "
                                />
                            </label>
                            <div class="space-y-1">
                                <span class="text-muted-foreground text-xs"
                                    >Music</span
                                >
                                <div
                                    v-if="edit.sound.music"
                                    class="flex items-center gap-1"
                                >
                                    <Music
                                        class="text-muted-foreground size-4 shrink-0"
                                    />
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
                                    @click="picking = 'music'"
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
                        </div>
                    </div>
                </div>
            </template>

            <DialogFooter class="flex-row flex-wrap items-center gap-2">
                <p
                    v-if="render"
                    class="text-muted-foreground flex flex-1 items-center gap-2 text-xs"
                    data-test="video-making"
                >
                    <LoaderCircle class="size-4 animate-spin" />
                    {{
                        render.state === 'making'
                            ? `Making it… ${Math.round((render.done ?? 0) * 100)}%`
                            : 'Waiting its turn…'
                    }}
                </p>
                <Button
                    variant="outline"
                    class="flex-1 sm:flex-none"
                    @click="open = false"
                    >Cancel</Button
                >
                <!-- Save, and beside it how: as a copy, or in this one's place -->
                <div class="flex flex-1 sm:flex-none">
                    <Button
                        class="flex-1 rounded-r-none sm:flex-none"
                        :disabled="!edit || !changed || saving"
                        data-test="video-save"
                        @click="save"
                    >
                        <LoaderCircle
                            v-if="saving"
                            class="size-4 animate-spin"
                        />
                        {{ saveAs === 'replace' ? 'Replace' : 'Save as new' }}
                    </Button>
                    <DropdownMenu>
                        <DropdownMenuTrigger as-child>
                            <Button
                                class="border-primary-foreground/20 rounded-l-none border-l px-2"
                                :disabled="!edit || saving"
                                aria-label="How to save it"
                                data-test="video-save-as"
                            >
                                <ChevronDown class="size-4" />
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" class="w-64">
                            <DropdownMenuItem
                                class="items-start gap-2"
                                data-test="video-save-copy"
                                @select="saveAs = 'copy'"
                            >
                                <Check
                                    class="mt-0.5 size-4"
                                    :class="saveAs === 'replace' && 'invisible'"
                                />
                                <span>
                                    <span class="block">Save as new</span>
                                    <span
                                        class="text-muted-foreground block text-xs"
                                        >Beside this one, which stays as it
                                        is</span
                                    >
                                </span>
                            </DropdownMenuItem>
                            <DropdownMenuItem
                                class="items-start gap-2"
                                data-test="video-save-replace"
                                @select="saveAs = 'replace'"
                            >
                                <Check
                                    class="mt-0.5 size-4"
                                    :class="saveAs !== 'replace' && 'invisible'"
                                />
                                <span>
                                    <span class="block">Replace this one</span>
                                    <span
                                        class="text-muted-foreground block text-xs"
                                        >Everywhere it is shown. The original is
                                        kept in your Drive.</span
                                    >
                                </span>
                            </DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                </div>
            </DialogFooter>
        </DialogContent>
    </Dialog>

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
