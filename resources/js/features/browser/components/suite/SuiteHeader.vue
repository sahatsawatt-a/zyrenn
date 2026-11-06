<script setup lang="ts">
import {
    Clapperboard,
    EllipsisVertical,
    Film,
    FolderOpen,
    History,
    Loader2,
    Play,
    Settings2,
    SlidersHorizontal,
    Trash2,
} from '@lucide/vue';
import { Link } from '@inertiajs/vue3';
import { computed } from 'vue';
import Tip from '@/components/common/Tip.vue';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { SaveStatus } from '../../composables/useSuiteSave';
import RunBars from '../../RunBars.vue';
import { ago, took } from '../../time';
import type { CheckRun, RunState, Suite } from '../../types';

// A suite's head: its name (changed in place) and how it stands, running it
// -- a quick test, a demo video, or with options -- and the rest for it;
// then how it is doing at a glance: its health, its last run and its next.

const props = defineProps<{
    suite: Suite;
    canChange: boolean;
    status: SaveStatus;
    // A run being asked for, of which kind; and the run shown, while it goes
    starting: 'test' | 'demo' | 'custom' | null;
    going: boolean;
    run: CheckRun | null;
}>();
const emit = defineEmits<{
    change: [];
    run: [kind: 'test' | 'demo', only: string | null, oneFilm: boolean];
    options: [];
    settings: [];
    versions: [];
    delete: [];
}>();

const STATUS = {
    saved: 'Saved',
    saving: 'Saving…',
    unsaved: 'Not saved yet',
    error: "Couldn't save",
};

// ------------------------------------------------------------ How it is doing
const recent = computed<RunState[]>(() =>
    [...props.suite.runs].reverse().map((one) => one.state),
);
const finished = computed(() =>
    props.suite.runs.filter((one) => ['passed', 'failed'].includes(one.state)),
);
// Of its last runs, how many passed
const health = computed(() =>
    finished.value.length
        ? Math.round(
              (finished.value.filter((one) => one.state === 'passed').length /
                  finished.value.length) *
                  100,
          )
        : null,
);
const lastRun = computed(() => props.suite.runs[0] ?? null);
const standing = computed(() => {
    const last = finished.value[0]?.state;

    if (props.going) {
        return {
            label: 'Running',
            tone: 'bg-sky-500/10 text-sky-700 dark:text-sky-300',
        };
    }

    return last === 'passed'
        ? {
              label: 'Passing',
              tone: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
          }
        : last === 'failed'
          ? {
                label: 'Failing',
                tone: 'bg-red-500/10 text-red-700 dark:text-red-300',
            }
          : { label: 'Not run yet', tone: 'bg-muted text-muted-foreground' };
});
const EVERY_SAID = {
    off: 'Only when asked',
    quarter: 'Every 15 minutes',
    hour: 'Every hour',
    day: 'Every day',
    weekdays: 'On weekdays',
};
const nextRun = computed(() =>
    props.suite.next_run_at
        ? new Intl.DateTimeFormat(undefined, {
              weekday: 'short',
              hour: 'numeric',
              minute: '2-digit',
          }).format(new Date(props.suite.next_run_at))
        : null,
);
</script>

<template>
    <header class="space-y-3 border-b p-3 sm:p-4">
        <div class="flex flex-wrap items-start gap-3">
            <div class="min-w-0 flex-1 basis-60">
                <div class="flex items-center gap-2">
                    <input
                        v-model="suite.title"
                        :readonly="!canChange"
                        aria-label="The suite's name"
                        class="hover:bg-muted/60 focus:bg-muted/60 -mx-1.5 min-w-0 flex-1 rounded-md bg-transparent px-1.5 py-0.5 text-lg font-semibold tracking-tight outline-none"
                        data-test="suite-title"
                        @input="emit('change')"
                    />
                    <span
                        class="shrink-0 rounded-full px-2 py-0.5 text-xs font-medium"
                        :class="standing.tone"
                        data-test="suite-standing"
                        >{{ standing.label }}</span
                    >
                </div>
                <p class="text-muted-foreground mt-0.5 text-xs">
                    {{ suite.checks.length }}
                    {{ suite.checks.length === 1 ? 'check' : 'checks' }}
                    · {{ EVERY_SAID[suite.settings.every] }} ·
                    <span
                        :class="{
                            'text-destructive': status === 'error',
                        }"
                        data-test="suite-status"
                        >{{ STATUS[status] }}</span
                    >
                </p>
            </div>

            <div
                v-if="canChange"
                class="flex w-full items-center gap-2 sm:w-auto"
            >
                <Tip
                    text="Every check, as fast as the browser goes. A picture where one fails."
                >
                    <Button
                        class="flex-1 sm:flex-none"
                        :disabled="!!starting || going || !suite.checks.length"
                        data-test="run-test"
                        @click="emit('run', 'test', null, false)"
                    >
                        <Loader2
                            v-if="
                                starting === 'test' ||
                                (going && run?.settings.speed === 'quick')
                            "
                            class="animate-spin"
                        />
                        <Play v-else />
                        Test it
                    </Button>
                </Tip>
                <Tip
                    text="The pointer glides and types, each step captioned. A film of each check goes to the Drive."
                >
                    <Button
                        variant="outline"
                        class="flex-1 sm:flex-none"
                        :disabled="!!starting || going || !suite.checks.length"
                        data-test="run-demo"
                        @click="emit('run', 'demo', null, false)"
                    >
                        <Loader2
                            v-if="
                                starting === 'demo' ||
                                (going && run?.settings.speed !== 'quick')
                            "
                            class="animate-spin"
                        />
                        <Clapperboard v-else />
                        Demo video
                    </Button>
                </Tip>
                <!-- Where its films and pictures are kept -->
                <Tip
                    v-if="suite.folder"
                    text="Open its folder in the Drive: every run's films and pictures"
                >
                    <Button variant="ghost" size="icon" as-child>
                        <Link
                            :href="suite.folder"
                            aria-label="Open its folder in the Drive"
                            data-test="suite-folder"
                        >
                            <FolderOpen />
                        </Link>
                    </Button>
                </Tip>
                <Tip text="More for this suite">
                    <span class="inline-flex">
                        <DropdownMenu>
                            <DropdownMenuTrigger as-child>
                                <Button
                                    variant="ghost"
                                    size="icon"
                                    aria-label="More for this suite"
                                    data-test="suite-menu"
                                >
                                    <EllipsisVertical />
                                </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                                <DropdownMenuItem
                                    :disabled="
                                        !!starting ||
                                        going ||
                                        !suite.checks.length
                                    "
                                    data-test="run-more"
                                    @select="emit('options')"
                                    ><SlidersHorizontal /> Run with
                                    options…</DropdownMenuItem
                                >
                                <DropdownMenuItem
                                    v-if="suite.checks.length > 1"
                                    :disabled="!!starting || going"
                                    title="Every check one after another in one browser -- what one leaves, the next finds -- as one demo video"
                                    data-test="run-one-film"
                                    @select="emit('run', 'demo', null, true)"
                                    ><Film /> Demo video, all in one
                                    film</DropdownMenuItem
                                >
                                <DropdownMenuItem @select="emit('settings')"
                                    ><Settings2 /> Settings</DropdownMenuItem
                                >
                                <DropdownMenuItem
                                    data-test="suite-versions"
                                    @select="emit('versions')"
                                    ><History /> Earlier
                                    versions</DropdownMenuItem
                                >
                                <DropdownMenuSeparator />
                                <DropdownMenuItem
                                    variant="destructive"
                                    data-test="suite-delete"
                                    @select="emit('delete')"
                                    ><Trash2 /> Delete the
                                    suite</DropdownMenuItem
                                >
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </span>
                </Tip>
            </div>
        </div>

        <!-- At a glance -->
        <div
            class="grid grid-cols-2 gap-2 sm:grid-cols-3"
            data-test="suite-glance"
        >
            <div class="bg-muted/40 rounded-lg px-3 py-2">
                <span class="text-muted-foreground block text-[11px]"
                    >Health</span
                >
                <div class="flex items-end justify-between gap-2">
                    <span
                        class="text-base font-semibold tabular-nums sm:text-lg"
                        >{{ health === null ? '—' : `${health}%` }}</span
                    >
                    <RunBars :states="recent" :places="10" tall />
                </div>
            </div>
            <div class="bg-muted/40 rounded-lg px-3 py-2">
                <span class="text-muted-foreground block text-[11px]"
                    >Last run</span
                >
                <span class="block text-base font-semibold sm:text-lg">{{
                    lastRun ? ago(lastRun.created_at) : '—'
                }}</span>
                <span
                    v-if="lastRun?.took"
                    class="text-muted-foreground text-xs tabular-nums"
                    >took {{ took(lastRun.took) }}</span
                >
            </div>
            <div
                class="bg-muted/40 col-span-2 rounded-lg px-3 py-2 sm:col-span-1"
            >
                <span class="text-muted-foreground block text-[11px]"
                    >Next run</span
                >
                <span class="block text-base font-semibold sm:text-lg">{{
                    nextRun ?? 'When asked'
                }}</span>
                <button
                    v-if="canChange"
                    type="button"
                    class="text-muted-foreground hover:text-foreground text-xs underline-offset-2 hover:underline"
                    @click="emit('settings')"
                >
                    {{
                        suite.settings.every === 'off'
                            ? 'Set a timetable'
                            : 'Change'
                    }}
                </button>
            </div>
        </div>
    </header>
</template>
