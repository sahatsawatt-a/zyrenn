// The Planner page's calls (Planner\PostController): a post made, changed as
// it is typed in, moved along, published, or deleted. Each answers with the post as the
// server now has it.
import { socketHeaders } from '@/lib/live';
import { xsrfToken } from '@/lib/utils';
import * as posts from '@/routes/projects/planner/posts';
import type { Platform, Post, PostChanges, PostStatus } from './planner';

async function send<T>(
    url: string,
    method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    body?: unknown,
): Promise<T> {
    const response = await fetch(url, {
        method,
        headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            'X-XSRF-TOKEN': xsrfToken(),
            ...socketHeaders(),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
    });

    if (!response.ok) {
        const reason = await response.json().catch(() => null);
        const first = reason?.errors
            ? (Object.values(reason.errors)[0] as string[] | undefined)?.[0]
            : null;

        throw new Error(
            first ?? reason?.message ?? `It wasn't saved (${response.status}).`,
        );
    }

    return response.json();
}

export const makePost = (project: string, at: string | null) =>
    send<{ post: Post }>(posts.store.url(project), 'POST', { at });

export const savePost = (project: string, post: string, changes: PostChanges) =>
    send<{ post: Post }>(posts.update.url({ project, post }), 'PATCH', changes);

export const movePost = (project: string, post: string, status: PostStatus) =>
    send<{ post: Post }>(posts.status.url({ project, post }), 'PUT', {
        status,
    });

/** Out now, or tried again where it failed. */
export const publishPost = (project: string, post: string) =>
    send<{ post: Post }>(posts.publish.url({ project, post }), 'POST');

/** Each platform's version, written by one of the project's agents: nothing kept yet. */
export const writePost = (project: string, post: string, agent: string) =>
    send<{ versions: Partial<Record<Platform, string>>; agent: string }>(
        posts.write.url({ project, post }),
        'POST',
        { agent },
    );

export const deletePost = (project: string, post: string) =>
    send<{ deleted: boolean }>(posts.destroy.url({ project, post }), 'DELETE');
