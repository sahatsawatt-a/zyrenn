import { toast } from 'vue-sonner';
import { followSystemParts } from '@/features/designs/system/edited';
import { xsrfToken } from '@/lib/utils';
import type { RouteDefinition } from '@/wayfinder';

/**
 * A change to a part sent from the Parts page: kept for everyone, the page
 * follows the new version of what is changed (edited.ts). What went wrong
 * comes back as words -- the first the server gave -- or null when kept.
 */
export async function sendChange(
    route: RouteDefinition<'put' | 'delete'>,
    body: Record<string, unknown> | null,
    done: string,
): Promise<string | null> {
    try {
        const answer = await fetch(route.url, {
            method: route.method.toUpperCase(),
            headers: {
                Accept: 'application/json',
                'Content-Type': 'application/json',
                'X-XSRF-TOKEN': xsrfToken(),
            },
            body: body ? JSON.stringify(body) : null,
        });
        const got = await answer.json().catch(() => ({}));

        if (!answer.ok) {
            const first = Object.values(got.errors ?? {})[0] as
                | string[]
                | undefined;

            return first?.[0] ?? got.message ?? 'It wasn’t kept.';
        }

        followSystemParts(got.version);
        toast.success(done);

        return null;
    } catch {
        return 'It wasn’t kept: the app can’t be reached.';
    }
}
