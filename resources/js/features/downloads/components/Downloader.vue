<script setup lang="ts">
import { Link } from '@inertiajs/vue3';
import { Download, FolderOpen, Play, Search, Square, X } from '@lucide/vue';
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { toast } from 'vue-sonner';
import Tip from '@/components/common/Tip.vue';
import MediaViewer from '@/components/media/MediaViewer.vue';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import { useMediaViewer } from '@/composables/useMediaViewer';
import type {
    Download as DownloadRow,
    DownloadQuality,
    LinkLook,
} from '@/features/downloads/api';
import {
    forgetDownload,
    listDownloads,
    lookAtLink,
    startDownload,
    stopDownload,
} from '@/features/downloads/api';
import { formatBytes } from '@/lib/utils';
import { index as driveIndex } from '@/routes/drive';

// The Downloader (#185, #199): a link to a video or a post looked at, then
// downloaded into one's Drive, in Downloads -- a video at a quality (with its
// cover picture, when asked), or every photo and video of a post, into a
// folder of the post's name there.

// The Drive takes a file up to this big (DriveFile::MAX_KB)
const MOST_BYTES = 500 * 1024 * 1024;
// A post's pieces shown before "and n more"
const SHOWN_PIECES = 12;

const link = ref('');
const looking = ref(false);
const problem = ref<string | null>(null);
const look = ref<LinkLook | null>(null);
const quality = ref<DownloadQuality>('best');
const cover = ref(false);
const starting = ref(false);
const downloads = ref<DownloadRow[]>([]);
const viewer = useMediaViewer();

// ------------------------------------------------------------------ Look
async function lookAt(): Promise<void> {
    const url = link.value.trim();

    if (!url || looking.value) return;

    looking.value = true;
    problem.value = null;
    look.value = null;

    try {
        look.value = await lookAtLink(url);
        quality.value = firstChoice(look.value);
        cover.value = false;
    } catch (error) {
        problem.value = (error as Error).message;
    } finally {
        looking.value = false;
    }
}

// A post comes whole; a video at the highest quality up to 1080p that fits in
// the Drive, as far as is known: more is rarely wanted, and soon too big
function firstChoice(seen: LinkLook): DownloadQuality {
    if (seen.kind === 'post') return 'post';

    const fits = seen.heights.find(
        (h) => h <= 1080 && (seen.sizes[String(h)] ?? 0) <= MOST_BYTES,
    );

    if (fits !== undefined) return `${fits}`;

    return seen.heights.length ? 'best' : 'audio';
}

const isPost = computed(() => look.value?.kind === 'post');
const pieces = computed(() => look.value?.items ?? []);

const choices = computed(() => {
    if (!look.value || isPost.value) return [];

    const about = (key: string) => {
        const size = look.value?.sizes[key];

        return size ? ` · about ${formatBytes(size)}` : '';
    };

    return [
        ...(look.value.heights.length
            ? [{ value: 'best' as DownloadQuality, label: 'Best there is' }]
            : []),
        ...look.value.heights.map((h) => ({
            value: `${h}` as DownloadQuality,
            label: `${h}p${about(String(h))}`,
        })),
        {
            value: 'audio' as DownloadQuality,
            label: `Sound only${about('audio')}`,
        },
    ];
});

// Known to be more than the Drive takes
const tooBig = computed(
    () => (look.value?.sizes[quality.value] ?? 0) > MOST_BYTES,
);

// A cover is a picture's: there is one, and more than sound is downloaded
const canCover = computed(
    () => !!look.value?.picture && !isPost.value && quality.value !== 'audio',
);

function counted(many: { kind: 'photo' | 'video' }[]): string {
    const photos = many.filter((one) => one.kind === 'photo').length;
    const videos = many.length - photos;
    const say = (n: number, word: string) =>
        n ? `${n} ${word}${n === 1 ? '' : 's'}` : null;

    return [say(photos, 'photo'), say(videos, 'video')]
        .filter(Boolean)
        .join(' and ');
}

function showPiece(at: number): void {
    viewer.open(
        pieces.value
            .filter((one) => one.picture)
            .map((one) => ({ type: 'image' as const, src: one.picture! })),
        at,
    );
}

async function download(): Promise<void> {
    if (!look.value || starting.value) return;

    starting.value = true;

    try {
        const started = await startDownload(
            look.value.url ?? link.value.trim(),
            quality.value,
            look.value,
            canCover.value && cover.value,
        );
        downloads.value = [started, ...downloads.value];
        look.value = null;
        link.value = '';
        follow();
    } catch (error) {
        problem.value = (error as Error).message;
    } finally {
        starting.value = false;
    }
}

// ------------------------------------------------------------------ The list
const going = (one: DownloadRow) =>
    one.status === 'waiting' ||
    one.status === 'downloading' ||
    one.status === 'saving';

let timer: ReturnType<typeof setTimeout> | undefined;
let gone = false;

// Asked again each second while one is on its way, and not after
async function follow(): Promise<void> {
    clearTimeout(timer);

    try {
        downloads.value = await listDownloads();
    } catch {
        // Asked again in a moment
    }

    if (!gone && downloads.value.some(going)) {
        timer = setTimeout(follow, 1000);
    }
}

onMounted(follow);
onBeforeUnmount(() => {
    gone = true;
    clearTimeout(timer);
});

async function stop(one: DownloadRow): Promise<void> {
    try {
        replace(await stopDownload(one.ref_id));
    } catch (error) {
        toast.error((error as Error).message);
    }
}

async function forget(one: DownloadRow): Promise<void> {
    try {
        await forgetDownload(one.ref_id);
        downloads.value = downloads.value.filter(
            (other) => other.ref_id !== one.ref_id,
        );
    } catch (error) {
        toast.error((error as Error).message);
    }
}

function replace(one: DownloadRow): void {
    downloads.value = downloads.value.map((other) =>
        other.ref_id === one.ref_id ? one : other,
    );
}

// Where its files are in the Drive: the post's folder, or Downloads
const folderOf = (one: DownloadRow) =>
    one.folder?.ref_id ?? one.file?.folder ?? null;

// ------------------------------------------------------------------ Words
function clock(seconds: number | null): string {
    if (seconds === null) return '';

    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = String(seconds % 60).padStart(2, '0');

    return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

function qualityWords(one: DownloadRow): string {
    if (one.quality === 'post') return 'Post';
    if (one.quality === 'best') return one.cover ? 'Best + cover' : 'Best';
    if (one.quality === 'audio') return 'Sound only';

    return `${one.quality}p${one.cover ? ' + cover' : ''}`;
}

function state(one: DownloadRow): string {
    switch (one.status) {
        case 'waiting':
            return 'Waiting to start';
        case 'downloading': {
            const bits = [
                `${one.percent}%`,
                one.stage === 'sound' ? 'the sound' : null,
                one.stage === 'merging'
                    ? 'putting picture and sound together'
                    : null,
                one.stage === 'cover' ? 'the cover picture' : null,
                // A post's: "photo 3 of 10"
                one.stage && /^(photo|video) \d+ of \d+$/.test(one.stage)
                    ? one.stage
                    : null,
                one.speed ? `${formatBytes(one.speed)}/s` : null,
                one.eta ? `${clock(one.eta)} left` : null,
            ];

            return bits.filter(Boolean).join(' · ');
        }
        case 'saving':
            return one.of && one.of > 1
                ? `Putting them in your Drive · ${one.kept ?? 0} of ${one.of}`
                : 'Putting it in your Drive';
        case 'done': {
            const where = one.folder?.name ?? 'Downloads';
            const inside =
                one.quality === 'post' && one.folder
                    ? `Downloads / ${where}`
                    : where;
            const many =
                one.files > 1
                    ? `${one.files} files · ${formatBytes(one.bytes ?? 0)}`
                    : one.file
                      ? formatBytes(one.file.size)
                      : null;

            return [`In your Drive, in ${inside}`, many]
                .filter(Boolean)
                .join(' · ');
        }
        case 'stopped':
            return 'Stopped';
        default:
            return one.error ?? 'It couldn’t be downloaded.';
    }
}
</script>

<template>
    <div class="flex flex-col gap-5">
        <p class="text-muted-foreground text-sm">
            Paste a link to a video (YouTube, Facebook, TikTok, Instagram, X and
            many more) or to a post of photos, and download it into your Drive,
            in Downloads.
        </p>

        <form class="flex gap-2" @submit.prevent="lookAt">
            <Input
                v-model="link"
                type="url"
                inputmode="url"
                placeholder="https://www.instagram.com/p/…"
                aria-label="A link to a video or a post"
                class="min-w-0 flex-1"
                data-test="download-link"
            />
            <Button
                type="submit"
                :disabled="!link.trim() || looking"
                data-test="download-look"
            >
                <Spinner v-if="looking" />
                <Search v-else />
                Look
            </Button>
        </form>

        <p
            v-if="problem"
            class="text-destructive text-sm"
            data-test="download-problem"
        >
            {{ problem }}
        </p>

        <!-- What the link is, and how to have it -->
        <div
            v-if="look"
            class="flex flex-col gap-4 rounded-xl border p-3"
            :class="{ 'sm:flex-row': !isPost }"
            :data-kind="look.kind"
            data-test="download-look-result"
        >
            <img
                v-if="look.picture && !isPost"
                :src="look.picture"
                alt=""
                referrerpolicy="no-referrer"
                class="aspect-video w-full shrink-0 rounded-lg bg-black object-cover sm:w-48"
            />
            <div class="flex min-w-0 flex-1 flex-col gap-3">
                <div class="min-w-0">
                    <p class="line-clamp-2 font-medium">{{ look.title }}</p>
                    <p
                        class="text-muted-foreground truncate text-sm"
                        data-test="download-look-about"
                    >
                        {{
                            [
                                look.uploader,
                                isPost ? counted(pieces) : clock(look.duration),
                                look.site,
                            ]
                                .filter(Boolean)
                                .join(' · ')
                        }}
                    </p>
                </div>

                <!-- A post's pieces, each opening larger -->
                <ul
                    v-if="isPost"
                    class="grid grid-cols-4 gap-1.5 sm:grid-cols-6"
                    data-test="download-pieces"
                >
                    <li
                        v-for="(piece, at) in pieces.slice(0, SHOWN_PIECES)"
                        :key="at"
                        class="relative"
                    >
                        <button
                            type="button"
                            class="bg-muted block aspect-square w-full overflow-hidden rounded-md"
                            :aria-label="`${piece.kind === 'video' ? 'Video' : 'Photo'} ${at + 1}`"
                            :disabled="!piece.picture"
                            @click="showPiece(at)"
                        >
                            <img
                                v-if="piece.picture"
                                :src="piece.picture"
                                alt=""
                                loading="lazy"
                                referrerpolicy="no-referrer"
                                class="size-full object-cover"
                            />
                        </button>
                        <Play
                            v-if="piece.kind === 'video'"
                            class="pointer-events-none absolute top-1 right-1 size-4 fill-white text-white drop-shadow"
                        />
                    </li>
                    <li
                        v-if="pieces.length > SHOWN_PIECES"
                        class="text-muted-foreground bg-muted flex aspect-square items-center justify-center rounded-md text-xs"
                    >
                        and {{ pieces.length - SHOWN_PIECES }} more
                    </li>
                </ul>

                <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
                    <Select v-if="!isPost" v-model="quality">
                        <SelectTrigger
                            class="w-full sm:w-56"
                            aria-label="Quality"
                            data-test="download-quality"
                        >
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem
                                v-for="choice in choices"
                                :key="choice.value"
                                :value="choice.value"
                                >{{ choice.label }}</SelectItem
                            >
                        </SelectContent>
                    </Select>
                    <label
                        v-if="canCover"
                        class="flex items-center gap-2 text-sm"
                    >
                        <Switch v-model="cover" data-test="download-cover" />
                        Also keep the cover picture
                    </label>
                    <Button
                        :disabled="starting || tooBig"
                        data-test="download-start"
                        @click="download"
                    >
                        <Spinner v-if="starting" />
                        <Download v-else />
                        {{
                            isPost
                                ? `Download ${pieces.length === 1 ? 'it' : `all ${pieces.length}`}`
                                : 'Download'
                        }}
                    </Button>
                </div>
                <p v-if="tooBig" class="text-destructive text-xs">
                    That’s bigger than the Drive takes (500 MB). Pick a lower
                    quality, or sound only.
                </p>
                <p v-if="isPost" class="text-muted-foreground text-xs">
                    Each at its full size, into Downloads / {{ look.title }}.
                </p>
            </div>
        </div>

        <!-- One's downloads, the newest first -->
        <ul
            v-if="downloads.length"
            class="flex flex-col divide-y rounded-xl border"
            data-test="download-list"
        >
            <li
                v-for="one in downloads"
                :key="one.ref_id"
                class="flex items-center gap-3 p-3"
                :data-status="one.status"
                data-test="download-row"
            >
                <img
                    v-if="one.picture"
                    :src="one.picture"
                    alt=""
                    referrerpolicy="no-referrer"
                    class="hidden aspect-video w-24 shrink-0 rounded-md bg-black object-cover sm:block"
                />
                <div class="flex min-w-0 flex-1 flex-col gap-1">
                    <p class="truncate text-sm font-medium">
                        {{ one.title ?? one.url }}
                    </p>
                    <p
                        class="truncate text-xs"
                        :class="
                            one.status === 'failed'
                                ? 'text-destructive'
                                : 'text-muted-foreground'
                        "
                        data-test="download-state"
                    >
                        <span class="text-foreground/70"
                            >{{ qualityWords(one) }} ·
                        </span>
                        {{ state(one) }}
                    </p>
                    <div
                        v-if="going(one)"
                        class="bg-muted h-1.5 overflow-hidden rounded-full"
                    >
                        <div
                            class="bg-primary h-full transition-[width]"
                            :class="{
                                'animate-pulse': one.status !== 'downloading',
                            }"
                            :style="{
                                width: `${one.status === 'waiting' ? 2 : one.percent}%`,
                            }"
                        ></div>
                    </div>
                </div>
                <div class="flex shrink-0 items-center gap-1">
                    <Tip
                        v-if="one.status === 'done' && folderOf(one)"
                        text="Open in the Drive"
                    >
                        <Button
                            variant="ghost"
                            size="icon"
                            as-child
                            data-test="download-open"
                        >
                            <Link
                                :href="
                                    driveIndex.url({
                                        query: { folder: folderOf(one)! },
                                    })
                                "
                                aria-label="Open in the Drive"
                            >
                                <FolderOpen />
                            </Link>
                        </Button>
                    </Tip>
                    <Tip v-if="going(one)" text="Stop">
                        <Button
                            variant="ghost"
                            size="icon"
                            aria-label="Stop"
                            data-test="download-stop"
                            @click="stop(one)"
                        >
                            <Square />
                        </Button>
                    </Tip>
                    <Tip v-else text="Take off the list (the files stay)">
                        <Button
                            variant="ghost"
                            size="icon"
                            aria-label="Take off the list"
                            data-test="download-forget"
                            @click="forget(one)"
                        >
                            <X />
                        </Button>
                    </Tip>
                </div>
            </li>
        </ul>

        <MediaViewer />
    </div>
</template>
