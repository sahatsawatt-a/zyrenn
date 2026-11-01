<script setup lang="ts">
import { HardDrive, Paperclip } from '@lucide/vue';
import { listDriveMedia } from '@/lib/drive';
import type { DriveFile } from '@/lib/drive';
import { files as roomFiles } from '@/routes/chats';
import SearchPickDialog from './SearchPickDialog.vue';

// A file already in the Drive, chosen by name. For a chat, the Drive is the
// chat's own -- one's own for one's own chat, the project's for a project's
// -- so everyone in the chat can open what is chosen. Without a chat, it is
// the Drive of wherever the page is, and only its pictures or its videos.

const open = defineModel<boolean>('open', { required: true });

const props = withDefaults(
    defineProps<{
        room?: string;
        // Without a chat: which of the Drive's files to offer
        kind?: 'image' | 'video' | 'any';
        title?: string;
        description?: string;
    }>(),
    {
        room: undefined,
        kind: 'image',
        title: 'Send a file from the Drive',
        description:
            'The newest first. Everyone in this chat can open what you choose.',
    },
);

const emit = defineEmits<{ (e: 'pick', file: DriveFile): void }>();

async function find(query: string): Promise<DriveFile[]> {
    if (props.room === undefined) {
        return listDriveMedia(props.kind, query);
    }

    const response = await fetch(
        roomFiles(props.room, { query: query ? { q: query } : {} }).url,
        {
            headers: {
                Accept: 'application/json',
                'X-Requested-With': 'XMLHttpRequest',
            },
        },
    );

    if (!response.ok) {
        throw new Error('not loaded');
    }

    return (await response.json()).files;
}

function pick(file: DriveFile) {
    emit('pick', file);
    open.value = false;
}

const sizeOf = (bytes: number) =>
    bytes >= 1024 * 1024
        ? `${(bytes / 1024 / 1024).toFixed(1)} MB`
        : `${Math.max(1, Math.round(bytes / 1024))} KB`;
</script>

<template>
    <SearchPickDialog
        v-model:open="open"
        :title="title"
        :find="find"
        failed="Couldn’t load the Drive."
        :empty="{
            icon: HardDrive,
            noMatch: 'No file matches.',
            none: 'Nothing in the Drive yet.',
        }"
        height="h-80"
        data-chat-drive
    >
        <template #description>{{ description }}</template>
        <template #default="{ item: file }">
            <button
                type="button"
                class="hover:bg-muted flex w-full items-center gap-3 rounded-lg p-2 text-left"
                :data-drive-file="file.name"
                @click="pick(file)"
            >
                <img
                    v-if="file.is_image"
                    :src="file.url"
                    alt=""
                    loading="lazy"
                    class="bg-muted size-10 shrink-0 rounded-md object-cover"
                />
                <span
                    v-else
                    class="bg-muted text-muted-foreground flex size-10 shrink-0 items-center justify-center rounded-md"
                >
                    <Paperclip class="size-4" />
                </span>
                <span class="min-w-0 flex-1">
                    <span class="block truncate text-sm">{{ file.name }}</span>
                    <span class="text-muted-foreground text-xs">{{
                        sizeOf(file.size)
                    }}</span>
                </span>
            </button>
        </template>
    </SearchPickDialog>
</template>
