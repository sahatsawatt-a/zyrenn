<script setup lang="ts">
import { AudioLines, LoaderCircle, Search } from '@lucide/vue';
import { ref, useTemplateRef, watch } from 'vue';
import { toast } from 'vue-sonner';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { listDriveMedia } from '@/lib/drive';
import type { DriveFile } from '@/lib/drive';

// A sound file for a layer, from this device or the Drive. Asked for by whoever
// holds it (openDevice, openDrive), which then gets the file chosen.

const emit = defineEmits<{ chosen: [source: File | DriveFile] }>();

const input = useTemplateRef<HTMLInputElement>('input');
const browsing = ref(false);
const loading = ref(false);
const query = ref('');
const files = ref<DriveFile[]>([]);

const openDevice = () => input.value?.click();
const openDrive = () => {
    browsing.value = true;
};

defineExpose({ openDevice, openDrive });

const fromDevice = (event: Event) => {
    const field = event.target as HTMLInputElement;
    const file = field.files?.[0];
    // The same file can be chosen again
    field.value = '';

    if (file) {
        emit('chosen', file);
    }
};

let asked = 0;

const load = async () => {
    const now = ++asked;
    loading.value = true;

    try {
        const found = await listDriveMedia('any', query.value.trim());

        if (now === asked) {
            files.value = found.filter((file) => file.kind === 'audio');
        }
    } catch {
        toast.error('Couldn’t open the Drive.');
    } finally {
        if (now === asked) {
            loading.value = false;
        }
    }
};

let typing: ReturnType<typeof setTimeout> | undefined;

watch(browsing, (open) => open && load());
watch(query, () => {
    clearTimeout(typing);
    typing = setTimeout(load, 250);
});

const take = (file: DriveFile) => {
    browsing.value = false;
    emit('chosen', file);
};
</script>

<template>
    <input
        ref="input"
        type="file"
        accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.oga,.flac,.opus"
        class="hidden"
        data-test="music-sound-file"
        @change="fromDevice"
    />
    <Dialog v-model:open="browsing">
        <DialogContent class="sm:max-w-lg" data-test="music-sound-drive">
            <DialogHeader>
                <DialogTitle>A sound from the Drive</DialogTitle>
                <DialogDescription class="sr-only">
                    Choose a sound file to put on the layer.
                </DialogDescription>
            </DialogHeader>
            <div class="relative">
                <Search
                    class="text-muted-foreground absolute top-2.5 left-2.5 size-4"
                />
                <Input
                    v-model="query"
                    class="pl-8"
                    placeholder="Search by name"
                    aria-label="Search the Drive"
                />
            </div>
            <div class="grid max-h-80 gap-1 overflow-y-auto">
                <p
                    v-if="loading && !files.length"
                    class="text-muted-foreground flex items-center gap-2 p-2 text-sm"
                >
                    <LoaderCircle class="size-4 animate-spin" /> Looking…
                </p>
                <p
                    v-else-if="!files.length"
                    class="text-muted-foreground p-2 text-sm"
                >
                    No sound files here yet.
                </p>
                <Button
                    v-for="file in files"
                    :key="file.ref_id"
                    variant="ghost"
                    class="justify-start"
                    data-test="music-sound-drive-file"
                    @click="take(file)"
                >
                    <AudioLines />
                    <span class="truncate">{{ file.name }}</span>
                </Button>
            </div>
        </DialogContent>
    </Dialog>
</template>
