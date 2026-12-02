<script setup lang="ts">
import { Head, Link, router } from '@inertiajs/vue3';
import {
    Clapperboard,
    FileImage,
    Music,
    Palette,
    Search,
    Video,
} from '@lucide/vue';
import { useDebounceFn } from '@vueuse/core';
import { computed, ref } from 'vue';
import PageHeader from '@/components/common/PageHeader.vue';
import SegmentTabs from '@/components/common/SegmentTabs.vue';
import { Input } from '@/components/ui/input';
import type { DriveFile } from '@/lib/drive';
import { owned } from '@/lib/projects';
import { index as driveIndex } from '@/routes/drive';
import { poster } from '@/routes/drive/files';
import { index as graphicsIndex } from '@/routes/graphics';
import { edit as editMedia, index as mediaIndex } from '@/routes/media';
import { index as projectGraphicsIndex } from '@/routes/projects/graphics';
import { index as projectDriveIndex } from '@/routes/projects/drive';
import { index as projectMediaIndex } from '@/routes/projects/media';

// The Media editor app: the videos, sounds and photos of wherever the page
// is, from every folder of its Drive, newest first. A tap opens one in its
// editor, on a page of its own -- a video or a sound in the media editor, a
// photo in the photo editor -- and what is made is kept in the Drive beside it.

type Kind = 'video' | 'audio' | 'image';
type Listed = DriveFile & {
    path: string | null;
    edited: boolean;
    edits_count?: number;
};

const props = defineProps<{
    files: Listed[];
    filters: { q: string; kind: Kind | null };
    counts: Partial<Record<Kind, number>>;
    /** How many designs the space has: their own tab. */
    graphics: number;
}>();

const route = owned(mediaIndex, projectMediaIndex);
const drive = owned(driveIndex, projectDriveIndex);

// ------------------------------------------------------------ Which
const kind = ref<Kind | 'all'>(props.filters.kind ?? 'all');
const q = ref(props.filters.q);

const tabs = computed(() => [
    {
        value: 'all' as const,
        label: 'All',
        count: Object.values(props.counts).reduce(
            (sum, n) => sum + (n ?? 0),
            0,
        ),
        test: 'media-all',
    },
    {
        value: 'video' as const,
        label: 'Videos',
        icon: Video,
        count: props.counts.video ?? 0,
        test: 'media-videos',
    },
    {
        value: 'audio' as const,
        label: 'Sounds',
        icon: Music,
        count: props.counts.audio ?? 0,
        test: 'media-sounds',
    },
    {
        value: 'image' as const,
        label: 'Photos',
        icon: FileImage,
        count: props.counts.image ?? 0,
        test: 'media-photos',
    },
    {
        value: 'graphics' as const,
        label: 'Graphics',
        icon: Palette,
        count: props.graphics,
        test: 'media-graphics',
    },
]);

function list() {
    router.get(
        route.url(),
        {
            ...(kind.value !== 'all' ? { kind: kind.value } : {}),
            ...(q.value.trim() ? { q: q.value.trim() } : {}),
        },
        { preserveState: true, preserveScroll: true, replace: true },
    );
}

const listSoon = useDebounceFn(list, 300);

const graphics = owned(graphicsIndex, projectGraphicsIndex);

function chooseKind(now: Kind | 'all' | 'graphics') {
    if (now === 'graphics') {
        router.visit(graphics.url());

        return;
    }

    kind.value = now;
    list();
}

// ------------------------------------------------------------ Editing one
// In its editor, on a page of its own; back comes here, to this list
const openEditor = (file: Listed) =>
    router.visit(
        editMedia.url(file.ref_id, {
            query: {
                back: window.location.pathname + window.location.search,
            },
        }),
    );
</script>

<template>
    <Head title="Media editor" />

    <div class="mx-auto w-full max-w-6xl space-y-4 p-4 md:p-6">
        <PageHeader
            :icon="Clapperboard"
            title="Media editor"
            description="Cut, join, caption and score videos and sounds, and edit photos. What you make is kept in the Drive beside the original."
        />

        <div class="flex flex-wrap items-center gap-2">
            <SegmentTabs
                :model-value="kind"
                :options="tabs"
                label="What to show"
                @update:model-value="chooseKind"
            />
            <div class="relative ml-auto w-full sm:w-64">
                <Search
                    class="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2"
                />
                <Input
                    v-model="q"
                    placeholder="Find by name"
                    class="h-9 pl-8"
                    data-test="media-search"
                    @update:model-value="listSoon"
                />
            </div>
        </div>

        <ul
            v-if="files.length"
            class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4"
            data-test="media-list"
        >
            <li v-for="file in files" :key="file.ref_id">
                <button
                    type="button"
                    class="group hover:border-primary/50 w-full overflow-hidden rounded-lg border text-left transition-colors"
                    :data-test="`media-${file.kind}`"
                    @click="openEditor(file)"
                >
                    <div
                        class="bg-muted relative flex aspect-video items-center justify-center overflow-hidden"
                    >
                        <img
                            v-if="file.kind === 'image'"
                            :src="file.url"
                            :alt="file.name"
                            loading="lazy"
                            class="size-full object-cover"
                        />
                        <!-- A small picture made on the server: a list of
                             many videos never loads each one -->
                        <img
                            v-else-if="file.kind === 'video'"
                            :src="poster.url(file.ref_id)"
                            :alt="file.name"
                            loading="lazy"
                            class="size-full object-cover"
                            @error="
                                (
                                    $event.target as HTMLImageElement
                                ).style.visibility = 'hidden'
                            "
                        />
                        <Music v-else class="text-muted-foreground size-8" />
                        <span
                            class="absolute top-1.5 left-1.5 flex items-center gap-1 rounded bg-black/60 px-1.5 py-0.5 text-[10px] text-white"
                        >
                            <component
                                :is="
                                    file.kind === 'video'
                                        ? Video
                                        : file.kind === 'audio'
                                          ? Music
                                          : FileImage
                                "
                                class="size-3"
                            />
                            {{
                                file.kind === 'video'
                                    ? 'Video'
                                    : file.kind === 'audio'
                                      ? 'Sound'
                                      : 'Photo'
                            }}
                        </span>
                        <span
                            v-if="file.edited"
                            class="bg-primary text-primary-foreground absolute top-1.5 right-1.5 rounded px-1.5 py-0.5 text-[10px]"
                            >Edited</span
                        >
                    </div>
                    <div class="space-y-0.5 p-2">
                        <p class="truncate text-sm font-medium">
                            {{ file.name }}
                        </p>
                        <p class="text-muted-foreground truncate text-xs">
                            {{ file.path ?? 'Drive' }}
                        </p>
                    </div>
                </button>
            </li>
        </ul>

        <div
            v-else
            class="text-muted-foreground rounded-lg border border-dashed p-10 text-center text-sm"
            data-test="media-none"
        >
            <template v-if="filters.q"
                >Nothing called “{{ filters.q }}”.</template
            >
            <template v-else>
                No videos, sounds or photos here yet.
                <Link :href="drive.url()" class="text-primary underline"
                    >Add them in the Drive</Link
                >, then edit them here.
            </template>
        </div>
    </div>
</template>
