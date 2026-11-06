import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ref } from 'vue';
import type { Run } from '@/features/workflow/types';
import { useWorkflowRuns } from './useWorkflowRuns';

vi.mock('@/lib/utils', () => ({ xsrfToken: () => 'token' }));

const answer = (body: unknown) =>
    Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));

const started = {
    ref_id: 'r1',
    status: 'queued',
    steps: [
        { node_id: 'start', status: 'queued', handle: null },
        { node_id: 'ask', status: 'pending', handle: null },
    ],
} as unknown as Run;

describe('useWorkflowRuns', () => {
    let startAnswered: (response: Response) => void;

    beforeEach(() => {
        vi.useFakeTimers();
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        vi.stubGlobal(
            'fetch',
            vi.fn((url: string, init?: RequestInit) =>
                init?.method === 'POST'
                    ? new Promise<Response>((resolve) => {
                          startAnswered = resolve;
                      })
                    : answer({ runs: [] }),
            ),
        );
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('keeps what the socket said of a run before its start answered', async () => {
        const runs = useWorkflowRuns('wf', ref(true));
        const starting = runs.start(1);

        // A quick worker: the first step done and the AI step writing
        // before the page knows which run it started
        runs.heard({
            run: 'r1',
            status: 'running',
            seq: 5,
            steps: [
                { node_id: 'start', status: 'succeeded', handle: 'out' },
                { node_id: 'ask', status: 'running', handle: null },
            ],
        });
        runs.heardText({
            run: 'r1',
            node_id: 'ask',
            attempt: 1,
            at: 0,
            text: 'one',
        });

        startAnswered(
            new Response(JSON.stringify({ run: started }), { status: 200 }),
        );
        expect(await starting).toBeNull();

        expect(runs.run.value?.status).toBe('running');
        expect(
            runs.run.value?.steps.find((step) => step.node_id === 'ask')
                ?.status,
        ).toBe('running');
        expect(runs.writing.value.ask).toEqual({
            attempt: 1,
            text: 'one',
            gap: false,
        });
    });

    it('passes over what is said of other runs, and starts a new run with nothing written', async () => {
        const runs = useWorkflowRuns('wf', ref(true));
        runs.writing.value = { ask: { attempt: 1, text: 'old', gap: false } };
        const starting = runs.start(1);

        runs.heardText({
            run: 'other',
            node_id: 'ask',
            attempt: 1,
            at: 3,
            text: ' words',
        });

        startAnswered(
            new Response(JSON.stringify({ run: started }), { status: 200 }),
        );
        await starting;

        expect(runs.writing.value).toEqual({});
        expect(runs.run.value?.status).toBe('queued');
    });
});
