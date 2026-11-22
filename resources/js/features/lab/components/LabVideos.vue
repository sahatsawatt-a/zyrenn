<script setup lang="ts">
import { Link } from '@inertiajs/vue3';
import { Download, FolderOpen, Search, Square, X } from '@lucide/vue';
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { toast } from 'vue-sonner';
import Tip from '@/components/common/Tip.vue';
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
import type {
    VideoDownload,
    VideoLook,
    VideoQuality,
} from '@/features/lab/api';
import {
    downloadVideo,
    forgetVideo,
    lookAtVideo,
    stopVideo,
    videoDownloads,
} from '@/features/lab/api';
import { formatBytes } from '@/lib/utils';
import { index as driveIndex } from '@/routes/drive';

// The Drive takes a file up to this big (DriveFile::MAX_KB)
const MOST_BYTES = 500 * 1024 * 1024;

const link = ref('');
const looking = ref(false);
const problem = ref<string | null>(null);
const look = ref<VideoLook | null>(null);
const quality = ref<VideoQuality>('best');
const starting = ref(false);
const downloads = ref<VideoDownload[]>([]);

// ------------------------------------------------------------------ Look
async function lookAt(): Promise<void> {
    const url = link.value.trim();

    if (!url || looking.value) return;

    looking.value = true;
    problem.value = null;
    look.value = null;

    try {
        look.value = await lookAtVideo(url);
        quality.value = firstChoice(look.value);
    } catch (error) {
        problem.value = (error as Error).message;
    } finally {
        looking.value = false;
    }
}

// The highest quality up to 1080p that fits in the Drive, as far as is known:
// more is rarely wanted, and soon too big
function firstChoice(seen: VideoLook): VideoQuality {
    const fits = seen.heights.find(
        (h) => h <= 1080 && (seen.sizes[String(h)] ?? 0) <= MOST_BYTES,
    );

    if (fits !== undefined) return `${fits}`;

    return seen.heights.length ? 'best' : 'audio';
}

const choices = computed(() => {
    if (!look.value) return [];

    const about = (key: string) => {
        const size = look.value?.sizes[key];

        return size ? ` · about ${formatBytes(size)}` : '';
    };

    return [
        ...(look.value.heights.length
            ? [{ value: 'best' as VideoQuality, label: 'Best there is' }]
            : []),
        ...look.value.heights.map((h) => ({
            value: `${h}` as VideoQuality,
            label: `${h}p${about(String(h))}`,
        })),
        {
            value: 'audio' as VideoQuality,
            label: `Sound only${about('audio')}`,
        },
    ];
});

// Known to be more than the Drive takes
const tooBig = computed(
    () => (look.value?.sizes[quality.value] ?? 0) > MOST_BYTES,
);

async function download(): Promise<void> {
    if (!look.value || starting.value) return;

    starting.value = true;

    try {
        const started = await downloadVideo(
            look.value.url ?? link.value.trim(),
            quality.value,
            look.value,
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
const going = (one: VideoDownload) =>
    one.status === 'waiting' ||
    one.status === 'downloading' ||
    one.status === 'saving';

let timer: ReturnType<typeof setTimeout> | undefined;
let gone = false;

// Asked again each second while one is on its way, and not after
async function follow(): Promise<void> {
    clearTimeout(timer);

    try {
        downloads.value = await videoDownloads();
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

async function stop(one: VideoDownload): Promise<void> {
    try {
        replace(await stopVideo(one.ref_id));
    } catch (error) {
        toast.error((error as Error).message);
    }
}

async function forget(one: VideoDownload): Promise<void> {
    try {
        await forgetVideo(one.ref_id);
        downloads.value = downloads.value.filter(
            (other) => other.ref_id !== one.ref_id,
        );
    } catch (error) {
        toast.error((error as Error).message);
    }
}

function replace(one: VideoDownload): void {
    downloads.value = downloads.value.map((other) =>
        other.ref_id === one.ref_id ? one : other,
    );
}

// ------------------------------------------------------------------ Words
function clock(seconds: number | null): string {
    if (seconds === null) return '';

    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = String(seconds % 60).padStart(2, '0');

    return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

function qualityWords(value: VideoQuality): string {
    if (value === 'best') return 'Best';
    if (value === 'audio') return 'Sound only';

    return `${value}p`;
}

function state(one: VideoDownload): string {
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
                one.speed ? `${formatBytes(one.speed)}/s` : null,
                one.eta ? `${clock(one.eta)} left` : null,
            ];

            return bits.filter(Boolean).join(' · ');
        }
        case 'saving':
            return 'Putting it in your Drive';
        case 'done':
            return `In your Drive, in Downloads${one.file ? ` · ${formatBytes(one.file.size)}` : ''}`;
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
            Paste a link to a video (YouTube, Facebook, TikTok, Vimeo, X and
            many more) and download it into your Drive, in Downloads.
        </p>

        <form class="flex gap-2" @submit.prevent="lookAt">
            <Input
                v-model="link"
                type="url"
                inputmode="url"
                placeholder="https://www.youtube.com/watch?v=…"
                aria-label="A link to a video"
                class="min-w-0 flex-1"
                data-test="lab-video-link"
            />
            <Button
                type="submit"
                :disabled="!link.trim() || looking"
                data-test="lab-video-look"
            >
                <Spinner v-if="looking" />
                <Search v-else />
                Look
            </Button>
        </form>

        <p
            v-if="problem"
            class="text-destructive text-sm"
            data-test="lab-video-problem"
        >
            {{ problem }}
        </p>

        <!-- What the link is, and how to have it -->
        <div
            v-if="look"
            class="flex flex-col gap-4 rounded-xl border p-3 sm:flex-row"
            data-test="lab-video-look-result"
        >
            <img
                v-if="look.picture"
                :src="look.picture"
                alt=""
                referrerpolicy="no-referrer"
                class="aspect-video w-full shrink-0 rounded-lg bg-black object-cover sm:w-48"
            />
            <div class="flex min-w-0 flex-1 flex-col gap-3">
                <div class="min-w-0">
                    <p class="line-clamp-2 font-medium">{{ look.title }}</p>
                    <p class="text-muted-foreground truncate text-sm">
                        {{
                            [look.uploader, clock(look.duration), look.site]
                                .filter(Boolean)
                                .join(' · ')
                        }}
                    </p>
                </div>
                <div class="flex flex-wrap items-center gap-2">
                    <Select v-model="quality">
                        <SelectTrigger
                            class="w-full sm:w-56"
                            aria-label="Quality"
                            data-test="lab-video-quality"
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
                    <Button
                        :disabled="starting || tooBig"
                        data-test="lab-video-download"
                        @click="download"
                    >
                        <Spinner v-if="starting" />
                        <Download v-else />
                        Download
                    </Button>
                </div>
                <p v-if="tooBig" class="text-destructive text-xs">
                    That’s bigger than the Drive takes (500 MB). Pick a lower
                    quality, or sound only.
                </p>
            </div>
        </div>

        <!-- One's downloads, the newest first -->
        <ul
            v-if="downloads.length"
            class="flex flex-col divide-y rounded-xl border"
            data-test="lab-video-list"
        >
            <li
                v-for="one in downloads"
                :key="one.ref_id"
                class="flex items-center gap-3 p-3"
                :data-status="one.status"
                data-test="lab-video-row"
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
                        data-test="lab-video-state"
                    >
                        <span class="text-foreground/70"
                            >{{ qualityWords(one.quality) }} ·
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
                    <Tip v-if="one.file?.folder" text="Open in the Drive">
                        <Button
                            variant="ghost"
                            size="icon"
                            as-child
                            data-test="lab-video-open"
                        >
                            <Link
                                :href="
                                    driveIndex.url({
                                        query: { folder: one.file.folder },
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
                            data-test="lab-video-stop"
                            @click="stop(one)"
                        >
                            <Square />
                        </Button>
                    </Tip>
                    <Tip v-else text="Take off the list (the file stays)">
                        <Button
                            variant="ghost"
                            size="icon"
                            aria-label="Take off the list"
                            data-test="lab-video-forget"
                            @click="forget(one)"
                        >
                            <X />
                        </Button>
                    </Tip>
                </div>
            </li>
        </ul>
    </div>
</template>
