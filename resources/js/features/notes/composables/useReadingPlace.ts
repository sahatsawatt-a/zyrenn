import { onBeforeUnmount, onMounted } from 'vue';

// Where a note was read to, kept for each note in this browser: the block at
// the top of the window and how far into it, rather than a distance down the
// page -- boards, pictures and diagrams above draw later and push the rest
// down. Put back when the note is opened again, and held there while what is
// above it settles, until the reader scrolls for themselves. A link to a
// place in the note (#...) goes there instead.

type Place = { block: number; into: number };

const PREFIX = 'note-place:';
/** How long a place put back is held while the page settles, ms. */
const SETTLE = 8000;
/** How long a note's blocks are waited for, ms. */
const WAIT = 10000;
/** Nearer the top than this, px, a note is read from its start. */
const AT_TOP = 40;

const stored = (key: string): Place | null => {
    try {
        const place = JSON.parse(localStorage.getItem(key) ?? 'null');

        return place && Number.isInteger(place.block) ? place : null;
    } catch {
        return null;
    }
};

const keep = (key: string, place: Place | null) => {
    try {
        if (place) {
            localStorage.setItem(key, JSON.stringify(place));
        } else {
            localStorage.removeItem(key);
        }
    } catch {
        // Kept nowhere, then: the note opens at its start
    }
};

/**
 * Remembers where `name`'s note was read to, and goes back there when it is
 * opened. `editor` finds the editor's own element, whose children are the
 * note's blocks.
 */
export function useReadingPlace(
    name: () => string,
    editor: () => HTMLElement | null,
) {
    const key = () => PREFIX + name();
    let holding = false;
    let saving = 0;
    let settled = 0;
    let watcher: ResizeObserver | null = null;

    const blocks = () => Array.from(editor()?.children ?? []) as HTMLElement[];

    /** The block at the top of the window, and how far into it. */
    const placeNow = (): Place | null => {
        if (window.scrollY < AT_TOP) {
            return null;
        }

        const all = blocks();
        const block = all.findIndex(
            (each) => each.getBoundingClientRect().bottom > 0,
        );

        return block < 0
            ? null
            : { block, into: -all[block].getBoundingClientRect().top };
    };

    const goTo = (place: Place) => {
        const block = blocks()[place.block];

        if (block) {
            window.scrollTo({
                top:
                    window.scrollY +
                    block.getBoundingClientRect().top +
                    place.into,
                behavior: 'instant',
            });
        }
    };

    const save = () => {
        if (!holding) {
            keep(key(), placeNow());
        }
    };

    const onScroll = () => {
        window.clearTimeout(saving);
        saving = window.setTimeout(save, 250);
    };

    // The reader moving the page themselves: their place, not the one kept
    const letGo = () => {
        holding = false;
        watcher?.disconnect();
        watcher = null;
        window.clearTimeout(settled);
    };

    const hold = (place: Place) => {
        holding = true;
        goTo(place);

        // Put back again as what is above it grows
        watcher = new ResizeObserver(() => holding && goTo(place));
        const root = editor();

        if (root) {
            watcher.observe(root);
        }

        settled = window.setTimeout(letGo, SETTLE);
    };

    const READER = ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const;

    onMounted(() => {
        window.addEventListener('scroll', onScroll, { passive: true });
        window.addEventListener('pagehide', save);
        READER.forEach((event) =>
            window.addEventListener(event, letGo, { passive: true }),
        );

        const place = stored(key());

        if (!place || location.hash) {
            return;
        }

        // Once the note has as many blocks as the place needs
        const started = performance.now();
        const wait = () => {
            if (blocks().length > place.block) {
                hold(place);
            } else if (performance.now() - started < WAIT) {
                requestAnimationFrame(wait);
            }
        };

        wait();
    });

    onBeforeUnmount(() => {
        window.clearTimeout(saving);
        save();
        letGo();
        window.removeEventListener('scroll', onScroll);
        window.removeEventListener('pagehide', save);
        READER.forEach((event) => window.removeEventListener(event, letGo));
    });
}
