// The system's parts as its admins changed them (#107; SystemParts.php): a
// design that stands in for one kept here ("system:aa_cell"), a breadboard
// part's 3D model ("model:bb_resistor"), its drawing (by the part), or what
// a part is -- fields of its record, such as its ratings (by the part). Each
// page fetches them once, and again when the version every page is given
// (the systemParts prop) moves on; until then it draws what is built in.
import { shallowRef } from 'vue';
import type { Components } from '../engine/build';

export type Edited = {
    version: string;
    designs: Components;
    // A breadboard part's drawing, as its SVG, by the part
    art: Record<string, string>;
    // What a part is, the fields of its record changed, each whole, by the part
    data: Record<string, Record<string, unknown>>;
};

export const edited = shallowRef<Edited>({
    version: '',
    designs: {},
    art: {},
    data: {},
});

let wanted = '';
let loading: Promise<void> = Promise.resolve();

/** Fetch them when the page says there are others than those we have. */
export const followSystemParts = (version: unknown) => {
    if (
        typeof version !== 'string' ||
        version === wanted ||
        typeof window === 'undefined'
    ) {
        return;
    }

    // None changed (any more): all as built
    if (!version) {
        wanted = '';
        edited.value = { version: '', designs: {}, art: {}, data: {} };

        return;
    }

    wanted = version;
    loading = fetch('/system-parts', {
        headers: { Accept: 'application/json' },
    })
        .then((answer) => (answer.ok ? answer.json() : null))
        .then((got: Edited | null) => {
            if (got) {
                edited.value = { ...got, data: got.data ?? {} };
            }
        })
        // Not had: what is built in is drawn, as before any were changed
        .catch(() => undefined);
};

/** Once those asked for are in, or failed to come. */
export const systemPartsLoaded = () => loading;

// The first page's, read as the app starts -- before any page builds a
// design, so its builds wait for them
if (typeof document !== 'undefined') {
    try {
        const first = document.querySelector(
            'script[data-page][type="application/json"]',
        )?.textContent;

        followSystemParts(first ? JSON.parse(first).props?.systemParts : null);
    } catch {
        // No page in it: as built until the first one says otherwise
    }
}
