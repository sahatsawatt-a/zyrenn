<script setup lang="ts">
import { File as FileIcon, HardDrive, Upload, X } from '@lucide/vue';
import { useFileDialog } from '@vueuse/core';
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import type { DriveFile } from '@/lib/drive';
import { listDriveMedia } from '@/lib/drive';
import type { LabPick } from '@/features/lab/api';

// A file to try in the Lab: chosen from this device, dropped here, or picked
// from the Drive. Only held on the page; nothing is uploaded until it is tried.
const pick = defineModel<LabPick | null>({ required: true });

const props = defineProps<{
    label: string;
    // The input's accept, and the Drive kinds that go with it
    accept: string;
    kinds: DriveFile['kind'][];
}>();

const kindOf = (file: File) =>
    file.type === 'application/pdf'
        ? 'pdf'
        : (file.type.split('/')[0] ?? 'other');

// An object URL is let go of when the file is changed or the page left
let objectUrl: string | null = null;
const letGo = () => {
    if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
        objectUrl = null;
    }
};
onBeforeUnmount(letGo);

const choose = (file: File | null | undefined) => {
    if (!file) {
        return;
    }

    letGo();
    objectUrl = URL.createObjectURL(file);
    pick.value = { name: file.name, kind: kindOf(file), url: objectUrl, file };
};

const device = useFileDialog({
    accept: props.accept,
    multiple: false,
    reset: true,
});
device.onChange((files) => choose(files?.[0]));

const over = ref(false);
const drop = (event: DragEvent) => {
    over.value = false;
    choose(event.dataTransfer?.files?.[0]);
};

// ------------------------------------------------------------- The Drive
const fromDrive = ref(false);
const query = ref('');
const loading = ref(false);
const files = ref<DriveFile[]>([]);

const load = async () => {
    loading.value = true;

    try {
        files.value = (await listDriveMedia('any', query.value.trim())).filter(
            (file) => props.kinds.includes(file.kind),
        );
    } finally {
        loading.value = false;
    }
};

watch(fromDrive, (isOpen) => isOpen && load());

let typing: ReturnType<typeof setTimeout> | undefined;
watch(query, () => {
    clearTimeout(typing);
    typing = setTimeout(load, 250);
});

const takeFromDrive = (file: DriveFile) => {
    letGo();
    pick.value = {
        name: file.name,
        kind: file.kind,
        url: file.url,
        drive: file.ref_id,
    };
    fromDrive.value = false;
};

const clear = () => {
    letGo();
    pick.value = null;
};

const picture = computed(() => pick.value?.kind === 'image');
</script>

<template>
    <div class="min-w-0">
        <p class="mb-1.5 text-sm font-medium">{{ label }}</p>

        <div
            v-if="pick"
            class="bg-card flex items-center gap-3 rounded-xl border p-2"
            data-test="lab-picked"
        >
            <img
                v-if="picture"
                :src="pick.url"
                :alt="pick.name"
                class="size-12 shrink-0 rounded-lg object-cover"
            />
            <div
                v-else
                class="bg-muted text-muted-foreground flex size-12 shrink-0 items-center justify-center rounded-lg"
            >
                <FileIcon class="size-5" />
            </div>
            <p class="min-w-0 flex-1 truncate text-sm">{{ pick.name }}</p>
            <Button
                variant="ghost"
                size="icon"
                :aria-label="`Take ${pick.name} away`"
                @click="clear"
            >
                <X />
            </Button>
        </div>

        <div
            v-else
            class="flex flex-col items-center gap-2 rounded-xl border border-dashed px-4 py-6 text-center transition-colors"
            :class="{ 'border-primary bg-primary/5': over }"
            @dragover.prevent="over = true"
            @dragleave="over = false"
            @drop.prevent="drop"
        >
            <p class="text-muted-foreground text-sm">Drop a file here, or</p>
            <div class="flex flex-wrap justify-center gap-2">
                <Button variant="outline" size="sm" @click="device.open()">
                    <Upload /> Choose a file
                </Button>
                <Button
                    variant="outline"
                    size="sm"
                    data-test="lab-from-drive"
                    @click="fromDrive = true"
                >
                    <HardDrive /> From the Drive
                </Button>
            </div>
        </div>

        <Dialog v-model:open="fromDrive">
            <DialogContent class="flex max-h-[85dvh] flex-col sm:max-w-lg">
                <DialogHeader>
                    <DialogTitle>From the Drive</DialogTitle>
                    <DialogDescription>
                        It is only looked at here; nothing is kept.
                    </DialogDescription>
                </DialogHeader>
                <Input v-model="query" placeholder="Search by name" />
                <div class="-mx-2 min-h-40 flex-1 overflow-y-auto px-2">
                    <div v-if="loading" class="flex justify-center py-8">
                        <Spinner />
                    </div>
                    <p
                        v-else-if="!files.length"
                        class="text-muted-foreground py-8 text-center text-sm"
                    >
                        Nothing here that this can try.
                    </p>
                    <button
                        v-for="file in files"
                        v-else
                        :key="file.ref_id"
                        type="button"
                        class="hover:bg-muted flex w-full items-center gap-3 rounded-lg p-2 text-left"
                        @click="takeFromDrive(file)"
                    >
                        <img
                            v-if="file.is_image"
                            :src="file.url"
                            alt=""
                            loading="lazy"
                            class="size-10 shrink-0 rounded-md object-cover"
                        />
                        <span
                            v-else
                            class="bg-muted text-muted-foreground flex size-10 shrink-0 items-center justify-center rounded-md"
                        >
                            <FileIcon class="size-4" />
                        </span>
                        <span class="min-w-0 flex-1 truncate text-sm">{{
                            file.name
                        }}</span>
                    </button>
                </div>
            </DialogContent>
        </Dialog>
    </div>
</template>
