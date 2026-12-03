// The shared documents of the notes and boards opened here, kept in this
// browser (IndexedDB), so opening one again asks the collaboration server
// only for what has changed since (useShared).
//
// A copy is never what a page goes by on its own. It is written only when the
// server has everything in it, it says which epoch of the document it is from
// -- one from before the document was started afresh is refused by the server
// and deleted -- and what the server has since is merged into it as the page
// opens. Nothing depends on one being there: any trouble with the store, and
// the whole document is fetched, as without it.
//
// They are one person's: signing out deletes them all, and someone else
// signing in to the same browser deletes the last person's.

const DATABASE = 'zyrenn-documents';
const COPIES = 'copies';
const ABOUT = 'about';

// The most kept: the ones opened longest ago go first
const MOST = 80;
const MOST_BYTES = 40_000_000;
const BIGGEST = 5_000_000;
const LONGEST = 30 * 24 * 60 * 60_000;

// How long opening a page waits for its copy before doing without
const PATIENCE = 400;

/** What is known of a copy without reading it. */
export interface About {
    key: string;
    user: number;
    size: number;
    at: number;
}

/**
 * The copies to delete: another person's, ones too old to be worth the room,
 * and past the limits those opened longest ago.
 */
export function toLetGo(
    copies: About[],
    user: number,
    now: number,
    limits = { most: MOST, bytes: MOST_BYTES, longest: LONGEST },
): string[] {
    let count = 0;
    let bytes = 0;

    return [...copies]
        .sort((a, b) => b.at - a.at)
        .filter((copy) => {
            if (copy.user !== user || now - copy.at > limits.longest) {
                return true;
            }

            count++;
            bytes += copy.size;

            return count > limits.most || bytes > limits.bytes;
        })
        .map((copy) => copy.key);
}

let opening: Promise<IDBDatabase> | null = null;
// Signed out: a page closing after it writes nothing back
let signedOut = false;

const open = (): Promise<IDBDatabase> =>
    (opening ??= new Promise<IDBDatabase>((resolve, reject) => {
        const asked = indexedDB.open(DATABASE, 1);

        asked.onupgradeneeded = () => {
            asked.result.createObjectStore(COPIES);
            asked.result.createObjectStore(ABOUT, { keyPath: 'key' });
        };
        asked.onsuccess = () => {
            // Let go when another tab needs it changed
            asked.result.onversionchange = () => {
                asked.result.close();
                opening = null;
            };
            resolve(asked.result);
        };
        asked.onerror = () => reject(asked.error);
    }).catch((problem) => {
        opening = null;
        throw problem;
    }));

const answer = <Result>(request: IDBRequest<Result>): Promise<Result> =>
    new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });

const finished = (transaction: IDBTransaction): Promise<void> =>
    new Promise((resolve, reject) => {
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error);
    });

const writing = async () =>
    (await open()).transaction([COPIES, ABOUT], 'readwrite');

/** One document's copy, for the person signed in. */
export function keptDocument(user: number, name: string) {
    const key = `${user}:${name}`;

    signedOut = false;

    return {
        /** The copy, as a Yjs update; null when there is none, or none in time. */
        async read(): Promise<Uint8Array | null> {
            const reading = (async () => {
                const store = (await open())
                    .transaction(COPIES)
                    .objectStore(COPIES);

                return (
                    ((await answer(store.get(key))) as
                        | Uint8Array
                        | undefined) ?? null
                );
            })();

            return Promise.race([
                reading.catch(() => null),
                new Promise<null>((resolve) =>
                    setTimeout(() => resolve(null), PATIENCE),
                ),
            ]);
        },

        async write(update: Uint8Array): Promise<void> {
            if (signedOut) {
                return;
            }

            try {
                if (update.byteLength > BIGGEST) {
                    await this.forget();

                    return;
                }

                const transaction = await writing();
                const about = transaction.objectStore(ABOUT);

                transaction.objectStore(COPIES).put(update, key);
                about.put({
                    key,
                    user,
                    size: update.byteLength,
                    at: Date.now(),
                } satisfies About);

                for (const old of toLetGo(
                    (await answer(about.getAll())) as About[],
                    user,
                    Date.now(),
                )) {
                    transaction.objectStore(COPIES).delete(old);
                    about.delete(old);
                }

                await finished(transaction);
            } catch {
                // No room, or no store: fetched whole next time
            }
        },

        async forget(): Promise<void> {
            try {
                const transaction = await writing();

                transaction.objectStore(COPIES).delete(key);
                transaction.objectStore(ABOUT).delete(key);
                await finished(transaction);
            } catch {
                // There was none to forget
            }
        },
    };
}

/** Signing out: every copy here is deleted, and none written after. */
export async function forgetDocuments(): Promise<void> {
    signedOut = true;

    try {
        const transaction = await writing();

        transaction.objectStore(COPIES).clear();
        transaction.objectStore(ABOUT).clear();
        await finished(transaction);
    } catch {
        // There were none
    }
}
