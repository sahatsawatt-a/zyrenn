<script setup lang="ts">
import { Head } from '@inertiajs/vue3';
import { useIntervalFn } from '@vueuse/core';
import { LoaderCircle, Play, Server } from '@lucide/vue';
import { computed, ref } from 'vue';
import InputError from '@/components/common/InputError.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import { Button } from '@/components/ui/button';
import { ask } from '@/features/browser/http';
import { formatRelativeTime } from '@/lib/utils';
import { quick, slow, workers } from '@/routes/admin/server';

// How the app is served, for its admins: PHP-FPM's workers, busy and idle,
// and a try that shows a slow request holds up nothing else -- several slow
// ones asked for at once, and a quick one beside them.

type Pool = {
    served_by: string;
    workers: number | null;
    busy: number | null;
    idle: number | null;
    busiest: number | null;
    waiting: number | null;
    since: number | null;
};

type Answer = { label: string; worker: number | null; ms: number | null };

const props = defineProps<{ pool: Pool }>();

const pool = ref<Pool>(props.pool);

// Asked again every few seconds while the page is open
useIntervalFn(async () => {
    pool.value = await ask<Pool>(workers()).catch(() => pool.value);
}, 3000);

// A browser opens six connections to a site at most: one is left for the quick one
const SLOW = 5;
const SECONDS = 2;

const trying = ref(false);
const answers = ref<Answer[]>([]);
const failed = ref('');

const timed = async (label: string, route: { url: string; method: string }) => {
    const began = performance.now();
    const answer = await ask<{ worker: number }>(route);

    return {
        label,
        worker: answer.worker,
        ms: Math.round(performance.now() - began),
    };
};

const tryIt = async () => {
    trying.value = true;
    failed.value = '';
    answers.value = [];

    try {
        const slowOnes = Array.from({ length: SLOW }, (_, at) =>
            timed(
                `Slow ${at + 1} (${SECONDS} s)`,
                // Each its own address: a browser asks for one address one
                // request at a time, whatever the server can do
                slow({ query: { seconds: SECONDS, n: at } }),
            ),
        );
        // A moment after, so the slow ones have their workers first
        await new Promise((resolve) => setTimeout(resolve, 200));
        const quickOne = await timed('Quick', quick());

        answers.value = [quickOne];
        answers.value = [quickOne, ...(await Promise.all(slowOnes))];
    } catch (error) {
        failed.value = (error as Error).message;
    } finally {
        trying.value = false;
    }
};

const quickAnswer = computed(() =>
    answers.value.find((answer) => answer.label === 'Quick'),
);
</script>

<template>
    <Head title="Server" />

    <div class="mx-auto w-full max-w-3xl space-y-5 p-4 md:p-6">
        <PageHeader
            :icon="Server"
            title="Server"
            description="How the app is served: its workers, and a slow request that holds up nothing else. Only admins see this."
        />

        <section
            class="space-y-3 rounded-xl border p-4"
            data-test="server-pool"
        >
            <p class="text-sm font-medium">
                {{ pool.served_by }}
            </p>
            <dl
                v-if="pool.workers !== null"
                class="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4"
            >
                <div>
                    <dt class="text-muted-foreground text-xs">Workers</dt>
                    <dd data-test="server-workers">{{ pool.workers }}</dd>
                </div>
                <div>
                    <dt class="text-muted-foreground text-xs">Busy now</dt>
                    <dd data-test="server-busy">{{ pool.busy }}</dd>
                </div>
                <div>
                    <dt class="text-muted-foreground text-xs">
                        Busiest at once
                    </dt>
                    <dd>{{ pool.busiest }}</dd>
                </div>
                <div>
                    <dt class="text-muted-foreground text-xs">Waiting</dt>
                    <dd>{{ pool.waiting }}</dd>
                </div>
            </dl>
            <p v-else class="text-muted-foreground text-sm">
                Not served by PHP-FPM here, so there are no workers to show.
            </p>
            <p v-if="pool.since" class="text-muted-foreground text-xs">
                Started {{ formatRelativeTime(new Date(pool.since * 1000)) }}
            </p>
        </section>

        <section class="space-y-3 rounded-xl border p-4">
            <div class="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <p class="text-sm font-medium">Try it</p>
                    <p class="text-muted-foreground text-xs">
                        {{ SLOW }} requests that take {{ SECONDS }} seconds
                        each, all at once, and a quick one beside them.
                    </p>
                </div>
                <Button
                    type="button"
                    :disabled="trying"
                    data-test="server-try"
                    @click="tryIt"
                >
                    <LoaderCircle v-if="trying" class="animate-spin" />
                    <Play v-else />
                    Try it
                </Button>
            </div>

            <p v-if="quickAnswer" class="text-sm" data-test="server-verdict">
                The quick one was answered in
                <strong>{{ quickAnswer.ms }} ms</strong>, while the slow ones
                were still going.
            </p>

            <ul
                v-if="answers.length"
                class="divide-y rounded-md border text-sm"
                data-test="server-answers"
            >
                <li
                    v-for="answer in answers"
                    :key="answer.label"
                    class="flex items-center justify-between gap-3 px-3 py-2"
                >
                    <span>{{ answer.label }}</span>
                    <span class="text-muted-foreground tabular-nums">
                        {{ answer.ms }} ms · worker {{ answer.worker }}
                    </span>
                </li>
            </ul>
            <InputError :message="failed" />
        </section>
    </div>
</template>
