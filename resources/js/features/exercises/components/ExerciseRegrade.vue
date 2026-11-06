<script setup lang="ts">
import { LoaderCircle, RefreshCcw } from '@lucide/vue';
import { ref } from 'vue';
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
import { previewRegrade, regrade } from '../lib/exercises';
import type { RegradePreview, Scored } from '../lib/exercises';
import { points } from '../lib/partialMarks';

// Every try handed in marked again, after an answer or a question's points
// was fixed (App\Support\Exercise\Regrade): first what it would do, then
// done on a press. What people answered stays; only their scores change, and
// each keeps what it was, so it can be undone from the list under Results.
const props = defineProps<{ refId: string }>();

const emit = defineEmits<{
    // Done, or started on the queue: the results and the record again
    regraded: [queued: boolean];
}>();

const open = ref(false);
const preview = ref<RegradePreview | null>(null);
const problem = ref('');
const busy = ref(false);

async function look() {
    open.value = true;
    preview.value = null;
    problem.value = '';

    try {
        preview.value = await previewRegrade(props.refId);
    } catch (thrown) {
        problem.value =
            thrown instanceof Error ? thrown.message : 'Couldn’t work it out.';
    }
}

async function confirm() {
    if (!preview.value || busy.value) return;

    busy.value = true;

    try {
        const answer = await regrade(props.refId, preview.value.key);

        open.value = false;
        toast.success(
            answer.queued
                ? 'Regrading. Results update when it’s done.'
                : `${answer.done?.changes} ${answer.done?.changes === 1 ? 'try' : 'tries'} regraded.`,
        );
        emit('regraded', !!answer.queued);
    } catch (thrown) {
        problem.value =
            thrown instanceof Error ? thrown.message : 'It wasn’t regraded.';
    } finally {
        busy.value = false;
    }
}

const tries = (count: number) => `${count} ${count === 1 ? 'try' : 'tries'}`;
const scored = (one: Scored) =>
    `${points(one.score)} of ${one.total} (${one.percent}%)`;
</script>

<template>
    <Button
        size="sm"
        variant="outline"
        data-test="exercise-regrade"
        @click="look"
    >
        <RefreshCcw /> Regrade
    </Button>

    <Dialog v-model:open="open">
        <DialogContent class="sm:max-w-lg" data-test="regrade-dialog">
            <DialogHeader>
                <DialogTitle>Regrade tries</DialogTitle>
                <DialogDescription>
                    Every try handed in is marked again against the questions as
                    they are now. What people answered stays as it is; only
                    scores change. You can undo it.
                </DialogDescription>
            </DialogHeader>

            <p
                v-if="!preview && !problem"
                class="text-muted-foreground flex items-center gap-2 text-sm"
            >
                <LoaderCircle class="size-4 animate-spin" /> Working it out…
            </p>

            <div v-if="preview" class="grid gap-3 text-sm">
                <p class="font-medium" data-test="regrade-summary">
                    {{ tries(preview.attempts) }},
                    {{ preview.changes }}
                    {{ preview.changes === 1 ? 'changes' : 'change' }}.
                </p>
                <template v-if="preview.changes && !preview.blocked">
                    <p data-test="regrade-average">
                        On average, {{ points(preview.from) }} points become
                        {{ points(preview.to) }} ({{
                            points(preview.percent_from)
                        }}% to {{ points(preview.percent_to) }}%).
                        {{ preview.up }} go up, {{ preview.down }} go down.
                        Passing: {{ preview.passed_from }} before,
                        {{ preview.passed_to }} after.
                    </p>
                    <ul
                        class="bg-muted/50 grid max-h-48 gap-1 overflow-y-auto rounded-md p-2 text-xs"
                        data-test="regrade-tries"
                    >
                        <li
                            v-for="(one, at) in preview.tries"
                            :key="at"
                            class="flex flex-wrap justify-between gap-x-3"
                        >
                            <span class="min-w-0 truncate">{{ one.name }}</span>
                            <span class="tabular-nums"
                                >{{ scored(one.from) }} →
                                {{ scored(one.to) }}</span
                            >
                        </li>
                        <li
                            v-if="preview.changes > preview.tries.length"
                            class="text-muted-foreground"
                        >
                            and {{ preview.changes - preview.tries.length }}
                            more
                        </li>
                    </ul>
                </template>
                <p v-if="preview.kept" class="text-muted-foreground text-xs">
                    {{ preview.kept }}
                    {{
                        preview.kept === 1
                            ? 'answer keeps its'
                            : 'answers keep their'
                    }}
                    old mark: the values that try was given no longer fit the
                    question.
                </p>
                <p
                    v-if="preview.queued && preview.changes"
                    class="text-muted-foreground text-xs"
                >
                    There are many tries, so it runs in the background. Results
                    update when it’s done.
                </p>
            </div>

            <p
                v-if="problem || preview?.blocked"
                class="text-destructive-on-surface text-sm"
                data-test="regrade-problem"
            >
                {{ problem || preview?.blocked }}
            </p>

            <DialogFooter class="gap-2">
                <Button variant="outline" @click="open = false">Cancel</Button>
                <Button
                    :disabled="
                        busy ||
                        !preview ||
                        !preview.changes ||
                        !!preview.blocked
                    "
                    data-test="regrade-confirm"
                    @click="confirm"
                >
                    <LoaderCircle v-if="busy" class="animate-spin" />
                    {{
                        preview?.changes
                            ? `Regrade ${tries(preview.changes)}`
                            : 'Nothing to change'
                    }}
                </Button>
            </DialogFooter>
        </DialogContent>
    </Dialog>
</template>
