<script setup lang="ts">
import { ClipboardCheck, Share2 } from '@lucide/vue';
import { ref, watch } from 'vue';
import { toast } from 'vue-sonner';
import ShareLinkDialog from '@/components/common/ShareLinkDialog.vue';
import FolderListPage from '@/components/folders/FolderListPage.vue';
import type { ListItem } from '@/components/folders/FolderListPage.vue';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import type { FolderRef } from '@/composables/useFolderPage';
import { xsrfToken } from '@/lib/utils';
import * as folderRoutes from '@/routes/exercise-folders';
import * as share from '@/routes/exercise-folders/share';
import * as folderEmail from '@/routes/exercise-folders/share/email';
import * as routes from '@/routes/exercises';
import * as projectFolderRoutes from '@/routes/projects/exercise-folders';
import * as projectRoutes from '@/routes/projects/exercises';

type ExerciseSummary = ListItem & { questions: number };

const props = defineProps<{
    folder: FolderRef | null;
    breadcrumbs: FolderRef[];
    folders: (FolderRef & { path?: string })[];
    exercises: ExerciseSummary[];
    filters: { q: string; sort: string; edited: string | null };
    allFolders: { ref_id: string; path: string }[];
    // The open folder's public link, for those who may change it
    folderShare: { ref_id: string; url: string | null; later: boolean } | null;
}>();

const sharing = ref(false);
const shareUrl = ref<string | null>(props.folderShare?.url ?? null);
const later = ref(props.folderShare?.later ?? false);

watch(
    () => props.folderShare,
    (now) => {
        shareUrl.value = now?.url ?? null;
        later.value = now?.later ?? false;
    },
);

// Switched on anew, a link follows the folder
watch(shareUrl, (url, was) => {
    if (url && !was) later.value = true;
});

const turnLater = async (on: boolean) => {
    if (!props.folderShare) return;

    const answer = await fetch(share.update.url(props.folderShare.ref_id), {
        method: 'PUT',
        headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
            'X-XSRF-TOKEN': xsrfToken(),
        },
        body: JSON.stringify({ later: on }),
    }).catch(() => null);

    if (answer?.ok) {
        later.value = on;
    } else {
        toast.error('That didn’t go through.');
    }
};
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
        <template #actions>
            <Button
                v-if="folderShare"
                variant="outline"
                data-test="folder-share"
                @click="sharing = true"
            >
                <Share2 />
                Share folder
            </Button>
        </template>
        <template #meta="{ item }">
            {{ item.questions }}
            {{ item.questions === 1 ? 'question' : 'questions' }}
        </template>
    </FolderListPage>

    <ShareLinkDialog
        v-if="folderShare"
        v-model:open="sharing"
        v-model:url="shareUrl"
        title="Share this folder"
        description="Anyone with the link sees a list of these exercises and can do them: signed in, or as a guest by the name they give. Each try is kept, and shows under that exercise’s Results. Exercises in folders inside this one are included. They can’t change anything or see anyone else’s tries."
        label="Anyone with the link can do them"
        :on="share.store(folderShare.ref_id)"
        :off="share.destroy(folderShare.ref_id)"
        test="folder-share"
        :email="{
            senders: folderEmail.senders(folderShare.ref_id),
            send: folderEmail.send(folderShare.ref_id),
        }"
    >
        <label class="grid grid-cols-[1fr_auto] items-center gap-x-3 text-sm">
            Include exercises added later
            <Switch
                class="row-span-2"
                :model-value="later"
                data-test="folder-share-later"
                @update:model-value="turnLater($event)"
            />
            <span class="text-muted-foreground text-xs">
                {{
                    later
                        ? 'What you add to this folder goes on the link by itself.'
                        : 'Only what’s in this folder now. What you add later stays private.'
                }}
            </span>
        </label>
    </ShareLinkDialog>
</template>
