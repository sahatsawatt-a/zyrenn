import { router } from '@inertiajs/vue3';
import { useEventListener } from '@vueuse/core';
import { computed, ref, watch } from 'vue';
import { toast } from 'vue-sonner';
import { clicked, everything, kept, nothingChosen } from '@/lib/selection';
import type { Chosen } from '@/lib/selection';
import { owned } from '@/lib/projects';
import { xsrfToken } from '@/lib/utils';
import * as own from '@/routes/drive/selection';
import * as inProject from '@/routes/projects/drive/selection';

// Several files and folders of a Drive chosen at once (#138), and what can
// be done to them together: each is checked again on the server, which
// leaves out what can't be done and says so in its answer's message.

/** A file's or folder's key in the selection. */
export const fileKey = (ref: string) => `file:${ref}`;
export const folderKey = (ref: string) => `folder:${ref}`;

/** A dialog, sheet or menu is open, which has its own Escape. */
const overlaid = () =>
    !!document.querySelector(
        '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]',
    );

/** The keys, as the server takes them: files and folders by ref_id. */
export function asked(keys: readonly string[]) {
    return {
        files: keys
            .filter((key) => key.startsWith('file:'))
            .map((key) => key.slice(5)),
        folders: keys
            .filter((key) => key.startsWith('folder:'))
            .map((key) => key.slice(7)),
    };
}

export type Answer = {
    done: number;
    skipped: number;
    message: string;
    undo: string | null;
};

export const routes = {
    move: owned(own.move, inProject.move),
    trash: owned(own.trash, inProject.trash),
    restore: owned(own.restore, inProject.restore),
    forever: owned(own.forever, inProject.forever),
    undo: owned(own.undo, inProject.undo),
    zip: owned(own.zip, inProject.zip),
};

/** One of the selection's requests; a refusal is thrown with its words. */
export async function sendChosen<T = Answer>(
    url: string,
    body: Record<string, unknown>,
): Promise<T> {
    const response = await fetch(url, {
        method: 'POST',
        headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            'X-XSRF-TOKEN': xsrfToken(),
        },
        body: JSON.stringify(body),
    });
    const answer = await response.json().catch(() => ({}));

    if (!response.ok) {
        const first = Object.values(answer.errors ?? {})[0] as
            | string[]
            | undefined;

        throw new Error(
            first?.[0] ??
                answer.message ??
                (response.status === 429
                    ? 'Too many at once. Try again in a minute.'
                    : 'That didn’t work.'),
        );
    }

    return answer as T;
}

/**
 * What an action did, said once, with Undo when it can be: Undo puts all of
 * it back in one step. `after` is asked again once it is done or undone.
 */
export function said(answer: Answer, after: () => void) {
    const show = answer.done ? toast.success : toast.warning;

    show(answer.message, {
        duration: answer.undo ? 10000 : 6000,
        ...(answer.undo
            ? {
                  action: {
                      label: 'Undo',
                      onClick: () => void undoIt(answer.undo!, after),
                  },
              }
            : {}),
    });
}

async function undoIt(token: string, after: () => void) {
    try {
        const answer = await sendChosen<{ message: string }>(
            routes.undo.url(),
            { undo: token },
        );

        toast.success(answer.message);
    } catch (thrown) {
        toast.error((thrown as Error).message);
    } finally {
        after();
    }
}

/**
 * The selection on a page whose list shows `order` (keys from fileKey and
 * folderKey, as shown); it lets go of everything when `place` changes (a
 * folder opened, a search typed) and of what the list stops showing.
 */
export function useDriveSelection(options: {
    order: () => string[];
    place: () => string;
    // The page is busy with something else: a dialog, a menu
    held?: () => boolean;
}) {
    const chosen = ref<Chosen>(nothingChosen());
    const busy = ref(false);

    const keys = computed(() => chosen.value.keys);
    const count = computed(() => keys.value.length);
    const choosing = computed(() => count.value > 0);
    const all = computed(
        () => count.value > 0 && count.value === options.order().length,
    );

    const isChosen = (key: string) => keys.value.includes(key);

    const clear = () => (chosen.value = nothingChosen());
    const chooseAll = () => (chosen.value = everything(options.order()));

    watch(options.place, clear);
    watch(options.order, (order) => (chosen.value = kept(chosen.value, order)));

    /** The tick on a card: Shift takes the range from the last one. */
    const pick = (key: string, event?: MouseEvent) =>
        (chosen.value = clicked(
            chosen.value,
            options.order(),
            key,
            event?.shiftKey ?? false,
        ));

    /**
     * A click on a card itself: with Ctrl, Cmd or Shift, or while anything is
     * chosen, it chooses rather than opens. True when it did, so the card
     * leaves the click alone.
     */
    const cardClick = (key: string, event: MouseEvent) => {
        // A card's own menu still opens
        const menu = (event.target as HTMLElement | null)?.closest(
            '[aria-haspopup="menu"]',
        );

        if (
            menu ||
            !(
                event.ctrlKey ||
                event.metaKey ||
                event.shiftKey ||
                choosing.value
            )
        ) {
            return false;
        }

        event.preventDefault();
        event.stopPropagation();
        pick(key, event);

        return true;
    };

    // Ctrl or Cmd + A chooses everything shown; Escape lets go. Not while
    // typing, nor with a dialog or menu open, which have their own Escape.
    useEventListener(document, 'keydown', (event: KeyboardEvent) => {
        const target = event.target as HTMLElement | null;
        const typing =
            !!target &&
            (target.isContentEditable ||
                ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

        if (
            typing ||
            event.defaultPrevented ||
            overlaid() ||
            options.held?.()
        ) {
            return;
        }

        if (event.key === 'Escape' && choosing.value) {
            clear();
        } else if (
            (event.ctrlKey || event.metaKey) &&
            event.key.toLowerCase() === 'a' &&
            options.order().length
        ) {
            event.preventDefault();
            chooseAll();
        }
    });

    /** The list asked for again, after a change here or its undoing. */
    const listAgain = () =>
        router.reload({
            only: ['folder', 'breadcrumbs', 'folders', 'files', 'allFolders'],
        });

    async function act(url: string, body: Record<string, unknown> = {}) {
        busy.value = true;

        try {
            const answer = await sendChosen(url, {
                ...asked(keys.value),
                ...body,
            });

            said(answer, listAgain);
            clear();
            listAgain();
        } catch (thrown) {
            toast.error((thrown as Error).message);
        } finally {
            busy.value = false;
        }
    }

    const moveTo = (to: string | null) => act(routes.move.url(), { to });
    const trash = () => act(routes.trash.url());

    /** One zip of all of it, saved by the browser as it comes. */
    async function download() {
        busy.value = true;

        try {
            const answer = await sendChosen<{ url: string; count: number }>(
                routes.zip.url(),
                asked(keys.value),
            );

            toast.info(
                `Zipping ${answer.count === 1 ? '1 item' : `${answer.count} items`}: it downloads when it is ready.`,
            );
            window.location.assign(answer.url);
        } catch (thrown) {
            toast.error((thrown as Error).message);
        } finally {
            busy.value = false;
        }
    }

    return {
        keys,
        count,
        choosing,
        all,
        busy,
        isChosen,
        pick,
        cardClick,
        clear,
        chooseAll,
        moveTo,
        trash,
        download,
    };
}
