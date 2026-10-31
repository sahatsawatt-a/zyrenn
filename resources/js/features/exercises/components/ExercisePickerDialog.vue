<script setup lang="ts">
import { ClipboardCheck, LoaderCircle, Plus, Search } from '@lucide/vue';
import { useDebounceFn } from '@vueuse/core';
import { ref, watch } from 'vue';
import { toast } from 'vue-sonner';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { currentProject } from '@/lib/projects';
import { listExercises, makeExercise } from '../lib/exercises';
import type { ExerciseChoice } from '../lib/exercises';

// An exercise to show in a note: one of the project's, where the note is a
// project's, or one's own -- found by its title, newest first -- or a new
// one, made where the note is, to write its questions in next.
const open = defineModel<boolean>('open', { required: true });
const emit = defineEmits<{
    pick: [exercise: { ref_id: string; title: string }, made: boolean];
}>();

const exercises = ref<ExerciseChoice[]>([]);
const loading = ref(false);
const query = ref('');
const making = ref(false);
const inProject = !!currentProject();

const load = async () => {
    loading.value = true;

    try {
        exercises.value = await listExercises(query.value.trim());
    } catch (error) {
        toast.error((error as Error).message);
    } finally {
        loading.value = false;
    }
};

const later = useDebounceFn(load, 250);
watch(query, () => void later());
watch(open, (now) => now && void load(), { immediate: true });

const choose = (exercise: ExerciseChoice) => {
    emit('pick', exercise, false);
    open.value = false;
};

const make = async () => {
    making.value = true;

    try {
        const made = await makeExercise(query.value.trim() || 'New exercise');
        emit('pick', made, true);
        open.value = false;
    } catch (error) {
        toast.error((error as Error).message);
    } finally {
        making.value = false;
    }
};
</script>

<template>
    <Dialog v-model:open="open">
        <DialogContent class="sm:max-w-lg" data-test="exercise-picker">
            <DialogHeader>
                <DialogTitle>Show an exercise</DialogTitle>
                <DialogDescription>
                    Done right here in the note, checked as it is in Exercises.
                </DialogDescription>
            </DialogHeader>
            <div class="flex gap-2">
                <div class="relative flex-1">
                    <Search
                        class="text-muted-foreground absolute top-1/2 left-2.5 size-4 -translate-y-1/2"
                    />
                    <Input
                        v-model="query"
                        class="pl-8"
                        placeholder="Search, or name a new one"
                        data-test="exercise-picker-search"
                    />
                </div>
                <Button
                    variant="outline"
                    :disabled="making"
                    data-test="exercise-picker-new"
                    @click="make"
                >
                    <Plus /> New
                </Button>
            </div>
            <ul class="grid max-h-[50vh] gap-1 overflow-auto">
                <li v-for="exercise in exercises" :key="exercise.ref_id">
                    <button
                        type="button"
                        class="hover:bg-muted flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-sm"
                        data-test="exercise-picker-item"
                        @click="choose(exercise)"
                    >
                        <ClipboardCheck
                            class="text-muted-foreground size-4 shrink-0"
                        />
                        <span class="min-w-0 flex-1 truncate">{{
                            exercise.title || 'Untitled exercise'
                        }}</span>
                        <span class="text-muted-foreground shrink-0 text-xs"
                            >{{ exercise.questions }} q<template
                                v-if="inProject && !exercise.project"
                            >
                                · yours alone</template
                            ></span
                        >
                    </button>
                </li>
            </ul>
            <p
                v-if="loading && !exercises.length"
                class="text-muted-foreground flex items-center gap-2 text-sm"
            >
                <LoaderCircle class="size-4 animate-spin" /> Looking…
            </p>
            <p
                v-else-if="!exercises.length"
                class="text-muted-foreground text-sm"
            >
                {{
                    query
                        ? 'None by that name: “New” makes it.'
                        : 'No exercises yet: “New” makes one.'
                }}
            </p>
        </DialogContent>
    </Dialog>
</template>
