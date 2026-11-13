import { HocuspocusProvider } from '@hocuspocus/provider';
import { router, usePage } from '@inertiajs/vue3';
import { computed, onBeforeUnmount, ref } from 'vue';
import { toast } from 'vue-sonner';
import * as Y from 'yjs';
import { appWasUpdated, holdAppUpdate } from '@/lib/appUpdates';
import { colourFor } from '@/lib/live';
import { restWhenHidden } from '@/lib/restWhenHidden';

/**
 * Whether notes and boards are edited live here, through the collaboration
 * server (collab/server.mjs). When not, their pages save as they always did.
 */
export const sharingIsOn = (): boolean => usePage().props.collab === true;

// How long a change may wait for the server before the page says "Saving…"
const SLOW_AFTER = 500;

/**
 * A note or board opened as a shared document: everyone who has it open edits
 * one Yjs document, which the collaboration server merges, passes around and
 * hands to the app to keep. Closed again when the page goes.
 *
 * @param name e.g. "notes.k3x9m2p7qa"
 */
export function useShared(name: string) {
    const page = usePage();
    const document = new Y.Doc();

    const status = ref<'connecting' | 'connected' | 'disconnected'>(
        'connecting',
    );
    const synced = ref(false);
    const unsynced = ref(0);
    // Each keystroke waits one round trip for the server: shown as "Saving…"
    // only when it has waited longer than that, so the status holds still
    const slow = ref(false);
    let slowTimer: ReturnType<typeof setTimeout> | undefined;
    const refused = ref(false);
    // Refused until it reloads: it runs an older build than the app's, or
    // holds a copy from before the document was started afresh (collab/server.mjs)
    const mustReload = ref<'out-of-date' | 'reset' | null>(null);

    const provider = new HocuspocusProvider({
        // The page's own origin, like the Reverb socket: nginx carries /collab through
        url: `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}/collab`,
        name,
        document,
        // Who you are is the session cookie the socket carries. The token
        // says the build this page runs -- an older one's editor would delete
        // the blocks it doesn't know -- and, asked again at each reconnect,
        // the epoch of the copy it holds: one from before the document was
        // started afresh would merge old items back in (collab/server.mjs).
        // Either way the server lets it in only after a reload.
        token: () =>
            JSON.stringify({
                build: page.version ?? '',
                epoch: document.getMap('reset').get('epoch') ?? null,
                held: document.store.clients.size > 0,
            }),
        onStatus: ({ status: next }) => (status.value = next),
        onSynced: ({ state }) => (synced.value = state),
        onUnsyncedChanges: ({ number }) => {
            unsynced.value = number;

            if (number === 0) {
                unkept = false;
                clearTimeout(slowTimer);
                slowTimer = undefined;
                slow.value = false;
            } else if (!slow.value && slowTimer === undefined) {
                slowTimer = setTimeout(() => {
                    slowTimer = undefined;
                    slow.value = unsynced.value > 0;
                }, SLOW_AFTER);
            }
        },
        onAuthenticationFailed: ({ reason }) => {
            refused.value = true;

            // Started afresh while this page was away: what it holds can't be
            // merged. With nothing of its own waiting to be kept, it just
            // opens again as it is now
            if (reason === 'reset' && !unkept) {
                window.location.reload();

                return;
            }

            if (
                (reason === 'out-of-date' || reason === 'reset') &&
                !mustReload.value
            ) {
                mustReload.value = reason;

                // A newer build: the page reloads itself at a quiet moment
                if (reason === 'out-of-date') {
                    appWasUpdated();

                    return;
                }

                toast('This changed while you were away', {
                    description: 'Reload to keep editing.',
                    duration: Infinity,
                    action: {
                        label: 'Reload',
                        onClick: () => window.location.reload(),
                    },
                });
            }
        },
    });

    // Let go while the tab is hidden, so the server can put the document
    // away; Yjs merges whatever changed meanwhile when it connects again.
    // Not while changes made here still wait to reach it
    const stopResting = restWhenHidden({
        rest: () => provider.disconnect(),
        wake: () => void provider.connect(),
        busy: () => unsynced.value > 0,
    });

    // Zyrenn updated while changes made here wait to reach the server (offline):
    // not reloaded until they have. Once refused, nothing here can be kept anyway
    onBeforeUnmount(holdAppUpdate(() => unsynced.value > 0 && !refused.value));

    // How you look to the others: your cursor, and its label
    const me = {
        name: page.props.auth.user.name,
        color: colourFor(page.props.auth.user.id),
    };

    /** What the page says about saving, in place of "Saved 2 minutes ago". */
    const label = computed(() => {
        if (mustReload.value) {
            return mustReload.value === 'reset'
                ? 'Changed while you were away — reload to edit'
                : 'Zyrenn was updated — reload to edit';
        }

        if (refused.value) {
            return 'Can’t open this for editing';
        }

        if (status.value === 'disconnected') {
            return 'Offline — your changes sync when you’re back';
        }

        if (!synced.value) {
            return 'Connecting…';
        }

        return slow.value ? 'Saving…' : 'Saved';
    });

    /** The same, as a colour for its dot: kept, on its way, offline, or refused. */
    const tone = computed<'ok' | 'busy' | 'offline' | 'error'>(() => {
        if (refused.value) return 'error';
        if (status.value === 'disconnected') return 'offline';

        return !synced.value || slow.value ? 'busy' : 'ok';
    });

    // Changed here and not yet known to be kept by the app
    let pending = false;
    // Changed here since the server last had everything -- unlike the
    // provider's own count, which counts its handshake too, so is never
    // nothing while it is being turned away
    let unkept = false;

    document.on('update', (_update: Uint8Array, origin: unknown) => {
        if (origin !== provider) {
            pending = true;
            unkept = true;
        }
    });

    /**
     * Asks the server to hand what was changed here to the app now, rather
     * than after the pause it waits for while people type. Never waits long.
     * `everyone`: what the others typed too, not only what was typed here --
     * for when the app is about to read it, as the PDF printer does.
     */
    const flush = ({ everyone = false } = {}): Promise<void> =>
        new Promise((resolve) => {
            if ((!pending && !everyone) || status.value !== 'connected') {
                resolve();

                return;
            }

            const done = () => {
                clearTimeout(timer);
                provider.off('stateless', heard);
                pending = false;
                resolve();
            };
            const heard = ({ payload }: { payload: string }) =>
                payload === 'flushed' && done();
            const timer = setTimeout(done, 1500);

            provider.on('stateless', heard);
            provider.sendStateless('flush');
        });

    // Leaving for another page: that page reads from the app, so what was just
    // typed -- a new title, say -- is kept first, then the visit goes on
    let leaving = false;

    const removeBefore = router.on('before', (event) => {
        const visit = event.detail.visit;

        if (leaving || !pending || visit.method === 'delete') {
            return;
        }

        leaving = true;
        event.preventDefault();
        void flush().then(() => router.visit(visit.url, visit));
    });

    onBeforeUnmount(() => {
        clearTimeout(slowTimer);
        removeBefore();
        stopResting();
        provider.destroy();
        document.destroy();
    });

    return { document, provider, me, synced, refused, label, tone, flush };
}
