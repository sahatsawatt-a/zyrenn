import { computed, reactive, shallowRef } from 'vue';
import { toast } from 'vue-sonner';
import type { DriveFile } from '@/lib/drive';
import { UploadStopped, sameInDrive, uploadToDrive } from '@/lib/drive';

/**
 * Files on their way into a Drive, one request each, a few at a time: many
 * dropped at once go up in turn, more can be added while they do, and one
 * that fails is tried again on its own. Kept here, not on a page, so leaving
 * the Drive leaves them going (UploadQueue shows them in every page's corner).
 */

export type UploadState = 'waiting' | 'sending' | 'done' | 'failed';

export interface Upload {
    id: number;
    file: File;
    // Where it goes: the Drive's address and the folder it was dropped in
    url: string;
    folder: string | null;
    // That folder's name, or "Drive", for the list to say
    where: string;
    state: UploadState;
    // One of the same name already in the folder: kept beside it, or replaced
    onSame: SameChoice | null;
    // How much of it has gone, 0 to 1
    sent: number;
    error: string | null;
    stored: DriveFile | null;
}

/** How many go up at once: a few small pictures quickly, a big video not starved. */
export const AT_ONCE = 2;

const queue = reactive<Upload[]>([]);
const requests = new Map<number, XMLHttpRequest>();
const landed = new Set<(upload: Upload) => void>();
let next = 1;

export const uploads = computed(() => queue);

/** Waiting or on its way. */
export const uploadsLeft = computed(
    () =>
        queue.filter(
            (upload) =>
                upload.state === 'waiting' || upload.state === 'sending',
        ).length,
);

/** How much of the whole queue has gone, 0 to 1, by size. */
export const uploadsSent = computed(() => {
    const total = queue.reduce((sum, upload) => sum + upload.file.size, 0);

    if (!total) {
        return queue.every((upload) => upload.state === 'done') ? 1 : 0;
    }

    return (
        queue.reduce(
            (sum, upload) =>
                sum +
                upload.file.size *
                    (upload.state === 'done'
                        ? 1
                        : upload.state === 'sending'
                          ? upload.sent
                          : 0),
            0,
        ) / total
    );
});

export type SameChoice = 'keep' | 'replace';

/** Files about to go up that are in the folder already, waiting for a choice. */
export interface SameAsk {
    names: string[];
    where: string;
    answer: (choice: SameChoice | 'skip' | 'cancel') => void;
}

/** The question open now, if any (UploadQueue shows it). */
export const sameAsk = shallowRef<SameAsk | null>(null);

/**
 * Files into a Drive's folder, behind those already waiting. Any the folder
 * holds already -- the same name and size -- are asked about first, once for
 * them all: skipped, kept beside the one there, or put in its place.
 */
export async function queueUploads(
    files: File[],
    to: { url: string; folder: string | null; where: string },
): Promise<void> {
    const same = await sameInDrive(to.url, to.folder, files);
    const isSame = (file: File) =>
        same.some(
            (one) =>
                one.name.toLowerCase() === file.name.toLowerCase() &&
                one.size === file.size,
        );
    let choice: SameChoice | null = null;

    if (same.length) {
        const answer = await new Promise<SameChoice | 'skip' | 'cancel'>(
            (answer) =>
                (sameAsk.value = {
                    names: same.map((one) => one.name),
                    where: to.where,
                    answer,
                }),
        );
        sameAsk.value = null;

        if (answer === 'cancel') {
            return;
        }

        if (answer === 'skip') {
            files = files.filter((file) => !isSame(file));
            toast.info(`Skipped ${same.length} already in ${to.where}.`);
        } else {
            choice = answer;
        }
    }

    for (const file of files) {
        queue.push({
            id: next++,
            file,
            ...to,
            state: 'waiting',
            onSame: choice && isSame(file) ? choice : null,
            sent: 0,
            error: null,
            stored: null,
        });
    }

    pump();
}

/** Hears each file as it lands; answers with the way to stop hearing. */
export function onUploaded(heard: (upload: Upload) => void): () => void {
    landed.add(heard);

    return () => landed.delete(heard);
}

/** Stops one, waiting or on its way, and takes it off the list. */
export function cancelUpload(id: number): void {
    requests.get(id)?.abort();
    forget(id);
    pump();
}

/** Every one not yet landed, stopped. */
export function cancelUploads(): void {
    const left = queue.filter(
        (upload) => upload.state === 'waiting' || upload.state === 'sending',
    );

    for (const upload of left) {
        cancelUpload(upload.id);
    }
}

/** A failed one, to the back of the queue again. */
export function retryUpload(id: number): void {
    const upload = queue.find((each) => each.id === id);

    if (upload?.state !== 'failed') {
        return;
    }

    upload.state = 'waiting';
    upload.sent = 0;
    upload.error = null;
    pump();
}

/** Takes the landed and the failed off the list. */
export function clearUploads(): void {
    const finished = queue.filter(
        (upload) => upload.state === 'done' || upload.state === 'failed',
    );

    for (const upload of finished) {
        forget(upload.id);
    }
}

const forget = (id: number) => {
    const at = queue.findIndex((upload) => upload.id === id);

    if (at >= 0) {
        queue.splice(at, 1);
    }

    requests.delete(id);
};

/** Starts the next waiting ones, while fewer than AT_ONCE are on their way. */
function pump(): void {
    const sending = () =>
        queue.filter((upload) => upload.state === 'sending').length;

    for (const upload of queue) {
        if (sending() >= AT_ONCE) {
            return;
        }

        if (upload.state === 'waiting') {
            void send(upload);
        }
    }
}

// `shown` is the list's own (reactive) copy, so its progress shows as it goes
async function send(shown: Upload): Promise<void> {
    shown.state = 'sending';

    try {
        shown.stored = await uploadToDrive(
            shown.file,
            (fraction) => (shown.sent = fraction),
            {
                url: shown.url,
                folder: shown.folder,
                onSame: shown.onSame,
                request: (request) => requests.set(shown.id, request),
            },
        );
        shown.state = 'done';
        shown.sent = 1;
        landed.forEach((heard) => heard(shown));
    } catch (error) {
        if (error instanceof UploadStopped) {
            return;
        }

        shown.state = 'failed';
        shown.error =
            error instanceof Error ? error.message : 'Couldn’t upload it.';
    } finally {
        requests.delete(shown.id);
        pump();
    }
}

// Closing the tab would drop what is still on its way
if (typeof window !== 'undefined') {
    window.addEventListener('beforeunload', (event) => {
        if (uploadsLeft.value > 0) {
            event.preventDefault();
        }
    });
}
