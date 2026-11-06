// A suite's runs: the one shown, starting one (a quick test, a film, or with
// options), stopping it, and following each of its runs as the suite's
// channel tells of them -- how each went is shown where the suite and its
// checks are listed too.

import { echoIsConfigured } from '@laravel/echo-vue';
import { useIntervalFn } from '@vueuse/core';
import { computed, ref, watch } from 'vue';
import type { Ref } from 'vue';
import { toast } from 'vue-sonner';
import { usePresence } from '@/composables/usePresence';
import { ask } from '../http';
import type {
    CheckRun,
    Pace,
    RunChoice,
    RunState,
    Speed,
    StartedBy,
    Suite,
    SuiteSummary,
} from '../types';

// What the suite's channel tells of each of its runs as it moves on --
// started here, in another tab, by its timetable, a workflow or an
// assistant. Each message is the whole of where a run stands, numbered, so
// one that arrives late is older and left be.
type RunHeard = {
    run: string;
    state: RunState;
    // Only a try: followed while it is shown, never listed
    trial: boolean;
    stop_asked: boolean;
    seq: number;
    speed: Speed;
    record: boolean;
    started_by: StartedBy;
    created_at: string;
    url: string;
    checks: { id: string; ok: boolean; done: number }[];
};

const ended = (state: RunState) => state !== 'waiting' && state !== 'running';

export function useSuiteRuns(options: {
    suite: Ref<Suite | null>;
    summaries: Ref<SuiteSummary[]>;
    tab: Ref<'checks' | 'runs' | 'settings'>;
    // Saved first, so a run does the checks as they are written
    saveNow: () => Promise<void>;
    // The pace of each speed, as the app sets them
    speeds: () => Record<Exclude<Speed, 'custom'>, Pace>;
}) {
    const { suite, summaries, tab, saveNow } = options;
    const run = ref<CheckRun | null>(null);

    // The first run to keep anything makes the suite a folder in the Drive: the
    // way there shows from then on, without the page asked again
    watch(
        () => run.value?.suite_folder,
        (folder) => {
            if (folder && suite.value && !suite.value.folder) {
                suite.value.folder = folder;
            }
        },
    );
    const starting = ref<'test' | 'demo' | 'custom' | null>(null);
    const going = computed(
        () => run.value?.state === 'waiting' || run.value?.state === 'running',
    );

    // Only the run asked for last is shown: a suite's last run, still on its way
    // when one is started, would otherwise land over the new one
    let showing = 0;

    async function showRun(url: string) {
        const mine = ++showing;
        const got = await ask<CheckRun>({ url, method: 'get' });

        if (mine === showing) {
            run.value = got;
        }
    }

    // Stopped part way: one waiting never starts, one going ends after the step
    // in hand -- and is followed on until it has
    async function stopRun() {
        if (!run.value) {
            return;
        }

        try {
            run.value = await ask<CheckRun>({
                url: run.value.stop,
                method: 'post',
            });
        } catch (problem) {
            toast.error((problem as Error).message);
        }
    }

    // Most runs are one of two: a quick test, or a film to show someone --
    // one for each check, or all of them one after another as one film
    function runAs(
        kind: 'test' | 'demo',
        only: string | null = null,
        oneFilm = false,
        // Only a try, while a check is being written: a quick test kept nowhere
        trial = false,
    ) {
        void start(kind, {
            speed: kind === 'test' ? 'quick' : 'steady',
            pace: options.speeds()[kind === 'test' ? 'quick' : 'steady'],
            captions: kind === 'demo',
            record: kind === 'demo',
            keep: kind === 'demo',
            checks: only ? [only] : [],
            one_film: oneFilm,
            trial,
        });
    }

    // Only the checks that failed, again: a quick test of just those
    function runAgain(ids: string[]) {
        if (!ids.length) {
            return;
        }

        void start('test', {
            speed: 'quick',
            pace: options.speeds().quick,
            captions: false,
            record: false,
            keep: false,
            checks: ids,
            one_film: false,
            trial: false,
        });
    }

    async function start(kind: 'test' | 'demo' | 'custom', choice: RunChoice) {
        if (!suite.value) {
            return;
        }

        starting.value = kind;
        showing++;
        await saveNow();

        try {
            run.value = await ask<CheckRun>(
                { url: suite.value.urls.runs, method: 'post' },
                choice,
            );
            const started = run.value;

            // (the channel may have told of it already); a try is never listed
            if (
                !started.trial &&
                !suite.value.runs.some((one) => one.ref_id === started.ref_id)
            ) {
                suite.value.runs.unshift({
                    ref_id: started.ref_id,
                    state: started.state,
                    speed: choice.speed,
                    record: choice.record,
                    started_by: 'person',
                    created_at: started.created_at,
                    url: started.url,
                });
            }
            tab.value = 'runs';
        } catch (problem) {
            toast.error((problem as Error).message);
        } finally {
            starting.value = null;
        }
    }

    // ---------------------------------------------------- Following runs
    // How a run went, shown where its checks and the suite are listed too --
    // once it has ended, from the whole of it
    const settled = new Set<string>();

    function settle(now: CheckRun) {
        const current = suite.value;

        // A try says nothing of how the suite stands
        if (!current || settled.has(now.ref_id) || now.trial) {
            return;
        }

        settled.add(now.ref_id);
        const listed = current.runs.find((one) => one.ref_id === now.ref_id);

        if (listed) {
            listed.state = now.state;
            listed.passed = now.results.filter((check) => check.ok).length;
            listed.total = now.results.length;
            listed.took =
                now.started_at && now.ended_at
                    ? new Date(now.ended_at).getTime() -
                      new Date(now.started_at).getTime()
                    : null;
        }

        for (const check of now.results) {
            // Not run, for a sign-in that failed: it says nothing of the check
            if (!check.not_run) {
                current.latest[check.id] = {
                    ok: check.ok,
                    took: check.took,
                    at: now.created_at,
                };
            }
        }

        const summary = summaries.value.find(
            (one) => one.ref_id === current.ref_id,
        );

        if (summary) {
            summary.last = now.state;
            summary.last_at = now.created_at;
            summary.recent = [...(summary.recent ?? []), now.state].slice(-10);
        }
    }

    /** The run shown, read whole again: its checks' steps and pictures. */
    async function follow() {
        if (!run.value) {
            return;
        }

        await showRun(run.value.url);

        if (run.value && ended(run.value.state)) {
            settle(run.value);
        }
    }

    const newest = new Map<string, number>();

    function heard(news: RunHeard) {
        const current = suite.value;

        if (!current || (newest.get(news.run) ?? 0) > news.seq) {
            return;
        }

        newest.set(news.run, news.seq);

        // A try is followed only while it is the run shown
        if (news.trial && run.value?.ref_id !== news.run) {
            return;
        }

        let listed = current.runs.find((one) => one.ref_id === news.run);

        if (!listed && !news.trial) {
            listed = {
                ref_id: news.run,
                state: news.state,
                speed: news.speed,
                record: news.record,
                started_by: news.started_by,
                created_at: news.created_at,
                url: news.url,
            };
            current.runs.unshift(listed);
        }

        if (listed) {
            listed.state = news.state;
        }

        // The run shown: where it stands at once, and its checks read again
        // only when one has more to show
        const shown = run.value;

        if (shown?.ref_id === news.run) {
            const more =
                news.checks.length !== shown.results.length ||
                news.checks.some(
                    (check, at) =>
                        check.done !== shown.results[at]?.steps.length ||
                        check.ok !== shown.results[at]?.ok,
                );

            shown.state = news.state;
            shown.stop_asked = news.stop_asked;

            if (more || ended(news.state)) {
                void follow();
            }

            return;
        }

        // Another of its runs, ended: read once, for how it went
        if (ended(news.state) && !settled.has(news.run)) {
            void ask<CheckRun>({ url: news.url, method: 'get' }).then(settle);
        }
    }

    usePresence(() => (suite.value ? `checks.${suite.value.ref_id}` : ''), {
        'run.changed': heard,
    });

    // Asked again now and then all the same, in case a message went astray --
    // and every moment where there is no socket to hear them on
    useIntervalFn(
        () => {
            if (going.value) {
                void follow();
            }
        },
        () => (echoIsConfigured() ? 30_000 : 1500),
    );

    const runTotal = computed(() =>
        run.value?.settings.checks.length
            ? run.value.settings.checks.length
            : (suite.value?.checks.length ?? 0),
    );

    return {
        run,
        starting,
        going,
        showRun,
        stopRun,
        runAs,
        runAgain,
        start,
        runTotal,
    };
}
