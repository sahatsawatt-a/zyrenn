<script setup lang="ts">
import { Head, router, setLayoutProps } from '@inertiajs/vue3';
import { ClipboardCheck, PencilLine, Trash2, Users } from '@lucide/vue';
import { computed, ref, useTemplateRef, watch, watchEffect } from 'vue';
import { toast } from 'vue-sonner';
import DeleteDialog from '@/components/common/DeleteDialog.vue';
import SegmentTabs from '@/components/common/SegmentTabs.vue';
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
import { index as projectIndex } from '@/routes/projects/exercises';

// An exercise's own page: done here by anyone who may see it; changed, and
// everyone's results seen, by its owners and editors -- three tabs, the one
// open kept in the address (?tab=edit) so a new exercise opens on its editor.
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
const edited = () => (stale = true);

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

    if (now === 'do' && stale) {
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
                !props.editable ||
                editor.value?.canCatchUp(change.revision)
            ) {
                theirs();
            } else if (!editor.value) {
                stale = true;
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
