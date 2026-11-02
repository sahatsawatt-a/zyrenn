<script setup lang="ts">
import { Music } from '@lucide/vue';
import FolderListPage from '@/components/folders/FolderListPage.vue';
import type { ListItem } from '@/components/folders/FolderListPage.vue';
import type { FolderRef } from '@/composables/useFolderPage';
import * as projectFolderRoutes from '@/routes/projects/song-folders';
import * as projectRoutes from '@/routes/projects/songs';
import * as folderRoutes from '@/routes/song-folders';
import * as routes from '@/routes/songs';

type SongSummary = ListItem & { summary: string };

defineProps<{
    folder: FolderRef | null;
    breadcrumbs: FolderRef[];
    folders: (FolderRef & { path?: string })[];
    songs: SongSummary[];
    filters: { q: string; sort: string; edited: string | null };
    allFolders: { ref_id: string; path: string }[];
}>();
</script>

<template>
    <FolderListPage
        kind="song"
        root-label="Music"
        :icon="Music"
        description="Songs made and recorded here: drums, instruments, takes."
        search-placeholder="Search songs"
        empty-hint="Make your first song."
        :routes="routes"
        :folder-routes="folderRoutes"
        :project-routes="projectRoutes"
        :project-folder-routes="projectFolderRoutes"
        :folder="folder"
        :breadcrumbs="breadcrumbs"
        :folders="folders"
        :items="songs"
        :filters="filters"
        :all-folders="allFolders"
    >
        <template #meta="{ item }">{{ item.summary }}</template>
    </FolderListPage>
</template>
