<script setup lang="ts">
import { Link } from '@inertiajs/vue3';
import { Download, Sheet } from '@lucide/vue';
import { computed, useTemplateRef } from 'vue';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import SheetEditor from '@/features/sheets/components/SheetEditor.vue';
import type { DriveFile } from '@/lib/drive';
import { show as fileRoute } from '@/routes/drive/files';
import { show as sheetRoute } from '@/routes/sheets';

// A spreadsheet previewed in the Drive: its sheets and cells as Excel shows
// them, to look through but not change. It is edited in the Spreadsheets
// app, one press away.
const open = defineModel<boolean>('open', { required: true });
const props = defineProps<{ file: DriveFile }>();
const editor = useTemplateRef<InstanceType<typeof SheetEditor>>('editor');

const downloadUrl = computed(() =>
    fileRoute.url(props.file.ref_id, { query: { download: 1 } }),
);
</script>

<template>
    <Dialog v-model:open="open">
        <DialogContent
            class="flex h-dvh max-h-dvh w-screen max-w-none flex-col gap-0 overflow-hidden rounded-none p-0 sm:h-[92dvh] sm:max-w-[min(96vw,1400px)] sm:rounded-lg"
            data-test="sheet-preview"
            @open-auto-focus.prevent="editor?.focus()"
        >
            <DialogHeader
                class="flex shrink-0 flex-row flex-wrap items-center gap-2 space-y-0 border-b px-4 py-3 pr-12 text-left"
            >
                <div class="min-w-0 flex-1">
                    <DialogTitle class="truncate text-base">{{
                        file.name
                    }}</DialogTitle>
                    <DialogDescription class="sr-only"
                        >A preview of the spreadsheet</DialogDescription
                    >
                </div>
                <Button variant="ghost" size="sm" as-child>
                    <a :href="downloadUrl"><Download /> Download</a>
                </Button>
                <Button size="sm" as-child>
                    <Link
                        :href="sheetRoute.url(file.ref_id)"
                        data-test="sheet-open-in-app"
                        ><Sheet /> Open in Spreadsheets</Link
                    >
                </Button>
            </DialogHeader>

            <SheetEditor ref="editor" :file="file" readonly />
        </DialogContent>
    </Dialog>
</template>
