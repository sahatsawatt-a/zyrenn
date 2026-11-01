<script setup lang="ts">
import { MonitorCheck, MousePointerClick, PencilLine } from '@lucide/vue';
import { ref } from 'vue';
import EmptyState from '@/components/common/EmptyState.vue';
import { Button } from '@/components/ui/button';
import {
    closeLive,
    stepLive,
} from '@/actions/App/Http/Controllers/Browser/BrowserCheckController';
import BuildDialog from '../../BuildDialog.vue';
import { ask } from '../../http';
import type { Step } from '../../steps';
import type {
    Check,
    Limits,
    LivePage,
    LiveStep,
    Size,
    Suite,
} from '../../types';
import CheckRow from './CheckRow.vue';

// A suite's checks, one under another, each opened to change it; and new
// ones, written step by step by hand or built by clicking through the page.

// The checks opened, by their ids
const openChecks = defineModel<Set<string>>('opened', { required: true });

const props = defineProps<{
    suite: Suite;
    canChange: boolean;
    limits: Limits;
    // Whether checks can be done on the server's Android devices
    devices?: boolean;
    // A run being asked for, or going: none is started meanwhile
    busy: boolean;
}>();
const emit = defineEmits<{
    change: [];
    run: [
        kind: 'test' | 'demo',
        only: string,
        oneFilm: boolean,
        trial: boolean,
    ];
    built: [];
}>();

const toggleCheck = (id: string) => {
    const next = new Set(openChecks.value);

    if (next.has(id)) {
        next.delete(id);
    } else {
        next.add(id);
    }

    openChecks.value = next;
};

const newId = () => Math.random().toString(36).slice(2, 10);

/** A check written step by step, by hand: it starts on a page to open. */
function addCheck() {
    const id = newId();
    props.suite.checks.push({
        id,
        title: 'New check',
        steps: [{ do: 'open', url: 'https://' }],
    });
    openChecks.value = new Set([...openChecks.value, id]);
    emit('change');
}

function copyCheck(at: number) {
    const check = props.suite.checks[at];
    const id = newId();
    props.suite.checks.splice(at + 1, 0, {
        ...check,
        id,
        title: `${check.title} (copy)`,
        steps: check.steps.map((step) => ({ ...step })),
    });
    openChecks.value = new Set([...openChecks.value, id]);
    emit('change');
}

function removeCheck(at: number) {
    props.suite.checks.splice(at, 1);
    emit('change');
}

// ------------------------------------------------------------ Built by clicking
// The check being built on, or null for a new one
const building = ref<Check | null>(null);
const buildOpen = ref(false);

function build(check: Check | null) {
    building.value = check;
    buildOpen.value = true;
}

function built(
    steps: Step[],
    title: string,
    size: Size,
    device: string | null,
) {
    if (building.value) {
        building.value.steps = steps;
        building.value.title ||= title;
        building.value.size = size;
    } else {
        const id = newId();
        props.suite.checks.push({
            id,
            title,
            size,
            steps,
            ...(device ? { device } : {}),
        });
        openChecks.value = new Set([...openChecks.value, id]);
    }

    emit('built');
    emit('change');
}

// A page kept open in the browser while a check is built on it, or a device held
const openPage = (steps: Step[], size: Size, device: string | null) =>
    ask<LivePage>(
        { url: props.suite.urls.live, method: 'post' },
        {
            title: building.value?.title ?? '',
            steps,
            size,
            ...(device ? { device } : {}),
        },
    );
const stepPage = (id: string, step: Step) =>
    ask<LiveStep>(stepLive(id), { step });
const closePage = (id: string) => ask(closeLive(id));
</script>

<template>
    <div class="space-y-3 p-3 sm:p-4">
        <EmptyState
            v-if="!suite.checks.length"
            :icon="MonitorCheck"
            title="No checks yet"
            data-test="checks-empty"
        >
            <p class="text-muted-foreground max-w-sm text-sm">
                Open the page and click through it the way a customer would:
                each click becomes a step.
            </p>
            <div
                v-if="canChange"
                class="mt-2 flex flex-wrap justify-center gap-2"
            >
                <Button data-test="check-build-new" @click="build(null)">
                    <MousePointerClick /> Build by clicking
                </Button>
                <Button
                    variant="outline"
                    data-test="check-add"
                    @click="addCheck"
                >
                    <PencilLine /> Write the steps
                </Button>
            </div>
        </EmptyState>

        <template v-else>
            <ul class="divide-y rounded-lg border">
                <CheckRow
                    v-for="(check, at) in suite.checks"
                    :key="check.id"
                    :check="check"
                    :suite="suite"
                    :can-change="canChange"
                    :limits="limits"
                    :devices="devices"
                    :open="openChecks.has(check.id)"
                    :busy="busy"
                    @toggle="toggleCheck(check.id)"
                    @build="build(check)"
                    @run="
                        (kind, trial) =>
                            emit('run', kind, check.id, false, trial)
                    "
                    @copy="copyCheck(at)"
                    @remove="removeCheck(at)"
                    @change="emit('change')"
                />
            </ul>
            <div v-if="canChange" class="flex flex-wrap items-center gap-2">
                <Button
                    variant="outline"
                    size="sm"
                    data-test="check-build-new"
                    @click="build(null)"
                >
                    <MousePointerClick /> Build a check by clicking
                </Button>
                <Button
                    variant="ghost"
                    size="sm"
                    data-test="check-add"
                    @click="addCheck"
                >
                    <PencilLine /> Write one
                </Button>
            </div>
        </template>

        <BuildDialog
            v-model:open="buildOpen"
            :title="building?.title ?? ''"
            :steps="building?.steps ?? []"
            :size="building?.size ?? 'desktop'"
            :device="building?.device ?? null"
            :devices="devices"
            :open-page="openPage"
            :step-page="stepPage"
            :close-page="closePage"
            @done="built"
        />
    </div>
</template>
