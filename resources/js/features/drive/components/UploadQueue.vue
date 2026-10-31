<script setup lang="ts">
import {
    CircleAlert,
    CircleCheck,
    ChevronDown,
    ChevronUp,
    Clock,
    LoaderCircle,
    RotateCw,
    X,
} from '@lucide/vue';
import { computed, ref } from 'vue';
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
    cancelUpload,
    cancelUploads,
    clearUploads,
    retryUpload,
    sameAsk,
    uploads,
    uploadsLeft,
    uploadsSent,
} from '@/features/drive/uploads';
import type { Upload } from '@/features/drive/uploads';
import { formatBytes } from '@/lib/utils';

// The Drive's uploads in the corner of every page, each with how far it has
// got: stopped while on its way, tried again when it failed, the whole list
// folded away or, once it is all in, put away
const folded = ref(false);

const failed = computed(
    () => uploads.value.filter((upload) => upload.state === 'failed').length,
);
const done = computed(
    () => uploads.value.filter((upload) => upload.state === 'done').length,
);

const heading = computed(() => {
    const all = uploads.value.length;

    if (uploadsLeft.value) {
        return `Uploading ${all - uploadsLeft.value + 1} of ${all}`;
    }

    if (failed.value) {
        return `${failed.value} of ${all} couldn’t upload`;
    }

    return `${done.value} ${done.value === 1 ? 'file' : 'files'} uploaded`;
});

// Files already in the folder: named, a few of them
const sameShown = computed(() => {
    const names = sameAsk.value?.names ?? [];

    return names.length > 4
        ? [...names.slice(0, 3), `and ${names.length - 3} more`]
        : names;
});

const status = (upload: Upload) => {
    switch (upload.state) {
        case 'waiting':
            return `Waiting · ${formatBytes(upload.file.size)}`;
        case 'sending':
            return `${Math.round(upload.sent * 100)}% of ${formatBytes(upload.file.size)}`;
        case 'done':
            return upload.stored?.same_as
                ? `In ${upload.where} · the same as ${upload.stored.same_as.name}${upload.stored.same_as.folder ? ` in ${upload.stored.same_as.folder}` : ''}`
                : `In ${upload.where}`;
        default:
            return upload.error ?? 'Couldn’t upload it.';
    }
};
</script>

<template>
    <Dialog
        :open="sameAsk !== null"
        @update:open="(open) => !open && sameAsk?.answer('cancel')"
    >
        <DialogContent class="sm:max-w-md" data-test="upload-same">
            <DialogHeader>
                <DialogTitle>
                    {{
                        sameAsk?.names.length === 1
                            ? 'This file is already in'
                            : `${sameAsk?.names.length} files are already in`
                    }}
                    {{ sameAsk?.where }}
                </DialogTitle>
                <DialogDescription>
                    The same name and size. Replacing keeps where they are
                    shown: notes and boards show the new one.
                </DialogDescription>
            </DialogHeader>
            <ul class="text-muted-foreground space-y-0.5 text-sm">
                <li v-for="name in sameShown" :key="name" class="truncate">
                    {{ name }}
                </li>
            </ul>
            <DialogFooter class="gap-2">
                <Button
                    variant="secondary"
                    data-test="upload-same-skip"
                    @click="sameAsk?.answer('skip')"
                    >Skip</Button
                >
                <Button
                    variant="secondary"
                    data-test="upload-same-keep"
                    @click="sameAsk?.answer('keep')"
                    >Keep both</Button
                >
                <Button
                    data-test="upload-same-replace"
                    @click="sameAsk?.answer('replace')"
                    >Replace</Button
                >
            </DialogFooter>
        </DialogContent>
    </Dialog>

    <section
        v-if="uploads.length"
        class="bg-background fixed right-4 bottom-4 z-50 w-80 overflow-hidden rounded-lg border shadow-lg max-sm:inset-x-2 max-sm:bottom-2 max-sm:w-auto print:hidden"
        aria-label="Uploads"
        data-test="upload-queue"
    >
        <header class="flex items-center gap-1 py-1.5 pr-1.5 pl-3">
            <p
                class="min-w-0 flex-1 truncate text-sm font-medium"
                aria-live="polite"
                data-test="upload-queue-heading"
            >
                {{ heading }}
            </p>
            <Tip :text="folded ? 'Show the list' : 'Fold the list'">
                <Button
                    variant="ghost"
                    size="icon"
                    class="size-7"
                    :aria-label="folded ? 'Show the list' : 'Fold the list'"
                    data-test="upload-queue-fold"
                    @click="folded = !folded"
                >
                    <ChevronUp v-if="folded" />
                    <ChevronDown v-else />
                </Button>
            </Tip>
            <Tip v-if="!uploadsLeft" text="Close">
                <Button
                    variant="ghost"
                    size="icon"
                    class="size-7"
                    aria-label="Close"
                    data-test="upload-queue-close"
                    @click="clearUploads"
                >
                    <X />
                </Button>
            </Tip>
        </header>

        <div v-if="uploadsLeft" class="bg-muted h-1">
            <div
                class="bg-primary h-full transition-[width]"
                :style="{ width: `${uploadsSent * 100}%` }"
            ></div>
        </div>

        <template v-if="!folded">
            <ul class="max-h-64 divide-y overflow-y-auto border-t">
                <li
                    v-for="upload in uploads"
                    :key="upload.id"
                    class="flex items-center gap-2 px-3 py-2"
                    :data-state="upload.state"
                    data-test="upload-row"
                >
                    <LoaderCircle
                        v-if="upload.state === 'sending'"
                        class="text-primary size-4 shrink-0 animate-spin"
                    />
                    <Clock
                        v-else-if="upload.state === 'waiting'"
                        class="text-muted-foreground size-4 shrink-0"
                    />
                    <CircleCheck
                        v-else-if="upload.state === 'done'"
                        class="size-4 shrink-0 text-emerald-600"
                    />
                    <CircleAlert
                        v-else
                        class="text-destructive size-4 shrink-0"
                    />
                    <div class="min-w-0 flex-1">
                        <p
                            class="truncate text-sm"
                            :title="upload.file.name"
                            data-test="upload-name"
                        >
                            {{ upload.file.name }}
                        </p>
                        <p
                            class="truncate text-xs"
                            :class="
                                upload.state === 'failed'
                                    ? 'text-destructive'
                                    : 'text-muted-foreground'
                            "
                            :title="status(upload)"
                            data-test="upload-status"
                        >
                            {{ status(upload) }}
                        </p>
                    </div>
                    <Tip v-if="upload.state === 'failed'" text="Try again">
                        <Button
                            variant="ghost"
                            size="icon"
                            class="size-7"
                            aria-label="Try again"
                            data-test="upload-retry"
                            @click="retryUpload(upload.id)"
                        >
                            <RotateCw />
                        </Button>
                    </Tip>
                    <Tip
                        v-if="
                            upload.state === 'waiting' ||
                            upload.state === 'sending'
                        "
                        text="Stop"
                    >
                        <Button
                            variant="ghost"
                            size="icon"
                            class="size-7"
                            aria-label="Stop"
                            data-test="upload-cancel"
                            @click="cancelUpload(upload.id)"
                        >
                            <X />
                        </Button>
                    </Tip>
                </li>
            </ul>
            <footer
                v-if="uploadsLeft > 1"
                class="flex justify-end border-t px-1.5 py-1"
            >
                <Button
                    variant="ghost"
                    size="sm"
                    data-test="upload-cancel-all"
                    @click="cancelUploads"
                >
                    Stop all
                </Button>
            </footer>
        </template>
    </section>
</template>
