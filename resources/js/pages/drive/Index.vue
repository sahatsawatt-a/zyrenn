<script setup lang="ts">
import { Head, router } from '@inertiajs/vue3';
import {
    CheckCheck,
    Download,
    FolderInput,
    FolderPlus,
    HardDrive,
    ScanSearch,
    SearchX,
    Trash2,
    Upload,
    X,
} from '@lucide/vue';
import { useDebounceFn, useFileDialog, useLocalStorage } from '@vueuse/core';
import { computed, onBeforeUnmount, ref } from 'vue';
import { toast } from 'vue-sonner';
import FileCard from '@/features/drive/components/FileCard.vue';
import DeleteDialog from '@/components/common/DeleteDialog.vue';
import DriveTrash from '@/features/drive/components/DriveTrash.vue';
import EmptyState from '@/components/common/EmptyState.vue';
import FolderCard from '@/components/folders/FolderCard.vue';
import ListToolbar from '@/components/folders/ListToolbar.vue';
import MoveDialog from '@/components/folders/MoveDialog.vue';
import MoveUpTarget from '@/components/folders/MoveUpTarget.vue';
import NameDialog from '@/components/common/NameDialog.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import Section from '@/components/common/Section.vue';
import MediaViewer from '@/components/media/MediaViewer.vue';
import SelectionBar from '@/components/common/SelectionBar.vue';
import SelectTick from '@/components/common/SelectTick.vue';
import { Button } from '@/components/ui/button';
import { useFileDrop } from '@/features/drive/composables/useFileDrop';
import {
    fileKey,
    folderKey,
    useDriveSelection,
} from '@/features/drive/composables/useDriveSelection';
import { onUploaded, queueUploads } from '@/features/drive/uploads';
import type { FolderItem } from '@/composables/useFolderDialogs';
import { useFolderPage } from '@/composables/useFolderPage';
import type { FolderRef } from '@/composables/useFolderPage';
import { useListFilters } from '@/composables/useListFilters';
import { useMediaViewer } from '@/composables/useMediaViewer';
import type { ViewerItem } from '@/composables/useMediaViewer';
import { useSpaceChanges } from '@/composables/useSpaceChanges';
import type { DriveFile } from '@/lib/drive';
import { canChange, currentProject, owned } from '@/lib/projects';
import { formatBytes } from '@/lib/utils';
import * as driveRoutes from '@/routes/drive';
import * as fileRoutes from '@/routes/drive/files';
import * as folderRoutes from '@/routes/drive/folders';
import * as projectDriveRoutes from '@/routes/projects/drive';
import * as projectFileRoutes from '@/routes/projects/drive/files';
import * as projectFolderRoutes from '@/routes/projects/drive/folders';
import Tip from '@/components/common/Tip.vue';

// `path` is only there in search results, which span every folder
type FolderRow = FolderRef & { path?: string };
type FileRow = DriveFile & { path?: string | null };

const props = defineProps<{
    folder: FolderRef | null;
    breadcrumbs: FolderRef[];
    folders: FolderRow[];
    files: FileRow[];
    filters: { q: string; sort: string; type: string | null };
    allFolders: { ref_id: string; path: string }[];
    // The picture whose look-alikes are listed, or why they couldn't be found
    similar: { file: DriveFile; problem: string | null } | null;
    // This machine has the picture model, so pictures offer "Find similar"
    findSimilar: boolean;
    // This machine has speech-to-text, so recordings offer "Transcribe"
    transcribe: boolean;
    // How much the whole Drive holds, and how much more waits in the trash
    usage?: { bytes: number; files: number; trash: number };
}>();

// Files a workflow saved, MCP uploaded or someone else added, renamed or
// took away show here as it happens
useSpaceChanges(
    ['drive'],
    [
        'folder',
        'breadcrumbs',
        'folders',
        'files',
        'allFolders',
        'similar',
        'usage',
    ],
);

const isEmpty = computed(() => !props.folders.length && !props.files.length);

// A project's viewers look and download, but add nothing
const editable = computed(canChange);

// Whose Drive it is, in what the page says
const inProject = computed(() => currentProject() !== null);
// How much it holds, said once at the top of the Drive, not in each folder
const used = computed(() => {
    const usage = props.usage;

    if (!usage || props.folder || (!usage.files && !usage.trash)) {
        return '';
    }

    const held = `Using ${formatBytes(usage.bytes)} in ${usage.files} file${usage.files === 1 ? '' : 's'}`;

    return usage.trash
        ? `${held}, and ${formatBytes(usage.trash)} in the trash.`
        : `${held}.`;
});
const description = computed(() =>
    [
        inProject.value
            ? 'Files shared with everyone in the project. Images added to its notes are saved here.'
            : 'Your private files. Images you add to notes are saved here.',
        used.value,
    ]
        .filter(Boolean)
        .join(' '),
);

// Listing, uploading and new folders go to the project the page is in, or the user's own
const index = owned(driveRoutes.index, projectDriveRoutes.index);
const storeFile = owned(fileRoutes.store, projectFileRoutes.store);
const zipped = owned(driveRoutes.zip, projectDriveRoutes.zip);

/**
 * A folder -- with the folders in it -- or the whole Drive, downloaded as one
 * zip. The browser saves it to disk as it comes, however big it is.
 */
function downloadZip(target: { ref_id: string; name: string } | null): void {
    toast.info(
        `Zipping “${target?.name ?? 'the Drive'}”: it downloads when it is ready.`,
    );
    window.location.assign(
        zipped.url({ query: target ? { folder: target.ref_id } : {} }),
    );
}

// ------------------------------------------------- Search, sort and filter
const {
    state: filters,
    isFiltered,
    isSearching,
    clear,
} = useListFilters({
    current: () => ({
        q: props.filters.q,
        sort: props.filters.sort,
        filter: props.filters.type,
    }),
    url: () => index.url(),
    filterParam: 'type',
    folder: () => props.folder?.ref_id ?? null,
});

const sortOptions = [
    { value: 'newest', label: 'Newest first' },
    { value: 'oldest', label: 'Oldest first' },
    { value: 'name', label: 'Name A–Z' },
    { value: 'name_desc', label: 'Name Z–A' },
    { value: 'size', label: 'Largest first' },
    { value: 'smallest', label: 'Smallest first' },
];

const typeOptions = [
    { value: 'image', label: 'Images' },
    { value: 'pdf', label: 'PDFs' },
    { value: 'doc', label: 'Documents' },
    { value: 'audio', label: 'Audio' },
    { value: 'video', label: 'Video' },
    { value: 'model', label: '3D models' },
    { value: 'archive', label: 'Archives' },
    { value: 'other', label: 'Other' },
];

// ------------------------------------------------ Folders, dialogs and drag
const {
    target,
    busy,
    nameOpen,
    moveOpen,
    deleteOpen,
    newFolder,
    rename,
    move,
    remove,
    folderHref,
    folderItem,
    parent,
    submitName,
    submitMove,
    submitDelete,
    dragging,
    dragProps,
    dropProps,
    isOver,
    isDragging,
} = useFolderPage({
    rootLabel: 'Drive',
    index,
    state: () => props,
    item: { kind: 'file', routes: fileRoutes, nameField: 'name' },
    folderRoutes: {
        ...folderRoutes,
        store: owned(folderRoutes.store, projectFolderRoutes.store),
    },
});

const fileItem = (file: DriveFile): FolderItem<'file' | 'folder'> => ({
    kind: 'file',
    ref_id: file.ref_id,
    name: file.name,
});

// ------------------------------------------------- Several chosen at once
// Cards or rows, as this person last chose
const view = useLocalStorage<'grid' | 'list'>('zyrenn:view:drive', 'grid');

const {
    keys: chosenKeys,
    count: chosenCount,
    choosing,
    all: allChosen,
    busy: chosenBusy,
    isChosen,
    pick,
    cardClick,
    clear: clearChosen,
    chooseAll,
    moveTo: moveChosen,
    trash: trashChosen,
    download: downloadChosen,
} = useDriveSelection({
    // As the page shows them: folders, then files
    order: () => [
        ...props.folders.map((item) => folderKey(item.ref_id)),
        ...props.files.map((file) => fileKey(file.ref_id)),
    ],
    // Another folder, search, filter or look-alikes lets go of them
    place: () =>
        JSON.stringify([
            props.folder?.ref_id ?? null,
            props.filters,
            props.similar?.file.ref_id ?? null,
        ]),
});

const movingChosen = ref(false);
const chosenFolders = computed(() =>
    chosenKeys.value
        .filter((key) => key.startsWith('folder:'))
        .map((key) => key.slice(7)),
);
const submitMoveChosen = (to: string | null) => {
    movingChosen.value = false;
    void moveChosen(to);
};

// ------------------------------------------------------------------ Upload
// Each file in turn, through the queue in the page's corner, into the folder
// open now -- more can be added while they go
const upload = (list: File[]) => {
    if (!list.length) {
        return;
    }

    queueUploads(list, {
        url: storeFile.url(),
        folder: props.folder?.ref_id ?? null,
        where: props.folder?.name ?? 'Drive',
    });
};

// The list again as they land, a run of them asked for once
const showLanded = useDebounceFn(
    () =>
        router.reload({
            only: ['folder', 'breadcrumbs', 'folders', 'files', 'allFolders'],
        }),
    400,
    { maxWait: 2000 },
);
onBeforeUnmount(onUploaded(() => void showLanded()));

const fileDialog = useFileDialog({ multiple: true, reset: true });
fileDialog.onChange((list) => upload(Array.from(list ?? [])));

const { droppingFiles, dropZoneProps } = useFileDrop(upload);

// -------------------------------------------------------------- Look-alikes
// The pictures in this Drive that look like one, from every folder, most
// alike first; typing a search or opening a folder leaves them
const showLookAlikes = (file: DriveFile) =>
    router.get(index.url({ query: { similar: file.ref_id } }));

const leaveSimilar = () =>
    router.get(
        index.url({
            query: props.folder ? { folder: props.folder.ref_id } : {},
        }),
    );

// ----------------------------------------------------------------- Opening
const viewer = useMediaViewer();

// What the viewer can show, in the order the folder lists them: a swipe goes
// from a picture to the next video, or 3D model, and on
const media = computed(() =>
    props.files.filter(
        (file) => file.is_image || file.is_video || file.kind === 'model',
    ),
);

const viewed = (item: DriveFile): ViewerItem =>
    item.is_video
        ? {
              type: 'video',
              src: item.url,
              title: item.name,
              making: item.play === 'making',
          }
        : item.kind === 'model'
          ? { type: 'model', src: item.url, title: item.name }
          : {
                type: 'image',
                src: item.url,
                alt: item.name,
                // Edited, the folder is listed again: a new copy, or this one changed
                ...(editable.value && item.is_image
                    ? {
                          edit: () => router.reload({ only: ['files'] }),
                      }
                    : {}),
            };

const openFile = (file: DriveFile) => {
    if (media.value.includes(file)) {
        viewer.open(media.value.map(viewed), media.value.indexOf(file));

        return;
    }

    window.open(
        file.kind === 'pdf' || file.mime === 'text/plain'
            ? file.url
            : fileRoutes.show.url(file.ref_id, { query: { download: 1 } }),
        '_blank',
        'noopener',
    );
};
</script>

<template>
    <Head :title="folder ? `${folder.name} · Drive` : 'Drive'" />

    <div
        class="relative mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 p-4 md:p-6"
        v-bind="editable ? dropZoneProps : {}"
    >
        <PageHeader
            :icon="HardDrive"
            :title="folder?.name ?? 'Drive'"
            :description="description"
        >
            <Tip
                v-if="!isEmpty && !isSearching"
                :text="`Download ${folder ? `“${folder.name}”` : 'the whole Drive'} as a zip`"
            >
                <Button
                    variant="outline"
                    data-test="drive-zip"
                    @click="downloadZip(folder)"
                >
                    <Download />
                    <span class="max-sm:sr-only">Download</span>
                </Button>
            </Tip>
            <DriveTrash :editable="editable" />
            <Button v-if="editable" variant="outline" @click="newFolder">
                <FolderPlus />
                New folder
            </Button>
            <Button v-if="editable" @click="fileDialog.open()">
                <Upload />
                Upload
            </Button>
        </PageHeader>

        <ListToolbar
            v-model:q="filters.q"
            v-model:sort="filters.sort"
            v-model:filter="filters.filter"
            :placeholder="`Search file and folder names in ${inProject ? 'this' : 'your'} Drive`"
            v-model:view="view"
            :sort-options="sortOptions"
            :filter-options="typeOptions"
            filter-all="All types"
        />

        <p
            v-if="isSearching && !isEmpty"
            class="text-muted-foreground -mt-2 text-sm"
        >
            {{ files.length + folders.length }}
            {{ files.length + folders.length === 1 ? 'result' : 'results' }} for
            “{{ props.filters.q }}” across all folders
        </p>

        <MoveUpTarget
            v-if="folder && dragging && !isSearching"
            v-bind="dropProps(parent?.ref_id ?? null)"
            :label="parent?.name ?? 'Drive'"
            :active="isOver(parent?.ref_id ?? null)"
        />

        <!-- Whose look-alikes these are -->
        <div
            v-if="similar"
            class="bg-muted/50 flex items-center gap-3 rounded-xl border p-2"
            data-test="similar-banner"
        >
            <img
                :src="similar.file.url"
                :alt="similar.file.name"
                class="size-12 shrink-0 rounded-lg object-cover"
            />
            <div class="min-w-0 flex-1">
                <p class="truncate text-sm font-medium">
                    Pictures like “{{ similar.file.name }}”
                </p>
                <p class="text-muted-foreground text-xs">
                    {{
                        similar.problem ??
                        (files.length
                            ? `${files.length} in this Drive, most alike first`
                            : 'Nothing else in this Drive looks like it')
                    }}
                </p>
            </div>
            <Tip text="Back to the Drive">
                <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Back to the Drive"
                    data-test="leave-similar"
                    @click="leaveSimilar"
                >
                    <X />
                </Button>
            </Tip>
        </div>

        <!-- Folders -->
        <Section v-if="folders.length" title="Folders" :count="folders.length">
            <div
                :class="
                    view === 'list'
                        ? 'flex flex-col gap-2'
                        : 'grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5'
                "
            >
                <!-- With Ctrl, Cmd or Shift, or while any are chosen, a
                     click chooses rather than opens -->
                <div
                    v-for="item in folders"
                    :key="item.ref_id"
                    class="group relative"
                    data-test="drive-folder"
                    @click.capture="cardClick(folderKey(item.ref_id), $event)"
                >
                    <FolderCard
                        v-bind="{
                            ...dragProps(folderItem(item)),
                            ...dropProps(item.ref_id),
                        }"
                        :class="{
                            'border-primary! ring-primary/40 ring-2': isChosen(
                                folderKey(item.ref_id),
                            ),
                        }"
                        :folder="item"
                        :href="folderHref(item.ref_id)"
                        :query="props.filters.q"
                        :over="isOver(item.ref_id)"
                        :dragging="isDragging(item)"
                        export-label="Download as zip"
                        @export="downloadZip(item)"
                        @rename="rename(folderItem(item))"
                        @move="move(folderItem(item))"
                        @remove="remove(folderItem(item))"
                    />
                    <SelectTick
                        class="absolute top-1/2 left-[18px] -translate-y-1/2"
                        :chosen="isChosen(folderKey(item.ref_id))"
                        :choosing="choosing"
                        :label="`Select “${item.name}”`"
                        @pick="pick(folderKey(item.ref_id), $event)"
                    />
                </div>
            </div>
        </Section>

        <Section v-if="files.length" title="Files" :count="files.length">
            <div
                :class="
                    view === 'list'
                        ? 'flex flex-col gap-2'
                        : 'grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5'
                "
            >
                <FileCard
                    v-for="file in files"
                    :key="file.ref_id"
                    v-bind="dragProps(fileItem(file))"
                    :file="file"
                    :query="props.filters.q"
                    :searching="isSearching || similar !== null"
                    :dragging="isDragging(file)"
                    :find-similar="findSimilar"
                    :transcribe="transcribe"
                    :layout="view"
                    :chosen="isChosen(fileKey(file.ref_id))"
                    data-test="drive-file"
                    @click.capture="cardClick(fileKey(file.ref_id), $event)"
                    @open="openFile(file)"
                    @similar="showLookAlikes(file)"
                    @rename="rename(fileItem(file))"
                    @move="move(fileItem(file))"
                    @remove="remove(fileItem(file))"
                >
                    <template #tick>
                        <SelectTick
                            :chosen="isChosen(fileKey(file.ref_id))"
                            :choosing="choosing"
                            :label="`Select “${file.name}”`"
                            @pick="pick(fileKey(file.ref_id), $event)"
                        />
                    </template>
                </FileCard>
            </div>
        </Section>

        <EmptyState
            v-if="isEmpty && similar"
            :icon="ScanSearch"
            :title="
                similar.problem ? 'Couldn’t compare pictures' : 'No look-alikes'
            "
        />

        <EmptyState
            v-else-if="isEmpty && isFiltered"
            :icon="SearchX"
            title="Nothing matches"
        >
            <Button variant="outline" size="sm" class="mt-2" @click="clear">
                Clear search and filter
            </Button>
        </EmptyState>

        <EmptyState
            v-else-if="isEmpty"
            :icon="HardDrive"
            :title="
                folder
                    ? 'This folder is empty'
                    : inProject
                      ? 'Nothing in this Drive yet'
                      : 'Your Drive is empty'
            "
        >
            <p v-if="editable" class="text-muted-foreground text-sm">
                Drop files here, or use Upload.
            </p>
        </EmptyState>

        <!-- What can be done to all those chosen at once -->
        <SelectionBar :count="chosenCount" @clear="clearChosen">
            <Button
                v-if="!allChosen"
                variant="ghost"
                size="sm"
                class="rounded-full"
                aria-label="Select all shown"
                data-test="selection-all"
                @click="chooseAll"
            >
                <CheckCheck />
                <span class="max-sm:sr-only">All</span>
            </Button>
            <Button
                v-if="editable"
                variant="ghost"
                size="sm"
                class="rounded-full"
                aria-label="Move to folder"
                data-test="selection-move"
                :disabled="chosenBusy"
                @click="movingChosen = true"
            >
                <FolderInput />
                <span class="max-sm:sr-only">Move</span>
            </Button>
            <Button
                variant="ghost"
                size="sm"
                class="rounded-full"
                aria-label="Download as zip"
                data-test="selection-download"
                :disabled="chosenBusy"
                @click="downloadChosen"
            >
                <Download />
                <span class="max-sm:sr-only">Download</span>
            </Button>
            <Button
                v-if="editable"
                variant="ghost"
                size="sm"
                class="text-destructive hover:bg-destructive/10 hover:text-destructive rounded-full"
                aria-label="Move to Trash"
                data-test="selection-trash"
                :disabled="chosenBusy"
                @click="trashChosen"
            >
                <Trash2 />
                <span class="max-sm:sr-only">Move to Trash</span>
            </Button>
        </SelectionBar>

        <!-- Drop overlay -->
        <div
            v-if="droppingFiles"
            class="border-primary bg-primary/5 pointer-events-none absolute inset-2 z-10 flex items-center justify-center rounded-xl border-2 border-dashed"
        >
            <p
                class="bg-background rounded-md px-4 py-2 text-sm font-medium shadow"
            >
                Drop to upload to {{ folder?.name ?? 'Drive' }}
            </p>
        </div>
    </div>

    <NameDialog
        v-model:open="nameOpen"
        :title="target ? `Rename ${target.kind}` : 'New folder'"
        :submit-label="target ? 'Rename' : 'Create'"
        :initial="target?.name"
        :busy="busy"
        @submit="submitName"
    />
    <MoveDialog
        v-model:open="moveOpen"
        :name="target?.name ?? ''"
        :folders="allFolders"
        :current="folder?.ref_id ?? null"
        root-label="Drive"
        :moving-folder="target?.kind === 'folder' ? target.ref_id : undefined"
        :busy="busy"
        @submit="submitMove"
    />
    <MoveDialog
        v-model:open="movingChosen"
        name=""
        :title="`Move ${chosenCount === 1 ? '1 item' : `${chosenCount} items`}`"
        :folders="allFolders"
        :current="folder?.ref_id ?? null"
        root-label="Drive"
        :moving-folders="chosenFolders"
        :busy="chosenBusy"
        @submit="submitMoveChosen"
    />
    <DeleteDialog
        v-model:open="deleteOpen"
        :name="target?.name ?? ''"
        :description="
            (target?.kind === 'folder'
                ? 'The folder goes for good. What is in it waits in the trash for 30 days.'
                : 'It waits in the trash for 30 days, and can be put back until then.') +
            ' Notes that show it will display a broken image.'
        "
        :busy="busy"
        @confirm="submitDelete"
    />

    <MediaViewer />
</template>
