<script setup lang="ts">
import { ClipboardCheck } from '@lucide/vue';
import FolderListPage from '@/components/folders/FolderListPage.vue';
import type { ListItem } from '@/components/folders/FolderListPage.vue';
import type { FolderRef } from '@/composables/useFolderPage';
import * as folderRoutes from '@/routes/exercise-folders';
import * as routes from '@/routes/exercises';
import * as projectFolderRoutes from '@/routes/projects/exercise-folders';
import * as projectRoutes from '@/routes/projects/exercises';

type ExerciseSummary = ListItem & { questions: number };

defineProps<{
    folder: FolderRef | null;
    breadcrumbs: FolderRef[];
    folders: (FolderRef & { path?: string })[];
    exercises: ExerciseSummary[];
    filters: { q: string; sort: string; edited: string | null };
    allFolders: { ref_id: string; path: string }[];
}>();
</script>

<template>
    <FolderListPage
        kind="exercise"
        root-label="Exercises"
        :icon="ClipboardCheck"
        description="Questions to answer, checked as they are, with a score -- on their own page or in a note."
        search-placeholder="Search exercises and their intros"
        empty-hint="Make your first exercise."
        :routes="routes"
        :folder-routes="folderRoutes"
        :project-routes="projectRoutes"
        :project-folder-routes="projectFolderRoutes"
        :folder="folder"
        :breadcrumbs="breadcrumbs"
        :folders="folders"
        :items="exercises"
        :filters="filters"
        :all-folders="allFolders"
    >
        <template #meta="{ item }">
            {{ item.questions }}
            {{ item.questions === 1 ? 'question' : 'questions' }}
        </template>
    </FolderListPage>
</template>
