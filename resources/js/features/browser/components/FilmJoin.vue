<script setup lang="ts">
import { Clapperboard, LoaderCircle } from '@lucide/vue';
import { onBeforeUnmount, ref } from 'vue';
import { Button } from '@/components/ui/button';
import { xsrfToken } from '@/lib/utils';
import { show as joinState } from '@/routes/checks/joins';
import { join as joinRun } from '@/routes/checks/runs';

// A demo run's films joined into one video (Support/Browser/FilmJoin): an
// opening card, a card per check, each check's latest film, all fitted whole
// on one background -- made in the media editor's way, kept beside the films,
// and opened again there like any other edit.

const props = defineProps<{ run: string }>();

type Made = { ref_id: string; name: string; url: string };
const state = ref<'idle' | 'preparing' | 'making' | 'done' | 'failed'>('idle');
const done = ref(0);
const error = ref('');
const made = ref<Made | null>(null);
let timer = 0;

const json = (response: Response) =>
    response.ok
        ? response.json()
        : response
              .json()
              .catch(() => ({}))
              .then((body: { message?: string }) => {
                  throw new Error(body.message ?? 'It could not be joined.');
              });

async function follow(id: string) {
    const now = await fetch(joinState(id).url, {
        headers: { Accept: 'application/json' },
    }).then(json);

    state.value = now.state === 'waiting' ? 'making' : now.state;
    done.value = Number(now.done ?? 0);

    if (now.state === 'done') {
        made.value = now.file;
    } else if (now.state === 'failed') {
        error.value = now.error ?? 'It could not be joined.';
    } else {
        timer = window.setTimeout(() => void follow(id).catch(fail), 2000);
    }
}

const fail = (problem: Error) => {
    state.value = 'failed';
    error.value = problem.message;
};

async function start() {
    state.value = 'preparing';
    error.value = '';
    made.value = null;

    try {
        const { join } = await fetch(joinRun(props.run).url, {
            method: 'POST',
            headers: {
                Accept: 'application/json',
                'X-Requested-With': 'XMLHttpRequest',
                'X-XSRF-TOKEN': xsrfToken(),
            },
        }).then(json);
        await follow(join);
    } catch (problem) {
        fail(problem as Error);
    }
}

onBeforeUnmount(() => window.clearTimeout(timer));
</script>

<template>
    <div
        class="flex flex-wrap items-center gap-2 text-xs"
        data-test="film-join"
    >
        <Button
            v-if="state === 'idle' || state === 'done' || state === 'failed'"
            size="sm"
            variant="outline"
            data-test="film-join-start"
            @click="start"
        >
            <Clapperboard />
            {{
                state === 'done'
                    ? 'Join them again'
                    : 'Join the films into one video'
            }}
        </Button>
        <span
            v-if="state === 'preparing' || state === 'making'"
            class="text-muted-foreground inline-flex items-center gap-1.5"
            data-test="film-join-making"
        >
            <LoaderCircle class="size-3.5 animate-spin" />
            {{
                state === 'preparing'
                    ? 'Putting the films in order…'
                    : `Making it… ${Math.round(done * 100)}%`
            }}
        </span>
        <a
            v-if="made"
            :href="made.url"
            target="_blank"
            class="text-primary underline-offset-2 hover:underline"
            data-test="film-join-made"
            >{{ made.name }}</a
        >
        <span v-if="made" class="text-muted-foreground"
            >· in the run's Drive folder, to open in the media editor</span
        >
        <span
            v-if="state === 'failed'"
            class="text-destructive"
            data-test="film-join-error"
            >{{ error }}</span
        >
    </div>
</template>
