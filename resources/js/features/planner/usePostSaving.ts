// A post saved as it is changed: what changed is gathered for a moment, then
// sent; one save at a time for each post, the next gathering while it goes.
// What the server answers is taken for what only it decides -- the status
// (a change after approval makes it a draft again) and when it was saved --
// never the words, which may have gone on being typed meanwhile. "saving"
// counts the posts with a change not yet kept, from the first key pressed.
import { computed, reactive } from 'vue';
import { toast } from 'vue-sonner';
import { savePost } from './api';
import type { Platform, Post, PostChanges } from './planner';

const WAIT_MS = 600;

export function usePostSaving(project: string) {
    // Posts with a change waiting or on its way
    const unsaved = reactive(new Set<string>());
    const saving = computed(() => unsaved.size);
    const pending = new Map<string, PostChanges>();
    const timers = new Map<string, ReturnType<typeof setTimeout>>();
    const going = new Map<string, Promise<void>>();

    const merge = (into: PostChanges, more: PostChanges): PostChanges => {
        const versions = { ...into.versions };

        for (const [platform, version] of Object.entries(more.versions ?? {})) {
            versions[platform as Platform] = {
                ...versions[platform as Platform],
                ...version,
            };
        }

        return {
            ...into,
            ...more,
            ...(more.versions || into.versions ? { versions } : {}),
        };
    };

    async function flush(post: Post) {
        timers.delete(post.ref_id);
        await going.get(post.ref_id);

        const changes = pending.get(post.ref_id);
        pending.delete(post.ref_id);

        if (!changes) {
            return;
        }

        const sent = savePost(project, post.ref_id, changes)
            .then(({ post: kept }) => {
                post.status = kept.status;
                post.updated_at = kept.updated_at;
            })
            .catch((error: Error) => {
                toast.error(error.message);
            })
            .finally(() => {
                // Kept, unless more came in while it went
                if (!pending.has(post.ref_id)) {
                    unsaved.delete(post.ref_id);
                }
            });
        going.set(post.ref_id, sent);
        await sent;
    }

    /** Remember a change to a post, and save it a moment later. */
    function change(post: Post, changes: PostChanges) {
        unsaved.add(post.ref_id);
        pending.set(
            post.ref_id,
            merge(pending.get(post.ref_id) ?? {}, changes),
        );
        clearTimeout(timers.get(post.ref_id));
        timers.set(
            post.ref_id,
            setTimeout(() => void flush(post), WAIT_MS),
        );
    }

    /** Send what is waiting now: before a post is moved along, or left. */
    async function now(post: Post) {
        clearTimeout(timers.get(post.ref_id));
        await flush(post);
    }

    return { saving, change, now };
}
