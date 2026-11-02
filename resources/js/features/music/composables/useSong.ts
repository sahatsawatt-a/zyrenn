import { router } from '@inertiajs/vue3';
import { useDebounceFn } from '@vueuse/core';
import { ref, watch } from 'vue';
import { toast } from 'vue-sonner';
import { usePresence } from '@/composables/usePresence';
import { sameness, useRevisionedSave } from '@/composables/useRevisionedSave';
import type { OpenSong, SongContent } from '../lib/song';
import { StaleSong, saveSong } from '../lib/songs';

type Copy = {
    title: string;
    content: SongContent;
    revision: number;
    edited_by?: string | null;
};

/**
 * A song's content as the page works on it: its own copy, with what songs
 * saved before a part came along filled in -- its key, its words.
 */
const opened = (content: SongContent): SongContent => ({
    key: 'C',
    scale: 'major',
    lyrics: [],
    sections: [],
    tempos: [],
    swing: 0,
    ...JSON.parse(JSON.stringify(content)),
});

/** How many steps back undo goes. */
const MOST_UNDO = 100;

// The song open here: its title and what it holds, saved a moment after each
// change (one save at a time, refused when someone saved since), steps to
// undo and redo, and someone else's save taken in when nothing waits here.
export function useSong(
    song: () => OpenSong,
    editable: boolean,
    gone: () => Parameters<typeof router.visit>[0],
) {
    const title = ref(song().title);
    const content = ref<SongContent>(opened(song().content));

    // ---- undo ----
    const back: string[] = [];
    const forward: string[] = [];
    let last = JSON.stringify(content.value);

    /** What it was before this change, kept to go back to. */
    const remember = () => {
        const now = JSON.stringify(content.value);

        if (now === last) {
            return;
        }

        back.push(last);
        back.splice(0, Math.max(0, back.length - MOST_UNDO));
        forward.length = 0;
        last = now;
    };

    const restore = (from: string[], to: string[]) => {
        const state = from.pop();

        if (state === undefined) {
            return;
        }

        to.push(JSON.stringify(content.value));
        content.value = JSON.parse(state);
        last = state;
    };

    // While held -- a take being recorded -- changes wait, then are one step
    let holding = false;
    const hold = (on: boolean) => {
        // What came before it is its own step
        remember();
        holding = on;
    };

    // What changed just now is kept first, so undo goes back over it
    const undo = () => {
        remember();
        restore(back, forward);
    };
    const redo = () => restore(forward, back);

    // ---- saving ----
    const saving = useRevisionedSave<Copy, { revision: number }>({
        firstRevision: song().revision,
        editable,
        send: (revision, keepalive) =>
            saveSong(
                song().ref_id,
                { title: title.value, content: content.value, revision },
                keepalive,
            )
                .then((saved) => ({ saved }))
                .catch((thrown: Error) =>
                    thrown instanceof StaleSong
                        ? { stale: thrown.current }
                        : { error: thrown.message },
                ),
        apply: (copy) => {
            title.value = copy.title;
            content.value = opened(copy.content);
            last = JSON.stringify(content.value);
            back.length = 0;
            forward.length = 0;
        },
        held: () => sameness({ title: title.value, content: content.value }),
        heldIn: (copy) =>
            sameness({ title: copy.title, content: copy.content }),
    });

    // A step back once a change settles: a drag is one step, not one a
    // frame, and the whole song is not copied as each note moves
    const settled = useDebounceFn(() => holding || remember(), 300);

    watch(
        content,
        () => {
            void settled();
            saving.changed();
        },
        { deep: true },
    );
    watch(title, saving.changed);

    // ---- someone else ----
    const theirs = () =>
        router.reload({
            only: ['song'],
            onSuccess: () => saving.catchUp(song()),
        });

    usePresence(
        () => `songs.${song().ref_id}`,
        {
            changed: (change: {
                change: 'saved' | 'deleted';
                revision: number;
            }) => {
                if (change.change === 'deleted') {
                    toast.info('Someone deleted this song.');
                    router.visit(gone());
                } else if (saving.canCatchUp(change.revision)) {
                    theirs();
                }
            },
        },
        theirs,
    );

    return {
        title,
        content,
        undo,
        redo,
        hold,
        status: saving.status,
        saveError: saving.saveError,
        conflict: saving.conflict,
        takeTheirs: saving.takeTheirs,
        keepMine: saving.keepMine,
        retry: saving.retry,
        flush: saving.flush,
    };
}

export type SongPlan = ReturnType<typeof useSong>;
