<script setup lang="ts">
import { useIntervalFn } from '@vueuse/core';
import { ChevronDown, LoaderCircle, Undo2 } from '@lucide/vue';
import { computed, onMounted, ref } from 'vue';
import { toast } from 'vue-sonner';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { loadRegrades, undoRegrade } from '../lib/exercises';
import type { RegradeRecord, RegradeRun, Scored } from '../lib/exercises';
import { points } from '../lib/partialMarks';

// An exercise's regrades under its results, newest first: who and when, how
// many tries each changed and the average before and after, each try's old
// and new score behind a click, and Undo on the latest standing one. While
// one runs on the queue it says so, and asks again until it is done.
const props = defineProps<{ refId: string }>();

const emit = defineEmits<{
    // A regrade finished or was undone: the results changed
    changed: [];
}>();

const record = ref<RegradeRecord | null>(null);
const shown = ref<string | null>(null);
const undoing = ref<RegradeRun | null>(null);
const busy = ref(false);

async function reload() {
    const was = record.value?.running;

    try {
        record.value = await loadRegrades(props.refId);
    } catch {
        // Kept as it was: the next look tries again
        return;
    }

    if (was && !record.value.running) {
        emit('changed');
    }
}

// While one runs on the queue, asked again until it is done
const { pause, resume } = useIntervalFn(
    () => {
        if (record.value?.running) void reload();
        else pause();
    },
    2000,
    { immediate: false },
);

/** Looked at again, and followed while one runs. */
const follow = async () => {
    await reload();

    if (record.value?.running) resume();
};

onMounted(follow);

defineExpose({ reload: follow });

async function undo() {
    if (!undoing.value || busy.value) return;

    busy.value = true;

    try {
        const answer = await undoRegrade(props.refId, undoing.value.run);

        record.value = answer.record;
        undoing.value = null;
        toast.success(
            `Undone: ${answer.undone} ${answer.undone === 1 ? 'try is' : 'tries are'} back as they were.`,
        );
        emit('changed');
    } catch (thrown) {
        toast.error(
            thrown instanceof Error ? thrown.message : 'It wasn’t undone.',
        );
    } finally {
        busy.value = false;
    }
}

const undoOpen = computed({
    get: () => undoing.value !== null,
    set: (value: boolean) => {
        if (!value) undoing.value = null;
    },
});

const when = (iso: string | null) =>
    iso
        ? new Date(iso).toLocaleString(undefined, {
              dateStyle: 'medium',
              timeStyle: 'short',
          })
        : '';

const scored = (one: Scored | null) =>
    one ? `${points(one.score)} of ${one.total} (${one.percent}%)` : '';
</script>

<template>
    <section
        v-if="
            record && (record.runs.length || record.running || record.problem)
        "
        class="grid gap-1"
        data-test="exercise-regrades"
    >
        <h3 class="text-sm font-semibold">Regrades</h3>
        <p
            v-if="record.running"
            class="text-muted-foreground flex items-center gap-2 text-sm"
            data-test="regrade-running"
        >
            <LoaderCircle class="size-4 animate-spin" /> Regrading, started by
            {{ record.running.by }}…
        </p>
        <p
            v-if="record.problem"
            class="text-destructive-on-surface text-sm"
            data-test="regrade-stopped"
        >
            {{ record.problem }}
        </p>
        <ul v-if="record.runs.length" class="divide-y rounded-lg border">
            <li
                v-for="run in record.runs"
                :key="run.run"
                class="grid gap-1 px-3 py-2 text-sm"
                data-test="regrade-run"
            >
                <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span class="min-w-0 flex-1">
                        {{ when(run.at) }} · {{ run.by }} ·
                        {{ run.changed }}
                        {{ run.changed === 1 ? 'try' : 'tries' }}
                        changed<template v-if="run.of">
                            · average {{ points(run.of.percent_from) }}% →
                            {{ points(run.of.percent_to) }}%</template
                        >
                    </span>
                    <span
                        v-if="run.undone_at"
                        class="text-muted-foreground text-xs"
                        data-test="regrade-undone"
                        >Undone by {{ run.undone_by }},
                        {{ when(run.undone_at) }}</span
                    >
                    <Button
                        v-else-if="run.can_undo"
                        size="sm"
                        variant="ghost"
                        data-test="regrade-undo"
                        @click="undoing = run"
                    >
                        <Undo2 /> Undo
                    </Button>
                </div>
                <button
                    type="button"
                    class="text-muted-foreground hover:text-foreground flex items-center gap-1 justify-self-start text-xs"
                    :aria-expanded="shown === run.run"
                    data-test="regrade-run-tries"
                    @click="shown = shown === run.run ? null : run.run"
                >
                    <ChevronDown
                        class="size-3.5 transition-transform"
                        :class="{ '-rotate-90': shown !== run.run }"
                    />
                    Each try
                </button>
                <ul v-if="shown === run.run" class="grid gap-0.5 pl-5 text-xs">
                    <li
                        v-for="(one, at) in run.tries"
                        :key="at"
                        class="flex flex-wrap justify-between gap-x-3"
                    >
                        <span class="min-w-0 truncate">{{ one.name }}</span>
                        <span class="tabular-nums"
                            >{{ scored(one.from) }} → {{ scored(one.to) }}</span
                        >
                    </li>
                    <li
                        v-if="run.changed > run.tries.length"
                        class="text-muted-foreground"
                    >
                        and {{ run.changed - run.tries.length }} more
                    </li>
                </ul>
            </li>
        </ul>

        <Dialog v-model:open="undoOpen">
            <DialogContent class="sm:max-w-md" data-test="regrade-undo-dialog">
                <DialogHeader>
                    <DialogTitle>Undo this regrade?</DialogTitle>
                    <DialogDescription>
                        The {{ undoing?.changed }}
                        {{ undoing?.changed === 1 ? 'try' : 'tries' }} it
                        changed go back to the scores they had before. It stays
                        in this list as undone.
                    </DialogDescription>
                </DialogHeader>
                <DialogFooter class="gap-2">
                    <Button variant="outline" @click="undoing = null"
                        >Cancel</Button
                    >
                    <Button
                        :disabled="busy"
                        data-test="regrade-undo-confirm"
                        @click="undo"
                    >
                        <Undo2 /> Undo
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    </section>
</template>
