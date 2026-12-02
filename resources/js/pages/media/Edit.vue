<script setup lang="ts">
import { Head, router } from '@inertiajs/vue3';
import { ref, watch } from 'vue';
import { toast } from 'vue-sonner';
import MediaEditor from '@/components/media-editor/MediaEditor.vue';
import PhotoEditor from '@/components/photo/PhotoEditor.vue';
import type { DriveFile } from '@/lib/drive';

// A video, a sound or a photo in its editor, taking the whole page as the
// app's other editors do. Closing it, or saving, goes back to where it was
// opened from: the Media app, or the Drive.

const props = defineProps<{
    file: DriveFile;
    /** Where it was opened from, to go back to. */
    back: string;
}>();

const open = ref(true);

watch(open, (now) => {
    if (!now) {
        router.visit(props.back);
    }
});

// Saving closes it too, and so goes back as well
const saved = (made: { file?: DriveFile }) =>
    toast.success(
        made.file ? `Kept in the Drive as “${made.file.name}”.` : 'Kept.',
    );
</script>

<template>
    <Head :title="`Edit ${file.name}`" />

    <!-- Under the app's header, and inside its margin above and below on a wide screen -->
    <div class="h-[calc(100dvh-4rem)] min-h-0 md:h-[calc(100dvh-5rem)]">
        <PhotoEditor
            v-if="file.kind === 'image' || file.layered"
            v-model:open="open"
            page
            :src="file.url"
            @saved="saved"
        />
        <MediaEditor
            v-else
            v-model:open="open"
            page
            :src="file.url"
            @saved="saved"
        />
    </div>
</template>
