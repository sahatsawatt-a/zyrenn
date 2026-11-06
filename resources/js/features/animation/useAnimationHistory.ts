import { useEventListener } from '@vueuse/core';
import { computed, shallowRef } from 'vue';
import type { Ref } from 'vue';
import type { Tracks } from '@/features/animation/timeline';

// Undo and redo for an animation's timeline (#141): whole Tracks, one per
// step.
//
// Snapshots are kept by reference, not copied. Tracks are treated as
// immutable: every change in LabAnimation.vue makes new tracks -- keyed(),
// keyedPose() and withEase() return a new object (and a new array for the
// track they touch), the sound's mouth and a kept take spread into a new
// object -- and nothing pushes to, splices or assigns into a track in place.
// So a step is the object as it was, and stays so. Anything that ever changes
// tracks in place must make new ones instead (or take a structuredClone of
// toRaw(tracks) before recording), or the steps change with it.
//
// A run of changes as one step (a slider dragged, a handle followed): pass a
// `merge` key. A record with the same key as the step before it replaces that
// step instead of adding one -- unless something else came between (another
// record, an undo or redo, a clear). Give each gesture its own key, e.g.
// `slider-armR-3` with the 3 bumped on each pointerdown: two drags of the
// same slider in a row are then two steps, not one.

/** Steps kept, at most: as many undos as that. */
export const MOST_STEPS = 100;

export interface AnimationHistory {
    /** After a change: the tracks as they are now. */
    record: (tracks: Tracks, options?: { merge?: string }) => void;
    /** The tracks one step back, or undefined at the start. */
    undo: () => Tracks | undefined;
    /** The tracks one step on again, or undefined when there is none. */
    redo: () => Tracks | undefined;
    canUndo: () => boolean;
    canRedo: () => boolean;
    /** Forgets every step: history starts afresh from these tracks (or the current). */
    clear: (tracks?: Tracks) => void;
    /** The tracks of the step it is at. */
    current: () => Tracks;
}

/** The history itself, without Vue: `initial` is where undo stops. */
export function history(
    initial: Tracks,
    { cap = MOST_STEPS }: { cap?: number } = {},
): AnimationHistory {
    let steps: Tracks[] = [initial];
    let at = 0;
    // The merge key of the step at the end, while nothing else has come since
    let merging: string | null = null;

    return {
        record: (tracks, { merge } = {}) => {
            if (tracks === steps[at]) {
                return;
            }

            if (merge !== undefined && merge === merging) {
                steps[at] = tracks;

                return;
            }

            // A change after an undo: what was undone is gone
            steps = [...steps.slice(0, at + 1), tracks].slice(-(cap + 1));
            at = steps.length - 1;
            merging = merge ?? null;
        },
        undo: () => {
            merging = null;

            return at > 0 ? steps[--at] : undefined;
        },
        redo: () => {
            merging = null;

            return at < steps.length - 1 ? steps[++at] : undefined;
        },
        canUndo: () => at > 0,
        canRedo: () => at < steps.length - 1,
        clear: (tracks = steps[at]) => {
            steps = [tracks];
            at = 0;
            merging = null;
        },
        current: () => steps[at],
    };
}

export type UndoKey = 'undo' | 'redo';

// Inputs with no text of their own to undo: Ctrl+Z on them is the
// timeline's. A slider keeps focus after it is dragged, and is how a joint is
// keyed, so Ctrl+Z straight after must still undo the key
const NOT_TEXT = new Set([
    'range',
    'checkbox',
    'radio',
    'button',
    'submit',
    'reset',
    'color',
    'file',
    'image',
]);

/** Whether keys go to something with its own undo: a field, a text, an editor. */
export function typingIn(target: EventTarget | null): boolean {
    const at = target as Partial<HTMLInputElement> | null;

    if (!at || typeof at !== 'object') {
        return false;
    }

    if (at.isContentEditable) {
        return true;
    }

    const tag = at.tagName?.toLowerCase();

    if (tag === 'input') {
        return !NOT_TEXT.has((at.type ?? 'text').toLowerCase());
    }

    return (
        tag === 'textarea' ||
        tag === 'select' ||
        Boolean(
            at.closest?.(
                '[contenteditable=""], [contenteditable="true"], .cm-editor',
            ),
        )
    );
}

/**
 * What a key press asks: Ctrl+Z / Cmd+Z undo, Ctrl+Shift+Z / Cmd+Shift+Z or
 * Ctrl+Y redo; null for anything else, or while typing in a field. The
 * letter is read by its place too, so it works on a Thai keyboard.
 */
export function undoKey(
    event: Pick<
        KeyboardEvent,
        | 'key'
        | 'code'
        | 'ctrlKey'
        | 'metaKey'
        | 'shiftKey'
        | 'altKey'
        | 'target'
    >,
): UndoKey | null {
    if (!(event.ctrlKey || event.metaKey) || event.altKey) {
        return null;
    }

    const letter = /^[a-z]$/i.test(event.key)
        ? event.key.toLowerCase()
        : ({ KeyZ: 'z', KeyY: 'y' } as Record<string, string>)[event.code];
    const asked: UndoKey | null =
        letter === 'z'
            ? event.shiftKey
                ? 'redo'
                : 'undo'
            : letter === 'y' && event.ctrlKey && !event.shiftKey
              ? 'redo'
              : null;

    return asked && !typingIn(event.target) ? asked : null;
}

/**
 * The history for a ref of tracks: undo and redo put the step into it. Call
 * `record(tracks.value)` after each change. With `keys`, Ctrl+Z and the rest
 * work anywhere on the page, until the component unmounts.
 */
export function useAnimationHistory(
    tracks: Ref<Tracks>,
    { keys = false, cap = MOST_STEPS }: { keys?: boolean; cap?: number } = {},
) {
    const steps = history(tracks.value, { cap });
    // Bumped on every change to the steps, for canUndo and canRedo
    const changed = shallowRef(0);

    const go = (to: Tracks | undefined) => {
        changed.value++;

        if (to) {
            tracks.value = to;
        }

        return Boolean(to);
    };

    const undo = () => go(steps.undo());
    const redo = () => go(steps.redo());

    if (keys) {
        useEventListener(window, 'keydown', (event: KeyboardEvent) => {
            const asked = undoKey(event);

            if (asked) {
                event.preventDefault();
                (asked === 'undo' ? undo : redo)();
            }
        });
    }

    return {
        record: (next: Tracks, options?: { merge?: string }) => {
            steps.record(next, options);
            changed.value++;
        },
        undo,
        redo,
        canUndo: computed(() => changed.value >= 0 && steps.canUndo()),
        canRedo: computed(() => changed.value >= 0 && steps.canRedo()),
        clear: (from: Tracks = tracks.value) => {
            steps.clear(from);
            changed.value++;
        },
    };
}
