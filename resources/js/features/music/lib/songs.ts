import { socketHeaders } from '@/lib/live';
import { xsrfToken } from '@/lib/utils';
import * as songRoutes from '@/routes/songs';
import type { SongContent } from './song';

// A song as the server keeps it, and the call that keeps it.

/** What a save was refused for: someone saved a newer copy first. */
export class StaleSong extends Error {
    constructor(
        message: string,
        public readonly current: {
            title: string;
            content: SongContent;
            revision: number;
            edited_by: string | null;
        },
    ) {
        super(message);
    }
}

export async function saveSong(
    ref: string,
    changes: { title?: string; content?: SongContent; revision?: number },
    keepalive = false,
): Promise<{ revision: number; updated_at: string; content: SongContent }> {
    const response = await fetch(songRoutes.update.url(ref), {
        method: 'PATCH',
        headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            'X-XSRF-TOKEN': xsrfToken(),
            // A song's save isn't told back to the page that made it
            ...socketHeaders(),
        },
        credentials: 'same-origin',
        body: JSON.stringify(changes),
        // A save sent as the page closes still reaches the server
        keepalive,
    });
    const answer = await response.json().catch(() => null);

    if (response.status === 409 && answer?.song) {
        throw new StaleSong(answer.message, answer.song);
    }

    if (!response.ok) {
        throw new Error(
            answer?.message ?? `The server answered ${response.status}`,
        );
    }

    return answer;
}
