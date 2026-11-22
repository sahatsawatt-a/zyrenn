<script setup lang="ts">
import { Head, router, setLayoutProps } from '@inertiajs/vue3';
import { ClipboardCheck, PencilLine, Share2, Trash2, Users } from '@lucide/vue';
import { computed, ref, useTemplateRef, watch, watchEffect } from 'vue';
import { toast } from 'vue-sonner';
import DeleteDialog from '@/components/common/DeleteDialog.vue';
import SegmentTabs from '@/components/common/SegmentTabs.vue';
import ShareLinkDialog from '@/components/common/ShareLinkDialog.vue';
import type { Segment } from '@/components/common/SegmentTabs.vue';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { usePresence } from '@/composables/usePresence';
import ExerciseEditor from '@/features/exercises/components/ExerciseEditor.vue';
import ExerciseResults from '@/features/exercises/components/ExerciseResults.vue';
import ExerciseRunner from '@/features/exercises/components/ExerciseRunner.vue';
import { signedIn } from '@/features/exercises/lib/exercises';
import type {
    Doing,
    Question,
    Settings,
} from '@/features/exercises/lib/exercises';
import { owned } from '@/lib/projects';
import { destroy, index as ownIndex, show } from '@/routes/exercises';
import * as email from '@/routes/exercises/email';
import share from '@/routes/exercises/share';
import { index as projectIndex } from '@/routes/projects/exercises';

// An exercise's own page: done here by anyone who may see it; changed, and
// everyone's results seen, by its owners and editors -- three tabs, the one
// open kept in the address (?tab=edit) so a new exercise opens on its editor
// -- and shared by them with anyone who has its link.
type Tab = 'do' | 'edit' | 'results';

const props = defineProps<{
    exercise: {
        ref_id: string;
        title: string;
        revision: number;
        updated_at: string;
        settings: Settings;
        // Only for those who may change it
        intro?: string;
        questions?: Question[];
        share_url?: string | null;
    };
    doing: Doing;
    editable: boolean;
    breadcrumbs: { ref_id: string; name: string }[];
}>();

const index = owned(ownIndex, projectIndex);
watchEffect(() =>
    setLayoutProps({
        breadcrumbs: [
            { title: 'Exercises', href: index() },
            ...props.breadcrumbs.map((crumb) => ({
                title: crumb.name,
                href: index({ query: { folder: crumb.ref_id } }),
            })),
            {
                title: props.exercise.title || 'Untitled exercise',
                href: show(props.exercise.ref_id),
            },
        ],
    }),
);

const asked = new URLSearchParams(
    typeof window === 'undefined' ? '' : window.location.search,
).get('tab');
const tab = ref<Tab>(
    props.editable && (asked === 'edit' || asked === 'results') ? asked : 'do',
);

const tabs = computed<Segment<Tab>[]>(() => [
    { value: 'do', label: 'Do it', icon: ClipboardCheck, test: 'tab-do' },
    ...(props.editable
        ? [
              {
                  value: 'edit' as const,
                  label: 'Edit',
                  icon: PencilLine,
                  test: 'tab-edit',
              },
              {
                  value: 'results' as const,
                  label: 'Results',
                  icon: Users,
                  test: 'tab-results',
              },
          ]
        : []),
]);

const editor = useTemplateRef<InstanceType<typeof ExerciseEditor>>('editor');

// What doing it looks like, made again after the editor saved
let stale = false;
const edited = () => {
    // Saved after "Do it" was already open (the answer came back late): now
    if (tab.value === 'do') {
        router.reload({ only: ['doing', 'exercise'] });

        return;
    }

    stale = true;
};

watch(tab, async (now, was) => {
    const url = new URL(window.location.href);

    if (now === 'do') {
        url.searchParams.delete('tab');
    } else {
        url.searchParams.set('tab', now);
    }

    window.history.replaceState(window.history.state, '', url);

    if (was === 'edit') {
        await editor.value?.flush();
    }

    // Back from Results, where a regrade may have changed their own tries;
    // or from Edit, whose last save may still be on its way back as it
    // closes, too late to say it saved
    if (now === 'do' && (stale || was === 'results' || was === 'edit')) {
        stale = false;
        router.reload({ only: ['doing', 'exercise'] });
    }
});

// The runner's copy: a new try sends the exercise again
const doing = ref<Doing>(props.doing);
watch(
    () => props.doing,
    (now) => (doing.value = now),
);

const doer = computed(() => signedIn(props.exercise.ref_id));

// ---- someone else changed it ----

usePresence(
    () => `exercises.${props.exercise.ref_id}`,
    {
        changed: (change: {
            change: 'saved' | 'deleted';
            revision: number;
        }) => {
            if (change.change === 'deleted') {
                toast.info('Someone deleted this exercise.');
                router.visit(index());
            } else if (
                // Not in its editor (doing it, or its results): nothing of
                // theirs to lose, and what they see must be what is marked
                !editor.value ||
                !props.editable ||
                editor.value.canCatchUp(change.revision)
            ) {
                theirs();
            }
        },
    },
    () => theirs(),
);

const theirs = () =>
    router.reload({
        only: ['exercise', 'doing'],
        onSuccess: () => {
            if (props.exercise.questions && editor.value) {
                editor.value.catchUp({
                    title: props.exercise.title,
                    intro: props.exercise.intro ?? '',
                    questions: props.exercise.questions,
                    settings: props.exercise.settings,
                    revision: props.exercise.revision,
                    edited_by: null,
                });
            }
        },
    });

const conflictOpen = computed({
    get: () => !!editor.value?.conflict,
    set: () => {},
});

// ---- its public link ----

const sharing = ref(false);
const shareUrl = ref<string | null>(props.exercise.share_url ?? null);

// ---- deleting it ----

const deleting = ref(false);
const remove = () => router.delete(destroy.url(props.exercise.ref_id));
</script>

<template>
    <Head :title="exercise.title || 'Untitled exercise'" />

    <div
        class="mx-auto grid w-full max-w-3xl gap-4 px-4 py-4 sm:py-6"
        data-test="exercise-page"
    >
        <div class="flex flex-wrap items-center gap-2">
            <h1
                class="w-full min-w-0 truncate text-lg font-semibold sm:w-auto sm:flex-1"
            >
                {{ exercise.title || 'Untitled exercise' }}
            </h1>
            <SegmentTabs
                v-if="editable"
                v-model="tab"
                :options="tabs"
                label="Exercise"
            />
            <Button
                v-if="editable"
                variant="outline"
                size="sm"
                data-test="exercise-share"
                @click="sharing = true"
            >
                <Share2 />
                <!-- Its word only where there is room: a phone keeps one row -->
                <span class="max-sm:sr-only">{{
                    shareUrl ? 'Shared' : 'Share'
                }}</span>
            </Button>
            <Button
                v-if="editable"
                variant="ghost"
                size="icon-sm"
                aria-label="Delete exercise"
                data-test="exercise-delete"
                @click="deleting = true"
            >
                <Trash2 />
            </Button>
        </div>

        <ExerciseRunner
            v-if="tab === 'do'"
            :doing="doing"
            :doer="doer"
            :titled="false"
            @reloaded="doing = $event"
        />

        <ExerciseEditor
            v-else-if="tab === 'edit' && exercise.questions"
            ref="editor"
            :ref-id="exercise.ref_id"
            :title="exercise.title"
            :intro="exercise.intro ?? ''"
            :questions="exercise.questions"
            :settings="exercise.settings"
            :revision="exercise.revision"
            @saved="edited"
        />

        <ExerciseResults
            v-else-if="tab === 'results'"
            :ref-id="exercise.ref_id"
        />

        <ShareLinkDialog
            v-if="editable"
            v-model:open="sharing"
            v-model:url="shareUrl"
            title="Share to do"
            description="Anyone with the link can do this exercise: signed in, or as a guest by the name they give. Each try is kept, and shows under Results. They can't change it or see anyone else's tries."
            label="Anyone with the link can do it"
            :on="share.store(exercise.ref_id)"
            :off="share.destroy(exercise.ref_id)"
            test="exercise-share"
            :email="{
                senders: email.senders(exercise.ref_id),
                send: email.send(exercise.ref_id),
            }"
        />

        <DeleteDialog
            v-model:open="deleting"
            :name="exercise.title || 'Untitled exercise'"
            description="Everyone’s tries at it go with it. A note that shows it then says it is gone."
            @confirm="remove"
        />

        <Dialog v-model:open="conflictOpen">
            <DialogContent
                class="sm:max-w-md"
                data-test="exercise-conflict"
                @escape-key-down.prevent
                @pointer-down-outside.prevent
            >
                <DialogHeader>
                    <DialogTitle>This exercise changed elsewhere</DialogTitle>
                    <DialogDescription>
                        Someone saved changes since you opened it. Keep theirs,
                        or save yours over them?
                    </DialogDescription>
                </DialogHeader>
                <DialogFooter class="gap-2">
                    <Button variant="outline" @click="editor?.takeTheirs()">
                        Load their version
                    </Button>
                    <Button @click="editor?.keepMine()">Keep mine</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    </div>
</template>
