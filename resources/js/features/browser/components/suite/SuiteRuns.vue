<script setup lang="ts">
import {
    CircleCheck,
    CircleStop,
    CircleX,
    FlaskConical,
    History,
    Loader2,
} from '@lucide/vue';
import EmptyState from '@/components/common/EmptyState.vue';
import CheckRunView from '../../CheckRunView.vue';
import { took } from '../../time';
import { SPEEDS } from '../../types';
import type { CheckRun, Suite } from '../../types';

// A suite's runs: the one shown, and the ones before -- each said by when,
// at what speed, whether filmed, who started it, and how many checks passed.

defineProps<{
    suite: Suite;
    // The run shown, and how many checks it does
    run: CheckRun | null;
    total: number;
}>();
const emit = defineEmits<{
    show: [url: string];
    stop: [];
    again: [ids: string[]];
}>();

const when = new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
});
</script>

<template>
    <div class="grid gap-4 p-3 sm:p-4 xl:grid-cols-[17rem_minmax(0,1fr)]">
        <!-- A try is shown, though never listed -->
        <EmptyState
            v-if="!suite.runs.length && !run"
            :icon="History"
            title="No runs yet"
            class="xl:col-span-2"
        >
            <p class="text-muted-foreground text-sm">
                Test it, or make a demo video, and how it went is kept here.
            </p>
        </EmptyState>
        <template v-else>
            <ul
                v-if="suite.runs.length"
                class="divide-y self-start overflow-hidden rounded-lg border"
                data-test="run-history"
            >
                <li v-for="past in suite.runs" :key="past.ref_id">
                    <button
                        type="button"
                        class="hover:bg-accent/50 flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm"
                        :class="{
                            'bg-accent': past.ref_id === run?.ref_id,
                        }"
                        data-test="run-row"
                        :data-run="past.ref_id"
                        :data-state="past.state"
                        @click="emit('show', past.url)"
                    >
                        <CircleCheck
                            v-if="past.state === 'passed'"
                            class="size-4 shrink-0 text-emerald-600"
                        />
                        <CircleX
                            v-else-if="past.state === 'failed'"
                            class="size-4 shrink-0 text-red-600"
                        />
                        <CircleStop
                            v-else-if="past.state === 'stopped'"
                            class="text-muted-foreground size-4 shrink-0"
                        />
                        <Loader2
                            v-else
                            class="size-4 shrink-0 animate-spin text-sky-600"
                        />
                        <span class="min-w-0 flex-1">
                            <span class="block truncate">{{
                                when.format(new Date(past.created_at))
                            }}</span>
                            <span
                                class="text-muted-foreground block truncate text-xs"
                                >{{ SPEEDS[past.speed].label
                                }}{{ past.record ? ' · filmed' : ''
                                }}{{
                                    past.started_by === 'timetable'
                                        ? ' · by itself'
                                        : past.started_by === 'workflow'
                                          ? ' · from a workflow'
                                          : ''
                                }}</span
                            >
                        </span>
                        <span
                            v-if="past.total"
                            class="text-muted-foreground shrink-0 text-right text-xs tabular-nums"
                        >
                            {{ past.passed }}/{{ past.total }}
                            <span v-if="past.took" class="block">{{
                                took(past.took)
                            }}</span>
                        </span>
                    </button>
                </li>
            </ul>
            <div
                v-if="run"
                class="min-w-0"
                :class="{ 'xl:col-span-2': !suite.runs.length }"
            >
                <p
                    v-if="run.trial"
                    class="text-muted-foreground mb-2 flex items-center gap-1.5 text-xs"
                    data-test="run-trial"
                >
                    <FlaskConical class="size-3.5 shrink-0" />
                    Only a try: kept nowhere, and gone an hour after it ends.
                </p>
                <CheckRunView
                    :run="run"
                    :total="total"
                    @stop="emit('stop')"
                    @again="(ids) => emit('again', ids)"
                />
            </div>
        </template>
    </div>
</template>
