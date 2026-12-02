<script setup lang="ts">
import { Head } from '@inertiajs/vue3';
import { Download } from '@lucide/vue';
import EmptyState from '@/components/common/EmptyState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import Downloader from '@/features/downloads/components/Downloader.vue';

// The Downloader app (#199): a video or a post's photos from a link, into
// one's own Drive. `on`: this machine has the downloader (VIDEO_URL).
defineProps<{ on: boolean }>();
</script>

<template>
    <Head title="Downloader" />

    <div
        class="mx-auto flex w-full max-w-4xl min-w-0 flex-1 flex-col gap-6 p-4 md:p-6"
    >
        <PageHeader
            :icon="Download"
            title="Downloader"
            description="A video, or every photo of a post, from a link into your Drive."
        />

        <EmptyState
            v-if="!on"
            :icon="Download"
            title="The downloader isn’t set up on this machine"
        >
            <p class="text-muted-foreground max-w-md text-sm">
                Add docker/video/compose.yml to COMPOSE_FILE and set VIDEO_URL
                in .env, then start it.
            </p>
        </EmptyState>

        <Downloader v-else />
    </div>
</template>
