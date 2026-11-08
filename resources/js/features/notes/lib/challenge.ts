import { readFence, writeFence } from '@/features/notes/lib/links';
import type { Challenge } from '@/features/robots/challenge';
import { CHALLENGES } from '@/features/robots/challenges';

// A robot challenge in a note (#165): a ```challenge fence of "key: value"
// lines -- which challenge ("from: stop") and what of it a lesson changes:
// its title, its task, its seconds, how near a stop must be ("within: 3").

export const CHALLENGE_LANGUAGE = 'challenge';

export type ChallengeFence = {
    from: string;
    title: string;
    task: string;
    seconds: number | null;
    within: number | null;
};

const number = (said: string | undefined, low: number, high: number) => {
    const value = Number(said);

    return said?.trim() && Number.isFinite(value)
        ? Math.max(low, Math.min(high, value))
        : null;
};

export const readChallengeFence = (source: string): ChallengeFence | null => {
    const values = readFence(source);
    const from = values.from?.trim() ?? '';

    return CHALLENGES.some((each) => each.key === from)
        ? {
              from,
              title: values.title?.trim() ?? '',
              task: values.task?.trim() ?? '',
              seconds: number(values.seconds, 5, 300),
              within: number(values.within, 1, 50),
          }
        : null;
};

export const writeChallengeFence = (fence: Partial<ChallengeFence>) =>
    writeFence({
        from: fence.from ?? '',
        title: fence.title || null,
        task: fence.task || null,
        seconds: fence.seconds ?? null,
        within: fence.within ?? null,
    });

/** The challenge a fence says: its built-in one, with what the lesson changed. */
export function challengeOf(fence: ChallengeFence): Challenge {
    const base = CHALLENGES.find((each) => each.key === fence.from)!;

    return {
        ...base,
        title: fence.title || base.title,
        task: fence.task || base.task,
        seconds: fence.seconds ?? base.seconds,
        goal:
            base.goal.kind === 'stop' && fence.within !== null
                ? { ...base.goal, within: fence.within }
                : base.goal,
    };
}
