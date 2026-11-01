import { router } from '@inertiajs/vue3';
import { useDebounceFn, useEventListener } from '@vueuse/core';
import { onBeforeUnmount, ref } from 'vue';
import { xsrfToken } from '@/lib/utils';

// A page saving its own fields as it goes, when no collaboration server keeps
// them: mark what changed, send just that a moment later, and never let an
// older request land after a newer one. Whatever is unsaved goes as the page
// does -- the tab closing (keepalive lets the request outlive it), or the app
// moving on -- except when the visit deletes the thing, as saving would 404.
// A note's page and a board's save this way.

export type FieldsSaveStatus = 'saved' | 'saving' | 'unsaved' | 'error';

export function useFieldsSave<Field extends string>({
    url,
    updatedAt,
    fields,
    payload,
    wait,
    deleting,
    readOnly = false,
}: {
    /** Where the changes are PATCHed. */
    url: () => string;
    /** When it was last saved, as the page opened. */
    updatedAt: string;
    /** Every field there is: all are sent again after a failed save. */
    fields: Field[];
    /** What is sent for one changed field. */
    payload: (field: Field) => unknown;
    /** How long after the last change it saves, in milliseconds. */
    wait: number;
    /** This page's own visit is deleting the thing. */
    deleting: () => void;
    /** Only reads it: changes made here are never saved. */
    readOnly?: boolean;
}) {
    // Fields changed since the last save request was sent
    const dirty = new Set<Field>();
    const status = ref<FieldsSaveStatus>('saved');
    const savedAt = ref(updatedAt);
    let inFlight: Promise<void> | null = null;

    function sendSave(keepalive = false): Promise<void> | null {
        if (dirty.size === 0) {
            return null;
        }

        const body: Record<string, unknown> = {};

        for (const field of fields) {
            if (dirty.has(field)) {
                body[field] = payload(field);
            }
        }

        dirty.clear();

        return fetch(url(), {
            method: 'PATCH',
            keepalive,
            headers: {
                'Content-Type': 'application/json',
                Accept: 'application/json',
                'X-Requested-With': 'XMLHttpRequest',
                'X-XSRF-TOKEN': xsrfToken(),
            },
            body: JSON.stringify(body),
        }).then(async (response) => {
            if (!response.ok) {
                throw new Error(`Save failed with status ${response.status}`);
            }

            savedAt.value = (await response.json()).updated_at;
        });
    }

    // Saves are serialized so an older request can never land after a newer one
    async function save(): Promise<void> {
        if (inFlight) {
            await inFlight;
        }

        const request = sendSave();

        if (!request) {
            return;
        }

        status.value = 'saving';
        inFlight = request
            .then(() => {
                status.value = dirty.size ? 'unsaved' : 'saved';
            })
            .catch(() => {
                fields.forEach((field) => dirty.add(field));
                status.value = 'error';
            })
            .finally(() => {
                inFlight = null;
            });

        await inFlight;
    }

    const debouncedSave = useDebounceFn(save, wait);

    /** A field changed: save it in a moment. */
    function markDirty(field: Field): void {
        if (readOnly) {
            return;
        }

        dirty.add(field);
        status.value = 'unsaved';
        void debouncedSave();
    }

    /** A field changed by a single deliberate click: save it right away. */
    function saveNow(field: Field): Promise<void> {
        dirty.add(field);
        status.value = 'unsaved';

        return save();
    }

    useEventListener(window, 'pagehide', () => {
        void sendSave(true);
    });

    // Navigating within the app: flush before the next page loads
    const removeBeforeListener = router.on('before', (event) => {
        if (event.detail.visit.method === 'delete') {
            deleting();
            dirty.clear();
        } else {
            void save();
        }
    });

    onBeforeUnmount(() => {
        removeBeforeListener();
        void save();
    });

    return { status, savedAt, save, markDirty, saveNow };
}
