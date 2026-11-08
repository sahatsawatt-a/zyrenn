<script setup lang="ts">
import { Head } from '@inertiajs/vue3';
import { onMounted } from 'vue';
import { challengeOf } from '@/features/notes/lib/challenge';
import type { ChallengeFence } from '@/features/notes/lib/challenge';
import { Trial } from '@/features/robots/challenge';
import type { Workspace } from '@/features/robots/program/types';

// A robot program judged by the server's own browser (#165,
// App\Jobs\GradeRobotTry): the challenge as its question changes it, the
// program played in the same physics and ticks as on the doer's page, to the
// end, and what came of it written on the page for the browser to read.
const props = defineProps<{
    challenge: Partial<ChallengeFence> & { from: string };
    blocks: Workspace;
}>();

onMounted(async () => {
    const root = document.documentElement;
    let said: unknown;

    try {
        const trial = await Trial.make(
            challengeOf({
                from: props.challenge.from,
                title: props.challenge.title ?? '',
                task: props.challenge.task ?? '',
                seconds: props.challenge.seconds ?? null,
                within: props.challenge.within ?? null,
            }),
            props.blocks,
        );

        try {
            said = trial.run();
        } finally {
            trial.dispose();
        }
    } catch (thrown) {
        said = {
            error: thrown instanceof Error ? thrown.message : String(thrown),
        };
    }

    root.dataset.runDone = JSON.stringify(said);
});
</script>

<template>
    <Head title="Judging a robot program" />
    <p class="p-6 text-sm">Judging a robot program…</p>
</template>
