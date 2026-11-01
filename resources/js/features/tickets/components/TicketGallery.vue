<script setup lang="ts">
import { ImagePlus, Play, Video, X } from '@lucide/vue';
import Tip from '@/components/common/Tip.vue';
import { isVideo } from '@/features/tickets/tickets';
import type { Ticket } from '@/features/tickets/tickets';
import type { MediaKind } from '@/lib/drive';

// A ticket's pictures and videos, each opened in the viewer by a click;
// up to twelve, added from the Drive or a device, and taken off one by one.

defineProps<{ ticket: Ticket; canChange: boolean }>();

const emit = defineEmits<{
    show: [index: number];
    takeOff: [index: number];
    add: [kind: MediaKind];
}>();
</script>

<template>
    <section data-test="ticket-gallery">
        <h3 class="ticket-h">
            Pictures and videos
            <span
                v-if="ticket.pictures.length"
                class="text-muted-foreground font-medium tracking-normal normal-case"
                >{{ ticket.pictures.length }}</span
            >
        </h3>
        <div class="grid grid-cols-3 gap-2 sm:grid-cols-4">
            <div
                v-for="(one, index) in ticket.pictures"
                :key="`${one.src}-${index}`"
                class="group relative"
            >
                <button
                    type="button"
                    class="bg-muted relative block aspect-[4/3] w-full overflow-hidden rounded-lg border"
                    :aria-label="`Open ${one.name || (isVideo(one) ? 'the video' : 'the picture')}`"
                    :data-test="
                        isVideo(one) ? 'ticket-video' : 'ticket-picture'
                    "
                    @click="emit('show', index)"
                >
                    <template v-if="isVideo(one)">
                        <video
                            :src="`${one.src}#t=0.1`"
                            class="size-full object-cover"
                            preload="metadata"
                            muted
                            playsinline
                        />
                        <span
                            class="absolute inset-0 grid place-items-center bg-black/20 text-white"
                        >
                            <Play class="size-6 fill-current" />
                        </span>
                    </template>
                    <img
                        v-else
                        :src="one.src"
                        :alt="one.name"
                        class="size-full object-cover"
                        loading="lazy"
                    />
                </button>
                <Tip
                    v-if="canChange"
                    :text="
                        isVideo(one)
                            ? 'Take this video off'
                            : 'Take this picture off'
                    "
                >
                    <button
                        type="button"
                        class="bg-background absolute -top-1.5 -right-1.5 hidden size-6 items-center justify-center rounded-full border shadow-sm group-hover:flex focus-visible:flex max-sm:flex"
                        :aria-label="
                            isVideo(one)
                                ? 'Take this video off'
                                : 'Take this picture off'
                        "
                        @click="emit('takeOff', index)"
                    >
                        <X class="size-3" />
                    </button>
                </Tip>
            </div>
            <template v-if="canChange && ticket.pictures.length < 12">
                <button
                    type="button"
                    class="ticket-add"
                    data-test="ticket-add-picture"
                    @click="emit('add', 'image')"
                >
                    <ImagePlus class="size-4" /> Picture
                </button>
                <button
                    type="button"
                    class="ticket-add"
                    data-test="ticket-add-video"
                    @click="emit('add', 'video')"
                >
                    <Video class="size-4" /> Video
                </button>
            </template>
        </div>
        <p
            v-if="!canChange && !ticket.pictures.length"
            class="text-muted-foreground text-sm"
        >
            None
        </p>
    </section>
</template>

<style scoped>
.ticket-add {
    display: flex;
    aspect-ratio: 4 / 3;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.25rem;
    border: 1px dashed var(--border);
    border-radius: var(--radius-lg);
    color: var(--muted-foreground);
    font-size: 0.75rem;
}

.ticket-add:hover {
    border-color: color-mix(in oklab, var(--foreground) 40%, transparent);
    color: var(--foreground);
}
</style>
