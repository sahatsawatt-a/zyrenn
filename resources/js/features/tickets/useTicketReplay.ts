import { router, usePage } from '@inertiajs/vue3';
import { echoIsConfigured } from '@laravel/echo-vue';
import { useIntervalFn } from '@vueuse/core';
import { computed, ref } from 'vue';
import { usePresence } from '@/composables/usePresence';
import { useMediaViewer } from '@/composables/useMediaViewer';
import { ask } from '@/features/browser/http';
import type { Ticket, TicketReplayRun } from '@/features/tickets/tickets';
import { replay } from '@/routes/projects/tickets';

/**
 * A bug's browser check, run from its ticket: the check as filed, its last
 * run (followed until it ends, then the ticket read again for how it went),
 * starting it again, and its film.
 */
export function useTicketReplay(ticket: () => Ticket | null) {
    const page = usePage();
    const starting = ref(false);
    const runError = ref('');

    // The check as filed: only that one runs
    const filed = computed(() => {
        const check = ticket()?.check;

        return check && !check.gone ? check : null;
    });

    const run = computed<TicketReplayRun | null>(
        () => filed.value?.run ?? null,
    );
    const going = computed(
        () => !!run.value && ['waiting', 'running'].includes(run.value.state),
    );

    const runIt = () => {
        const one = ticket();

        if (!one) {
            return;
        }

        runError.value = '';
        router.post(
            replay([page.props.project!.ref_id, one.ref_id]).url,
            {},
            {
                preserveScroll: true,
                preserveState: true,
                only: ['tickets'],
                onStart: () => (starting.value = true),
                onFinish: () => (starting.value = false),
                onError: (problems) =>
                    (runError.value =
                        problems.check ?? Object.values(problems)[0]),
            },
        );
    };

    // Read again once it has ended: how it went comes with the ticket
    const settle = () => router.reload({ only: ['tickets'] });

    usePresence(
        () => (going.value && filed.value ? `checks.${filed.value.suite}` : ''),
        {
            'run.changed': (news: { run: string; state: string }) => {
                if (
                    news.run === run.value?.ref_id &&
                    !['waiting', 'running'].includes(news.state)
                ) {
                    settle();
                }
            },
        },
    );

    // Asked now and then all the same, in case a message went astray -- and
    // every moment where there is no socket to hear them on
    useIntervalFn(
        async () => {
            if (!going.value || !run.value) {
                return;
            }

            const now = await ask<{ state: string }>({
                url: run.value.url,
                method: 'get',
            }).catch(() => null);

            if (now && !['waiting', 'running'].includes(now.state)) {
                settle();
            }
        },
        () => (echoIsConfigured() ? 15_000 : 2000),
    );

    const viewer = useMediaViewer();

    const watchFilm = () => {
        const video = run.value?.video;

        if (video) {
            viewer.open([{ type: 'video', src: video.url, title: video.name }]);
        }
    };

    return { filed, run, going, starting, runError, runIt, watchFilm };
}
