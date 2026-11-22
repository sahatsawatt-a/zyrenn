<script setup lang="ts">
import { Head, Link, router } from '@inertiajs/vue3';
import { ChevronLeft, Download, FolderOpen, Share2 } from '@lucide/vue';
import { computed, ref } from 'vue';
import Tip from '@/components/common/Tip.vue';
import { Button } from '@/components/ui/button';
import FileShareDialog from '@/features/drive/components/FileShareDialog.vue';
import SheetEditor from '@/features/sheets/components/SheetEditor.vue';
import type { DriveFile } from '@/lib/drive';
import { owned } from '@/lib/projects';
import { index as driveIndex } from '@/routes/drive';
import { show as fileRoute } from '@/routes/drive/files';
import { index as projectDriveIndex } from '@/routes/projects/drive';
import { index as projectSheetsIndex } from '@/routes/projects/sheets';
import { index as sheetsIndex, show as sheetRoute } from '@/routes/sheets';

// One spreadsheet on its own page, in the Spreadsheets app: seen and edited
// (SheetEditor), saved as each change is made into its file in the Drive.
const props = defineProps<{
    file: DriveFile & { path: string | null; folder: string | null };
    // Whether they may share it: by link, or by email (FileShareDialog)
    canShare?: boolean;
}>();

const sharing = ref(false);
const shared = ref(props.file.shared ?? null);

const back = owned(sheetsIndex, projectSheetsIndex);
const drive = owned(driveIndex, projectDriveIndex);

const downloadUrl = computed(() =>
    fileRoute.url(props.file.ref_id, { query: { download: 1 } }),
);
const folderUrl = computed(() =>
    drive.url(
        props.file.folder ? { query: { folder: props.file.folder } } : {},
    ),
);

// A Numbers file edited is saved as an xlsx beside it: its page is that one's now
const moved = (file: DriveFile) =>
    router.visit(sheetRoute.url(file.ref_id), { replace: true });
</script>

<template>
    <Head :title="file.name" />

    <div class="flex h-[calc(100dvh-4rem)] min-h-0 flex-col">
        <div
            class="flex shrink-0 items-center gap-1 border-b px-2 py-2 sm:px-4"
        >
            <Tip text="All spreadsheets">
                <Button variant="ghost" size="icon" as-child>
                    <Link :href="back.url()" aria-label="All spreadsheets"
                        ><ChevronLeft
                    /></Link>
                </Button>
            </Tip>
            <div class="min-w-0 flex-1">
                <h1
                    class="truncate text-base font-semibold"
                    data-test="sheet-title"
                >
                    {{ file.name }}
                </h1>
                <p
                    v-if="file.path"
                    class="text-muted-foreground truncate text-xs"
                >
                    Drive / {{ file.path }}
                </p>
            </div>
            <Tip text="Its folder in the Drive">
                <Button variant="ghost" size="icon" as-child>
                    <Link :href="folderUrl" aria-label="Its folder in the Drive"
                        ><FolderOpen
                    /></Link>
                </Button>
            </Tip>
            <Button
                v-if="canShare"
                variant="ghost"
                size="sm"
                data-test="sheet-share"
                @click="sharing = true"
                ><Share2 /><span class="max-sm:sr-only">Share</span></Button
            >
            <Button variant="ghost" size="sm" as-child>
                <a :href="downloadUrl"
                    ><Download /><span class="max-sm:sr-only">Download</span></a
                >
            </Button>
        </div>

        <SheetEditor :key="file.ref_id" :file="file" @moved="moved" />

        <FileShareDialog
            v-if="sharing"
            v-model:open="sharing"
            :file="{ ...file, shared }"
            @changed="shared = $event ?? null"
        />
    </div>
</template>
