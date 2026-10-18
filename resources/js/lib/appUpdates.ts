// Zyrenn built again while a page is open: the page hears it (AppUpdated,
// on the public "app" channel, sent by bin/deploy), says so in a small note,
// and reloads itself at a quiet moment -- not while someone types, holds the
// pointer down to draw or drag, presents, watches a video, or has something
// written that is not yet sent. What saves itself is kept as the page goes
// (each autosave flushes on pagehide). A page back from sleep, or whose
// socket was away, asks for the build in case it missed being told.
//
// Only the built app: a page from the dev server follows the code as it is
// saved, so it is never behind a build.
import { router } from '@inertiajs/vue3';
import { echo, echoIsConfigured } from '@laravel/echo-vue';
import { toast } from 'vue-sonner';
import { version } from '@/routes';

/** Answers whether the page is busy with something a reload would cut off. */
type Hold = () => boolean;

// How long nothing is pressed or typed before it counts as a pause, and how
// long the note is up before the page goes
const IDLE = 8000;
const NOTICE = 4000;

const holds = new Set<Hold>();

let mine: string | null = null;
let me: number | null = null;
// When a newer build was heard of; null while this page is current
let heardAt: number | null = null;
let lastActive = Date.now();
let pressed = false;
// Text boxes typed in: what is in them is a draft while it is there --
// sending it usually empties the box or takes it away
const typed = new Set<HTMLInputElement | HTMLTextAreaElement>();

/**
 * Holds the reload while `hold` answers true -- a board being presented, a
 * save not yet kept. Gives the hold back when called.
 */
export function holdAppUpdate(hold: Hold): () => void {
    holds.add(hold);

    return () => holds.delete(hold);
}

const drafting = (): boolean =>
    [...typed].some((field) => {
        if (!field.isConnected) {
            typed.delete(field);

            return false;
        }

        return !field.readOnly && !field.disabled && field.value.trim() !== '';
    });

const watching = (): boolean =>
    [...document.querySelectorAll<HTMLMediaElement>('video, audio')].some(
        (media) => !media.paused && !media.ended && !media.muted,
    );

/**
 * What keeps the page from going now: null at a quiet moment, "draft" while
 * only something written and not yet sent does, "busy" otherwise.
 */
export function whatHolds(now = Date.now()): 'busy' | 'draft' | null {
    if (
        pressed ||
        [...holds].some((hold) => hold()) ||
        watching() ||
        document.fullscreenElement ||
        document.querySelector('[role="alertdialog"]')
    ) {
        return 'busy';
    }

    // Nobody is looking: no need to wait for a pause, nor to show the note
    const paused =
        document.hidden ||
        (now - lastActive >= IDLE &&
            heardAt !== null &&
            now - heardAt >= NOTICE);

    if (!paused) {
        return 'busy';
    }

    return drafting() ? 'draft' : null;
}

const reload = () => window.location.reload();

const note = (description: string) =>
    toast('Zyrenn was updated', {
        id: 'app-updated',
        description,
        duration: Infinity,
        action: { label: 'Reload now', onClick: reload },
    });

/** A newer build is out: say so, then reload at the first quiet moment. */
export function appWasUpdated(): void {
    if (heardAt !== null) {
        return;
    }

    heardAt = Date.now();
    note('This page reloads itself when you pause.');

    let said: string = 'busy';
    const check = setInterval(() => {
        const holding = whatHolds();

        if (holding === null) {
            clearInterval(check);
            reload();
        } else if (holding !== said) {
            // Paused, but with something written here: it is kept until sent
            said = holding;
            note(
                holding === 'draft'
                    ? 'It reloads once what you’re writing is sent or cleared.'
                    : 'This page reloads itself when you pause.',
            );
        }
    }, 1000);
}

const heard = (build: string | null | undefined) => {
    if (build && mine && build !== mine) {
        appWasUpdated();
    }
};

// Asked at most this often, however often the page wakes
let askedAt = 0;

const ask = async () => {
    if (heardAt !== null || Date.now() - askedAt < 30_000) {
        return;
    }

    askedAt = Date.now();

    const answer = await fetch(version.url(), {
        headers: { Accept: 'application/json' },
    })
        .then((response) => (response.ok ? response.json() : null))
        .catch(() => null);

    heard(answer?.build);
};

const active = () => (lastActive = Date.now());

/** Started once, from app.ts, as the first page loads. */
export function watchForUpdates(): void {
    if (import.meta.env.DEV || typeof window === 'undefined') {
        return;
    }

    // The page as the server sent it: its build, and who is signed in
    const first = document.querySelector(
        'script[data-page="app"][type="application/json"]',
    );

    try {
        const page = JSON.parse(first?.textContent ?? 'null');
        mine = page?.version ?? null;
        me = page?.props?.auth?.user?.id ?? null;
    } catch {
        mine = null;
    }

    if (!mine) {
        return;
    }

    router.on('navigate', (event) => {
        me =
            (event.detail.page.props.auth as { user?: { id: number } })?.user
                ?.id ?? null;
    });

    const options = { capture: true, passive: true };

    for (const kind of ['keydown', 'wheel', 'compositionupdate']) {
        window.addEventListener(kind, active, options);
    }

    window.addEventListener(
        'pointerdown',
        () => {
            pressed = true;
            active();
        },
        options,
    );

    for (const kind of ['pointerup', 'pointercancel']) {
        window.addEventListener(
            kind,
            () => {
                pressed = false;
                active();
            },
            options,
        );
    }

    window.addEventListener(
        'pointermove',
        (event) => event.buttons && active(),
        options,
    );
    window.addEventListener(
        'input',
        (event) => {
            active();

            const field = event.target;

            if (
                field instanceof HTMLTextAreaElement ||
                (field instanceof HTMLInputElement &&
                    ['text', 'email', 'url', 'tel', 'number'].includes(
                        field.type,
                    ))
            ) {
                typed.add(field);
            }
        },
        options,
    );

    document.addEventListener('visibilitychange', () => {
        if (!document.hidden) {
            void ask();
        }
    });
    window.addEventListener('online', () => void ask());

    if (!echoIsConfigured()) {
        return;
    }

    echo()
        .channel('app')
        .listen(
            '.app.updated',
            (news: { build: string; only: number | null }) => {
                if (news.only === null || news.only === me) {
                    heard(news.build);
                }
            },
        );

    // Back after the socket was away: whatever was told meanwhile is gone
    const connection = (
        echo().connector as {
            pusher?: {
                connection?: {
                    bind: (
                        event: string,
                        handler: (change: any) => void,
                    ) => void;
                };
            };
        }
    ).pusher?.connection;
    let lost = false;

    connection?.bind('state_change', ({ current }: { current: string }) => {
        if (current === 'connected' && lost) {
            lost = false;
            void ask();
        } else if (current !== 'connected' && current !== 'connecting') {
            lost = true;
        }
    });
}
