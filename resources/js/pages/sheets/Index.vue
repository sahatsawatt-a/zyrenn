<script setup lang="ts">
import { Head, Link, router } from '@inertiajs/vue3';
import { FilePlus2, Search, Sheet, Upload } from '@lucide/vue';
import { useDebounceFn, useFileDialog } from '@vueuse/core';
import { ref } from 'vue';
import { toast } from 'vue-sonner';
import EmptyState from '@/components/common/EmptyState.vue';
import NameDialog from '@/components/common/NameDialog.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { newSpreadsheet } from '@/features/sheets/lib/api';
import type { DriveFile } from '@/lib/drive';
import { uploadToDrive } from '@/lib/drive';
import { canChange, owned } from '@/lib/projects';
import { formatBytes, formatRelativeTime } from '@/lib/utils';
import { index as projectSheetsIndex } from '@/routes/projects/sheets';
import { index as sheetsIndex, show as sheetRoute } from '@/routes/sheets';

// The Spreadsheets app: the spreadsheets of wherever the page is -- Excel,
// OpenDocument, CSV, Numbers -- from every folder of its Drive, the latest
// changed first. Each opens on its own page to see and edit. A new one, or
// one brought from the device, goes into the Drive and opens.

type Listed = DriveFile & {
    path: string | null;
    updated_at: string;
    edited_by: string | null;
};

const props = defineProps<{
    files: Listed[];
    filters: { q: string };
    // What may be brought in: ".xlsx", ".ods", ...
    accept: string[];
}>();

const route = owned(sheetsIndex, projectSheetsIndex);
const editable = canChange();

const q = ref(props.filters.q);
const listSoon = useDebounceFn(
    () =>
        router.get(route.url(), q.value.trim() ? { q: q.value.trim() } : {}, {
            preserveState: true,
            replace: true,
            only: ['files', 'filters'],
        }),
    300,
);

// ------------------------------------------------------------ New ones

const naming = ref(false);
const making = ref(false);

async function make(name: string): Promise<void> {
    making.value = true;

    try {
        const file = await newSpreadsheet(name, null);
        naming.value = false;
        router.visit(sheetRoute.url(file.ref_id));
    } catch (error) {
        toast.error((error as Error).message);
    } finally {
        making.value = false;
    }
}

const picker = useFileDialog({
    accept: props.accept.join(','),
    multiple: false,
    reset: true,
});
const uploading = ref(false);

picker.onChange(async (files) => {
    const file = files?.[0];

    if (!file) return;

    uploading.value = true;

    try {
        const kept = await uploadToDrive(file);
        router.visit(sheetRoute.url(kept.ref_id));
    } catch (error) {
        toast.error((error as Error).message);
    } finally {
        uploading.value = false;
    }
});
</script>

<template>
    <Head title="Spreadsheets" />

    <div class="mx-auto w-full max-w-5xl space-y-4 p-4 md:p-6">
        <PageHeader
            :icon="Sheet"
            title="Spreadsheets"
            description="Excel, OpenDocument, CSV and Numbers files, seen and edited here. They are kept in the Drive."
        >
            <Button
                v-if="editable"
                variant="outline"
                :disabled="uploading"
                data-test="sheet-upload"
                @click="picker.open()"
            >
                <Upload />
                <span class="max-sm:sr-only">{{
                    uploading ? 'Uploading…' : 'Upload'
                }}</span>
            </Button>
            <Button
                v-if="editable"
                data-test="new-spreadsheet"
                @click="naming = true"
            >
                <FilePlus2 />
                New spreadsheet
            </Button>
        </PageHeader>

        <div class="relative w-full sm:w-72">
            <Search
                class="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2"
            />
            <Input
                v-model="q"
                placeholder="Find by name"
                class="h-9 pl-8"
                data-test="sheet-search"
                @update:model-value="listSoon"
            />
        </div>

        <ul
            v-if="files.length"
            class="divide-y rounded-lg border"
            data-test="sheet-list"
        >
            <li v-for="file in files" :key="file.ref_id">
                <Link
                    :href="sheetRoute.url(file.ref_id)"
                    class="hover:bg-muted/50 flex items-center gap-3 px-3 py-2.5"
                    :data-test="`sheet-${file.ref_id}`"
                >
                    <span
                        class="flex size-9 shrink-0 items-center justify-center rounded-md bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                    >
                        <Sheet class="size-4" />
                    </span>
                    <span class="min-w-0 flex-1">
                        <span class="block truncate text-sm font-medium">{{
                            file.name
                        }}</span>
                        <span
                            class="text-muted-foreground block truncate text-xs"
                        >
                            {{ file.path ? `Drive / ${file.path}` : 'Drive' }}
                            · {{ formatBytes(file.size) }}
                        </span>
                    </span>
                    <span
                        class="text-muted-foreground hidden shrink-0 text-right text-xs sm:block"
                    >
                        {{ formatRelativeTime(file.updated_at) }}
                        <template v-if="file.edited_by"
                            ><br />{{ file.edited_by }}</template
                        >
                    </span>
                </Link>
            </li>
        </ul>

        <EmptyState
            v-else
            :icon="Sheet"
            :title="
                filters.q
                    ? 'No spreadsheet by that name'
                    : 'No spreadsheets yet'
            "
        >
            <template v-if="!filters.q"
                >Make one, or bring one from your device. Spreadsheets already
                in the Drive show here too.</template
            >
        </EmptyState>
    </div>

    <NameDialog
        v-model:open="naming"
        title="New spreadsheet"
        submit-label="Create"
        initial="Spreadsheet"
        :busy="making"
        @submit="make"
    />
</template>
