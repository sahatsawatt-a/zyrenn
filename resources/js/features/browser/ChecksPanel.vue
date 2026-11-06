<script setup lang="ts">
import { History, ListChecks, Settings2 } from '@lucide/vue';
import { computed, ref } from 'vue';
import { toast } from 'vue-sonner';
import DeleteDialog from '@/components/common/DeleteDialog.vue';
import NameDialog from '@/components/common/NameDialog.vue';
import SegmentTabs from '@/components/common/SegmentTabs.vue';
import SuiteChecks from './components/suite/SuiteChecks.vue';
import SuiteHeader from './components/suite/SuiteHeader.vue';
import SuiteList from './components/suite/SuiteList.vue';
import SuiteRuns from './components/suite/SuiteRuns.vue';
import { useSuiteRuns } from './composables/useSuiteRuns';
import { useSuiteSave } from './composables/useSuiteSave';
import { ask } from './http';
import RunOptionsDialog from './RunOptionsDialog.vue';
import SuiteSettings from './SuiteSettings.vue';
import SuiteVersions from './SuiteVersions.vue';
import type { Limits, Pace, Speed, Suite, SuiteSummary } from './types';

// Browser checks, kept as suites -- a customer's site, say, in that customer's
// project -- each check a few steps done in a real browser on the server. A
// suite is shown as how it is doing (its last runs, how long they take, when
// it next runs by itself), then its checks, its runs and its settings, each a
// tab of its own. Run quick to test the site, or slowed with a pointer,
// captions and a film to show it; pictures and films can go to the Drive.

const props = defineProps<{
    suites: SuiteSummary[];
    spaces: { label: string; url: string; current: boolean }[];
    space: string | null;
    canChange: boolean;
    newSuite: string;
    speeds: Record<Exclude<Speed, 'custom'>, Pace>;
    limits: Limits;
    // Whether checks can be done on the server's Android devices, by them
    devices?: boolean;
}>();

// ------------------------------------------------------------ Which suite
const summaries = ref(props.suites);
const suite = ref<Suite | null>(null);
const tab = ref<'checks' | 'runs' | 'settings'>('checks');
// Its checks opened, by their ids
const openChecks = ref<Set<string>>(new Set());

const { status, saveNow, changed } = useSuiteSave(suite, summaries);
const {
    run,
    starting,
    going,
    showRun,
    stopRun,
    runAs,
    runAgain,
    start,
    runTotal,
} = useSuiteRuns({
    suite,
    summaries,
    tab,
    saveNow,
    speeds: () => props.speeds,
});

// The last suite chosen wins, and its tab is set when it is chosen: a slow
// load must not take back a tab moved to meanwhile
let choosing = 0;

async function choose(summary: SuiteSummary, runRef: string | null = null) {
    const mine = ++choosing;
    tab.value = 'checks';
    await saveNow();
    const chosen = await ask<Suite>({ url: summary.url, method: 'get' });

    if (mine !== choosing) {
        return;
    }

    suite.value = chosen;
    suite.value.latest ??= {};
    openChecks.value = new Set();
    run.value = null;

    // A run asked for by the page's address (a ticket's "see the run")
    const asked = runRef
        ? suite.value.runs.find((one) => one.ref_id === runRef)
        : undefined;

    if (asked) {
        tab.value = 'runs';
    }

    const shown = asked ?? suite.value.runs[0];

    if (shown) {
        await showRun(shown.url);
    }
}

const naming = ref(false);

async function make(title: string) {
    naming.value = false;

    try {
        const made = await ask<Suite>(
            { url: props.newSuite, method: 'post' },
            { title },
        );
        made.latest ??= {};
        summaries.value.unshift({
            ref_id: made.ref_id,
            title: made.title,
            checks: made.checks.length,
            last: null,
            recent: [],
            url: made.urls.update,
        });
        suite.value = made;
        openChecks.value = new Set();
        run.value = null;
        tab.value = 'checks';
    } catch (problem) {
        toast.error((problem as Error).message);
    }
}

const deleting = ref(false);

async function remove() {
    if (!suite.value) {
        return;
    }

    deleting.value = false;
    const gone = suite.value.ref_id;
    await ask({ url: suite.value.urls.update, method: 'delete' });
    summaries.value = summaries.value.filter((one) => one.ref_id !== gone);
    suite.value = null;
    run.value = null;

    if (summaries.value[0]) {
        await choose(summaries.value[0]);
    }
}

// Its earlier versions, and one put back: the suite as it now is
const versionsOpen = ref(false);
const restored = (back: Suite) => {
    suite.value = back;
};
const optionsOpen = ref(false);

const TABS = computed(() => [
    {
        value: 'checks' as const,
        label: 'Checks',
        icon: ListChecks,
        count: suite.value?.checks.length,
        test: 'tab-checks',
    },
    {
        value: 'runs' as const,
        label: 'Runs',
        icon: History,
        count: suite.value?.runs.length,
        test: 'tab-runs',
    },
    {
        value: 'settings' as const,
        label: 'Settings',
        icon: Settings2,
        test: 'tab-settings',
    },
]);

// The page's address may name the suite, and a run of it, to open at
const linked = new URL(window.location.href).searchParams;
const opening =
    summaries.value.find((one) => one.ref_id === linked.get('suite')) ??
    summaries.value[0];

if (opening) {
    void choose(opening, linked.get('run'));
}
</script>

<template>
    <div class="space-y-4">
        <!-- Where suites are kept -->
        <div class="flex flex-wrap items-center gap-2 text-sm">
            <!-- Whose they are, as the sidebar's switcher chose: changed there -->
            <span class="text-muted-foreground" data-test="checks-space"
                >Kept in
                <span class="text-foreground font-medium">{{
                    spaces.find((one) => one.current)?.label
                }}</span></span
            >
            <span v-if="space" class="text-muted-foreground text-xs"
                >Pictures and films go to this project's Drive.</span
            >
            <span
                v-if="!canChange"
                class="text-muted-foreground text-xs"
                data-test="checks-readonly"
                >You can look, but only the project's owners and editors can
                change or run these.</span
            >
        </div>

        <div class="grid gap-4 lg:grid-cols-[16rem_minmax(0,1fr)]">
            <!-- The suites -->
            <SuiteList
                :summaries="summaries"
                :current="suite?.ref_id"
                :can-change="canChange"
                @choose="choose"
                @new="naming = true"
            />

            <!-- One suite -->
            <section
                v-if="suite"
                class="bg-card min-w-0 rounded-xl border"
                data-test="suite"
            >
                <!-- What it is, how it is doing, and running it -->
                <SuiteHeader
                    :suite="suite"
                    :can-change="canChange"
                    :status="status"
                    :starting="starting"
                    :going="going"
                    :run="run"
                    @change="changed"
                    @run="runAs"
                    @options="optionsOpen = true"
                    @settings="tab = 'settings'"
                    @versions="versionsOpen = true"
                    @delete="deleting = true"
                />

                <div class="border-b px-3 py-2 sm:px-4">
                    <SegmentTabs
                        v-model="tab"
                        :options="TABS"
                        label="Parts of the suite"
                    />
                </div>

                <!-- Its checks -->
                <SuiteChecks
                    v-show="tab === 'checks'"
                    v-model:opened="openChecks"
                    :suite="suite"
                    :can-change="canChange"
                    :limits="limits"
                    :devices="devices"
                    :busy="!!starting || going"
                    @change="changed"
                    @run="runAs"
                    @built="tab = 'checks'"
                />

                <!-- Its runs: the one shown, and the ones before -->
                <SuiteRuns
                    v-show="tab === 'runs'"
                    :suite="suite"
                    :run="run"
                    :total="runTotal"
                    @show="showRun"
                    @stop="stopRun"
                    @again="runAgain"
                />

                <!-- How it goes on by itself -->
                <div v-show="tab === 'settings'" class="p-3 sm:p-4">
                    <SuiteSettings
                        :suite="suite"
                        :can-change="canChange"
                        :limits="limits"
                    />
                </div>
            </section>
        </div>

        <SuiteVersions
            v-if="suite"
            v-model:open="versionsOpen"
            :suite="suite"
            :can-change="canChange"
            @restored="restored"
        />
        <RunOptionsDialog
            v-if="suite"
            v-model:open="optionsOpen"
            :checks="suite.checks"
            :speeds="speeds"
            :folder="suite.title"
            @start="start('custom', $event)"
        />
        <NameDialog
            v-model:open="naming"
            title="A new suite"
            submit-label="Make it"
            @submit="make"
        />
        <DeleteDialog
            v-if="suite"
            v-model:open="deleting"
            :name="suite.title"
            description="Its checks and runs go with it. Pictures and films already in the Drive stay there."
            @confirm="remove"
        />
    </div>
</template>
