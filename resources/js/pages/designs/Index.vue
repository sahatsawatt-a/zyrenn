<script setup lang="ts">
import { Box, Cpu, FileCode } from '@lucide/vue';
import { defineAsyncComponent, ref, watch } from 'vue';
import { Button } from '@/components/ui/button';
import EnclosureDialog from '@/features/designs/components/EnclosureDialog.vue';
import FolderListPage from '@/components/folders/FolderListPage.vue';
import type { ListItem } from '@/components/folders/FolderListPage.vue';
import type { FolderRef } from '@/composables/useFolderPage';
import * as folderRoutes from '@/routes/design-folders';
import * as routes from '@/routes/designs';
import * as projectFolderRoutes from '@/routes/projects/design-folders';
import * as projectRoutes from '@/routes/projects/designs';

type DesignSummary = ListItem & { parts: number };

const props = defineProps<{
    folder: FolderRef | null;
    breadcrumbs: FolderRef[];
    folders: (FolderRef & { path?: string })[];
    designs: DesignSummary[];
    filters: { q: string; sort: string; edited: string | null };
    allFolders: { ref_id: string; path: string }[];
}>();

// A case for a board, made by the enclosure maker
const casing = ref(false);
// OpenSCAD pasted in, read into a design
const pasting = ref(false);
// It builds the design it is given, so it brings the whole 3D engine: fetched
// the first time it is opened, then kept, for its closing to show
const OpenScadDialog = defineAsyncComponent(
    () => import('@/features/designs/components/OpenScadDialog.vue'),
);
const pastingAsked = ref(false);
watch(pasting, (open) => open && (pastingAsked.value = true));
</script>

<template>
    <FolderListPage
        kind="design"
        root-label="Designs"
        :icon="Box"
        description="3D parts made from sizes -- cases, mounts, brackets -- to print."
        search-placeholder="Search designs and their parts"
        empty-hint="Make your first design."
        :routes="routes"
        :folder-routes="folderRoutes"
        :project-routes="projectRoutes"
        :project-folder-routes="projectFolderRoutes"
        :folder="folder"
        :breadcrumbs="breadcrumbs"
        :folders="folders"
        :items="designs"
        :filters="filters"
        :all-folders="allFolders"
    >
        <template #actions="{ editable }">
            <Button
                v-if="editable"
                variant="outline"
                data-test="enclosure-open"
                @click="casing = true"
            >
                <Cpu />
                <span class="max-sm:sr-only">A case for a board</span>
            </Button>
            <Button
                v-if="editable"
                variant="outline"
                data-test="openscad-open"
                @click="pasting = true"
            >
                <FileCode />
                <span class="max-sm:sr-only">From OpenSCAD</span>
            </Button>
        </template>
        <template #meta="{ item }">
            {{ item.parts }} {{ item.parts === 1 ? 'part' : 'parts' }}
        </template>
    </FolderListPage>

    <EnclosureDialog
        v-model:open="casing"
        :folder="props.folder?.ref_id ?? null"
    />
    <OpenScadDialog
        v-if="pastingAsked"
        v-model:open="pasting"
        :folder="props.folder?.ref_id ?? null"
    />
</template>
