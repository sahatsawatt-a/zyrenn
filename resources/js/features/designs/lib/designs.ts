import { socketHeaders } from '@/lib/live';
import { owned } from '@/lib/projects';
import { xsrfToken } from '@/lib/utils';
import * as designRoutes from '@/routes/designs';
import * as projectDesignRoutes from '@/routes/projects/designs';
import type { Components } from '../engine/build';

// A design as the server keeps it, and the calls that keep it.

/** What a save was refused for: someone saved a newer copy first. */
export class StaleDesign extends Error {
    constructor(
        message: string,
        public readonly current: {
            title: string;
            source: string;
            revision: number;
            edited_by: string | null;
        },
    ) {
        super(message);
    }
}

const headers = () => ({
    'Content-Type': 'application/json',
    Accept: 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
    'X-XSRF-TOKEN': xsrfToken(),
    // A design's save isn't told back to the page that made it
    ...socketHeaders(),
});

export async function saveDesign(
    ref: string,
    changes: {
        title?: string;
        source?: string;
        preview?: string | null;
        revision?: number;
    },
    keepalive = false,
): Promise<{ revision: number; updated_at: string }> {
    const response = await fetch(designRoutes.update.url(ref), {
        method: 'PATCH',
        headers: headers(),
        credentials: 'same-origin',
        body: JSON.stringify(changes),
        // A save sent as the page closes still reaches the server
        keepalive,
    });
    const answer = await response.json().catch(() => null);

    if (response.status === 409 && answer?.design) {
        throw new StaleDesign(answer.message, answer.design);
    }

    if (!response.ok) {
        throw new Error(
            answer?.message ?? `The server answered ${response.status}`,
        );
    }

    return answer;
}

/** A design's text as it is now, to build it somewhere else (a note). */
export async function designSource(ref: string): Promise<{
    ref_id: string;
    title: string;
    source: string;
    revision: number;
    /** The designs it uses whole, and those inside them. */
    components: Components;
}> {
    const response = await fetch(designRoutes.source.url(ref), {
        headers: headers(),
        credentials: 'same-origin',
    });

    if (!response.ok) {
        throw new Error(
            response.status === 404 || response.status === 403
                ? 'This design is gone, or not yours to see.'
                : 'Couldn’t load this design.',
        );
    }

    return response.json();
}

export type DesignChoice = {
    ref_id: string;
    title: string;
    preview: string | null;
    updated_at: string;
};

/** The user's or the project's designs, newest first, to choose one from. */
export async function listDesigns(query = ''): Promise<DesignChoice[]> {
    const response = await fetch(
        owned(designRoutes.pick, projectDesignRoutes.pick).url({
            query: query ? { q: query } : {},
        }),
        { headers: headers(), credentials: 'same-origin' },
    );

    if (!response.ok) {
        throw new Error('Couldn’t load your designs.');
    }

    return (await response.json()).designs;
}

/** Whether designs open on their text for this person, kept on the server. */
export const keepCodeOpen = (open: boolean) =>
    fetch(designRoutes.code.url(), {
        method: 'PUT',
        headers: headers(),
        credentials: 'same-origin',
        body: JSON.stringify({ open }),
    }).then(() => undefined);
