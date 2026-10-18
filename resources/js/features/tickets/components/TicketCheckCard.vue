<script setup lang="ts">
import { Link } from '@inertiajs/vue3';
import {
    CircleCheck,
    CircleX,
    Clapperboard,
    ExternalLink,
    LoaderCircle,
    Play,
} from '@lucide/vue';
import InputError from '@/components/common/InputError.vue';
import Tip from '@/components/common/Tip.vue';
import { Button } from '@/components/ui/button';
import type { Ticket } from '@/features/tickets/tickets';
import { useTicketReplay } from '@/features/tickets/useTicketReplay';
import { formatRelativeTime } from '@/lib/utils';

// A bug's browser check at a glance: which it is, how its last run went --
// still happening, or no longer -- with its film, and Run again.
const props = defineProps<{
    ticket: Ticket;
    canChange: boolean;
    // Its name over it, where nothing else says which check it is
    named?: boolean;
}>();

const { filed, run, going, starting, runError, runIt, watchFilm } =
    useTicketReplay(() => props.ticket);

defineExpose({ runIt, going, starting });
</script>

<template>
    <div
        v-if="filed"
        class="bg-background flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border px-3 py-2"
        data-test="ticket-replay"
    >
        <p
            v-if="named"
            class="w-full min-w-0 truncate text-[13px] font-medium"
            :title="filed.title"
        >
            {{ filed.title }}
        </p>
        <span
            v-if="going"
            class="text-muted-foreground inline-flex items-center gap-1.5 text-sm"
            data-test="ticket-replay-state"
        >
            <LoaderCircle class="size-4 animate-spin" />
            {{ run?.state === 'waiting' ? 'Waiting to run…' : 'Running…' }}
        </span>
        <span
            v-else-if="run?.ok === false"
            class="inline-flex items-center gap-1.5 text-sm font-medium text-rose-600 dark:text-rose-400"
            data-test="ticket-replay-state"
        >
            <CircleX class="size-4" /> Still happens
        </span>
        <span
            v-else-if="run?.ok"
            class="inline-flex items-center gap-1.5 text-sm font-medium text-emerald-600 dark:text-emerald-400"
            data-test="ticket-replay-state"
        >
            <CircleCheck class="size-4" /> No longer happens
        </span>
        <span
            v-else
            class="text-muted-foreground text-sm"
            data-test="ticket-replay-state"
        >
            {{ run ? 'Stopped before it got there' : 'Not run yet' }}
        </span>
        <span v-if="run && !going" class="text-muted-foreground text-xs">{{
            formatRelativeTime(run.at)
        }}</span>

        <span class="flex-1" />

        <Tip v-if="run?.video && !going" text="Watch the film of this run">
            <Button
                type="button"
                variant="ghost"
                size="sm"
                data-test="ticket-replay-film"
                @click="watchFilm"
            >
                <Clapperboard /> Film
            </Button>
        </Tip>
        <Tip v-if="run" text="See the run in Browser checks">
            <Button as-child variant="ghost" size="icon-sm">
                <Link
                    :href="run.page"
                    aria-label="See the run in Browser checks"
                    data-test="ticket-replay-run"
                >
                    <ExternalLink />
                </Link>
            </Button>
        </Tip>
        <Button
            v-if="canChange"
            type="button"
            size="sm"
            variant="outline"
            :disabled="going || starting"
            data-test="ticket-replay-start"
            @click="runIt"
        >
            <Play /> {{ run ? 'Run again' : 'Run it' }}
        </Button>
        <p
            v-if="run?.verdict && run.ok === false"
            class="text-muted-foreground w-full text-xs break-words"
            data-test="ticket-replay-verdict"
        >
            {{ run.verdict }}
        </p>
        <InputError :message="runError" class="w-full" />
    </div>
    <p
        v-else-if="ticket.check?.gone"
        class="text-muted-foreground text-sm"
        data-test="ticket-replay-gone"
    >
        The check it named has been deleted.
    </p>
</template>
