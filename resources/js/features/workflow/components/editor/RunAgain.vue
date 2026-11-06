<script setup lang="ts">
import { Play, RotateCcw } from '@lucide/vue';
import { computed, ref } from 'vue';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { statusLook } from '@/features/workflow/steps';
import type { Run } from '@/features/workflow/types';

// A failed run tried again, and the runs it leads to or came from. Which way
// is asked in a box that says what will happen to what was sent, in words the
// server gives (App\Support\Workflow\Again), before anything happens.

const props = defineProps<{ run: Run }>();

const emit = defineEmits<{
    again: [from: 'start' | 'failed'];
    open: [ref: string];
}>();

const asking = ref<'start' | 'failed' | null>(null);

const choices = computed(() => props.run.again ?? null);

// The same reason under each button is said once
const whyNot = computed(() => [
    ...new Set(
        [choices.value?.failed.why, choices.value?.start.why].filter(
            (why): why is string => !!why,
        ),
    ),
]);

const version = computed(() => {
    const on = choices.value?.version;

    return !on || on.kind === 'test'
        ? 'the draft as it was then'
        : `version ${on.number}`;
});

const names = (list: string[]) =>
    list.length < 2
        ? (list[0] ?? '')
        : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`;

const HOW = { start: 'from the start', failed: 'from the failed step' };

function go() {
    if (asking.value) {
        emit('again', asking.value);
    }

    asking.value = null;
}
</script>

<template>
    <!-- Where this run came from, and what came of it -->
    <p
        v-if="run.again_of"
        class="text-muted-foreground mx-3 mt-3 mb-2 text-xs"
        data-run-again-of
    >
        Tried again {{ HOW[run.again_of.how] }}
        <template v-if="run.again_of.ref_id">
            of
            <button
                type="button"
                class="text-foreground underline underline-offset-2"
                data-run-again-of-link
                @click="emit('open', run.again_of!.ref_id!)"
            >
                an earlier run</button
            >, which stays as it was.
        </template>
        <template v-else> of a run no longer kept. </template>
    </p>

    <ul
        v-if="run.tried_again?.length"
        class="mx-3 mt-3 mb-2 space-y-1 text-xs"
        data-run-tries
    >
        <li
            v-for="tried in run.tried_again"
            :key="tried.ref_id"
            class="text-muted-foreground flex items-center gap-1.5"
        >
            <component
                :is="statusLook(tried.status).icon"
                class="size-3.5 shrink-0"
                :class="statusLook(tried.status).tone"
            />
            <span>Tried again {{ HOW[tried.how] }}:</span>
            <button
                type="button"
                class="text-foreground underline underline-offset-2"
                :data-run-tried="tried.ref_id"
                @click="emit('open', tried.ref_id)"
            >
                {{ statusLook(tried.status).label.toLowerCase() }}
            </button>
        </li>
    </ul>

    <div v-if="choices" class="mx-3 mt-3 mb-3" data-run-again>
        <div class="flex flex-wrap gap-2">
            <Button
                size="sm"
                :disabled="!!choices.failed.why"
                data-again-failed
                @click="asking = 'failed'"
            >
                <RotateCcw /> Retry from the failed step
            </Button>
            <Button
                size="sm"
                variant="outline"
                :disabled="!!choices.start.why"
                data-again-start
                @click="asking = 'start'"
            >
                <Play /> Run again from the start
            </Button>
        </div>
        <p
            v-for="why in whyNot"
            :key="why"
            class="text-muted-foreground mt-1.5 text-xs"
            data-run-again-why
        >
            {{ why }}
        </p>
    </div>

    <Dialog :open="asking !== null" @update:open="!$event && (asking = null)">
        <DialogContent v-if="choices" class="sm:max-w-lg" data-again-dialog>
            <DialogHeader>
                <DialogTitle>
                    {{
                        asking === 'failed'
                            ? 'Retry from the failed step'
                            : 'Run again from the start'
                    }}
                </DialogTitle>
                <DialogDescription>
                    A new run starts on {{ version }}, with the same trigger
                    data. This run stays as it is.
                </DialogDescription>
            </DialogHeader>

            <div v-if="asking === 'failed'" class="space-y-3 text-sm">
                <p>
                    <span class="font-medium">Runs again:</span>
                    {{ names(choices.failed.runs) }}, then the steps after it.
                </p>
                <p v-if="choices.failed.kept.length">
                    <span class="font-medium"
                        >Kept as they were, not run again:</span
                    >
                    {{ names(choices.failed.kept) }}.
                </p>
                <p v-if="choices.failed.sent.length" data-again-sent>
                    <span class="font-medium"
                        >Already sent, and not sent again:</span
                    >
                    {{ names(choices.failed.sent) }}.
                </p>
                <p
                    v-if="choices.failed.unsure.length"
                    class="rounded-md border border-amber-500/40 bg-amber-500/5 p-2 text-xs"
                    data-again-unsure
                >
                    {{ names(choices.failed.unsure) }} tried to send something
                    before it failed, so it may have gone out. Trying again may
                    send it a second time, unless its service knows it as the
                    same try.
                </p>
            </div>

            <div v-else class="space-y-3 text-sm">
                <p>
                    Every step does its work again, and anything a step sends or
                    changes, it sends or changes again, for real.
                </p>
                <p
                    v-if="choices.start.sends.length"
                    class="rounded-md border border-amber-500/40 bg-amber-500/5 p-2 text-xs"
                    data-again-sends
                >
                    These ran last time and will send again:
                    {{ names(choices.start.sends) }}.
                </p>
            </div>

            <DialogFooter class="gap-2">
                <Button variant="outline" @click="asking = null">Cancel</Button>
                <Button data-again-go @click="go">
                    {{ asking === 'failed' ? 'Retry' : 'Run again' }}
                </Button>
            </DialogFooter>
        </DialogContent>
    </Dialog>
</template>
