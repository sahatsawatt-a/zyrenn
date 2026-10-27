<script setup lang="ts">
import { Play } from '@lucide/vue';
import { ref } from 'vue';
import { youTubeEmbed, youTubeThumbnail } from '@/lib/youtube';

// A video that walks through setting a connection up, beside its form: its
// picture first, and YouTube's player -- the one that sets no cookies until
// it is played -- only once it is asked for, so a form opened is not slowed
// by a player nobody starts.
defineProps<{ id: string; title: string; channel?: string }>();

const playing = ref(false);
</script>

<template>
    <div
        class="bg-muted relative aspect-video w-full overflow-hidden rounded-md border"
        data-connection-video
    >
        <iframe
            v-if="playing"
            :src="`${youTubeEmbed(id)}&autoplay=1`"
            :title="title"
            class="absolute inset-0 size-full"
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            referrerpolicy="strict-origin-when-cross-origin"
        />
        <button
            v-else
            type="button"
            class="group absolute inset-0 size-full"
            :aria-label="`Play: ${title}`"
            data-connection-video-play
            @click="playing = true"
        >
            <img
                :src="youTubeThumbnail(id)"
                alt=""
                class="size-full object-cover"
                loading="lazy"
            />
            <span
                class="absolute inset-0 flex items-center justify-center bg-black/25 transition-colors group-hover:bg-black/40"
            >
                <span
                    class="flex size-12 items-center justify-center rounded-full bg-red-600 text-white shadow-lg"
                >
                    <Play class="ml-0.5 size-6 fill-current" />
                </span>
            </span>
            <span
                class="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent px-3 pt-6 pb-2 text-left text-xs text-white"
            >
                {{ title }}
                <span v-if="channel" class="block opacity-75">{{
                    channel
                }}</span>
            </span>
        </button>
    </div>
</template>
