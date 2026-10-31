<script setup lang="ts">
import { Head, useForm } from '@inertiajs/vue3';
import { useIntervalFn } from '@vueuse/core';
import { BellRing, LoaderCircle, Play, Server } from '@lucide/vue';
import { computed, ref } from 'vue';
import InputError from '@/components/common/InputError.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { ask } from '@/features/browser/http';
import { formatRelativeTime } from '@/lib/utils';
import {
    publicFiles as publicFilesRoute,
    quick,
    slow,
    updateNotice,
    workers,
} from '@/routes/admin/server';

// How the app is served, for its admins: PHP-FPM's workers, busy and idle,
// and a try that shows a slow request holds up nothing else -- several slow
// ones asked for at once, and a quick one beside them; and whether large
// files are kept off the public address.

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

const props = defineProps<{
    pool: Pool;
    publicFiles: {
        on: boolean;
        most_mb: number;
        signed: boolean;
        local: string;
    };
    publicAddress: string | null;
}>();

// The notice an update brings, shown here to this admin alone
const noticeAsked = ref(false);
const showUpdateNotice = async () => {
    await ask(updateNotice(), {});
    noticeAsked.value = true;
};

// Large files kept off the public address, as an admin sets it
const files = useForm({ ...props.publicFiles });
const saveFiles = () =>
    files.put(publicFilesRoute().url, {
        preserveScroll: true,
        onSuccess: () => files.defaults(),
    });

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

        <!-- The notice an update brings, to see it without reloading anyone's pages -->
        <section
            class="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4"
        >
            <div>
                <p class="text-sm font-medium">Update notice</p>
                <p class="text-muted-foreground text-xs">
                    What open pages show after an update, and how they reload at
                    a quiet moment -- shown to you alone.
                    <span v-if="noticeAsked">Sent.</span>
                </p>
            </div>
            <Button
                type="button"
                variant="outline"
                data-test="server-update-notice"
                @click="showUpdateNotice"
            >
                <BellRing /> Show the update notice to me
            </Button>
        </section>

        <!-- Large files kept off the tunnel, which has a monthly allowance -->
        <section
            class="space-y-3 rounded-xl border p-4"
            data-test="public-files"
        >
            <div class="flex items-start justify-between gap-3">
                <div class="space-y-1">
                    <h2 class="text-sm font-medium">
                        Large files on the public address
                    </h2>
                    <p class="text-muted-foreground text-xs">
                        Keep files larger than this off
                        {{ publicAddress || 'the public address' }}, so its
                        monthly allowance lasts. They open as ever on this
                        machine and the home network.
                    </p>
                </div>
                <Switch
                    v-model="files.on"
                    aria-label="Keep large files off the public address"
                    data-test="public-files-on"
                />
            </div>

            <div v-if="files.on" class="grid gap-3 sm:grid-cols-2">
                <div class="grid gap-1.5">
                    <Label for="public-files-most">Larger than (MB)</Label>
                    <Input
                        id="public-files-most"
                        v-model.number="files.most_mb"
                        type="number"
                        min="1"
                        max="2048"
                        data-test="public-files-most"
                    />
                    <InputError :message="files.errors.most_mb" />
                </div>
                <div class="grid gap-1.5">
                    <Label for="public-files-local">Where they open</Label>
                    <Input
                        id="public-files-local"
                        v-model="files.local"
                        placeholder="http://192.168.1.3:8001"
                        data-test="public-files-local"
                    />
                </div>
                <label class="flex items-start gap-2 text-xs sm:col-span-2">
                    <Switch
                        v-model="files.signed"
                        aria-label="Links given to services count too"
                        data-test="public-files-signed"
                    />
                    <span class="text-muted-foreground">
                        Links given to services count too -- the pictures LINE
                        and Telegram are sent. Off, those still go, so a picture
                        sent to a chat arrives.
                    </span>
                </label>
            </div>

            <div class="flex items-center gap-3">
                <Button
                    size="sm"
                    :disabled="files.processing || !files.isDirty"
                    data-test="public-files-save"
                    @click="saveFiles"
                >
                    Save
                </Button>
                <span
                    v-if="files.recentlySuccessful"
                    class="text-muted-foreground text-xs"
                    >Saved</span
                >
            </div>
        </section>
    </div>
</template>
