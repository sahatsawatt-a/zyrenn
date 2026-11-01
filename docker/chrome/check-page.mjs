/**
 * A check's page: a context of its own at a screen's size, behind the
 * public-only proxy, followed so a step can wait for what it set going.
 */

import { keepJournal } from './check-journal.mjs';
import { stepMax } from './check-limits.mjs';
import { cursorScript } from './check-pointer.mjs';
import { publicProxy } from './check-proxy.mjs';

// The sizes a page is drawn at: a desktop's window, a tablet held upright, a
// phone -- the last two as touch screens that say they are, so a site lays
// itself out as it would there
export const SIZES = {
    desktop: { viewport: { width: 1280, height: 800 } },
    tablet: {
        viewport: { width: 820, height: 1180 },
        isMobile: true,
        hasTouch: true,
        userAgent:
            'Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
    },
    phone: {
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
        userAgent:
            'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36',
    },
};

const sizeOf = (name) => SIZES[name] ?? SIZES.desktop;

// Adverts and what counts visitors: asked for by a page on and on, so never
// waited for -- a page is settled once its own requests are answered
// A site's own line kept open for news -- held until there is some, so
// never waited for either
const HELD_OPEN =
    /socket\.io\/|sockjs|transport=(polling|longpoll)|\/signalr\/|\/longpoll|[?&]poll(ing)?=|\/realtime\/|\/pusher\//i;
// A request of its data still waiting this long is taken as one of those
const LONG_HELD = 5000;
const COUNTING =
    /^https?:\/\/([^/]+\.)?(doubleclick\.net|googlesyndication\.com|googleadservices\.com|google-analytics\.com|googletagmanager\.com|googletagservices\.com|adservice\.google\.[a-z.]+|pagead2\.googlesyndication\.com|fundingchoicesmessages\.google\.com|facebook\.(net|com)\/tr|connect\.facebook\.net|analytics\.tiktok\.com|ads\.linkedin\.com|px\.ads\.linkedin\.com|bat\.bing\.com|clarity\.ms|hotjar\.(com|io)|segment\.(io|com)|mixpanel\.com|amplitude\.com|amazon-adsystem\.com|adnxs\.com|criteo\.(com|net)|taboola\.com|outbrain\.com|pubmatic\.com|rubiconproject\.com|scorecardresearch\.com|quantserve\.com|moatads\.com|2mdn\.net|adsrvr\.org|sentry\.io|nr-data\.net|newrelic\.com|cloudflareinsights\.com|adtrafficquality\.google|plausible\.io|stats\.wp\.com|yandex\.ru\/(metrika|watch)|mc\.yandex\.ru)/i;

/**
 * A page of its own, at `size`, behind the check's own public-only proxy:
 * no cookies, no service workers, no downloads; ngrok's warning page passed;
 * "Are you sure?" answered yes; and what it is still waiting for followed,
 * so `settled()` can wait for what a click set going. `close()` always.
 */
export async function openPage(
    browser,
    {
        size = 'desktop',
        glide = 0,
        films = null,
        state = null,
        microphone = false,
        local = false,
    } = {},
) {
    const refused = new Set();
    const proxy = await publicProxy(refused, local);
    const { viewport, ...device } = sizeOf(size);
    let context;

    try {
        context = await browser.newContext({
            viewport,
            ...device,
            serviceWorkers: 'block',
            acceptDownloads: false,
            // Even this machine's own names go through it
            proxy: { server: proxy.address, bypass: '<-loopback>' },
            ...(films ? { recordVideo: { dir: films, size: viewport } } : {}),
            // Signed in already: the cookies and storage a sign-in left
            ...(state ? { storageState: state } : {}),
            // Its microphone a recording: the page may listen without asking
            ...(microphone ? { permissions: ['microphone'] } : {}),
        });
    } catch (error) {
        await proxy.close();
        throw error;
    }

    if (glide > 0 || films) {
        await context.addInitScript(cursorScript(glide || 160));
    }

    // A free ngrok address shows a warning page before the site: told not
    // to, on those addresses alone -- sent anywhere else, the header is
    // refused by some (a payment form, a font service)
    await context.route(
        /^https?:\/\/[^/]+\.ngrok(-free)?\.(app|dev|io)\//,
        (route) =>
            route.continue({
                headers: {
                    ...route.request().headers(),
                    'ngrok-skip-browser-warning': '1',
                },
            }),
    );

    const page = await context.newPage();
    // When its film begins: where each step is in it is counted from here
    const filmedFrom = Date.now();
    // What it meets, for the run's log
    const journal = keepJournal(page);

    // What the page is still waiting for -- itself, and what it asks for
    // its data -- to tell when what a click set going has arrived
    const busy = new Map();
    let lastBusy = Date.now();
    // The page's own -- not an advert's frame, nor what it sends to be
    // counted, which can go on for ever
    page.on('request', (request) => {
        let own = true;

        try {
            own = request.frame() === page.mainFrame();
        } catch {
            // A request no frame made
        }

        if (
            own &&
            ['document', 'xhr', 'fetch'].includes(request.resourceType()) &&
            !COUNTING.test(request.url()) &&
            !HELD_OPEN.test(request.url())
        ) {
            busy.set(request, Date.now());
            lastBusy = Date.now();
        }
    });
    const answered = (request) => {
        if (busy.delete(request)) {
            lastBusy = Date.now();
        }
    };
    page.on('requestfinished', answered);
    page.on('requestfailed', answered);
    // "Are you sure?" is answered yes, as the person clicking meant it
    page.on('dialog', (dialog) => dialog.accept().catch(() => {}));

    // What opens in a new tab is followed in this one: the check goes on on
    // the page a person would now be looking at
    let following = Promise.resolve();
    context.on('page', (opened) => {
        if (opened === page) {
            return;
        }

        lastBusy = Date.now();
        following = (async () => {
            await opened
                .waitForURL((url) => url.href !== 'about:blank', {
                    timeout: stepMax(),
                    waitUntil: 'commit',
                })
                .catch(() => {});
            const url = opened.url();
            await opened.close().catch(() => {});

            if (url && url !== 'about:blank') {
                await page
                    .goto(url, {
                        waitUntil: 'domcontentloaded',
                        timeout: stepMax() * 2,
                    })
                    .catch(() => {});
            }
        })();
    });

    return {
        page,
        context,
        refused,
        viewport,
        filmedFrom,
        journal,
        // Until the page has stopped asking for things, a while at most: a
        // sign-in through a slow tunnel is still on its way when the click
        // is done, and the next step looks on the page it leads to
        // `quiet`: how long nothing asked for counts as done
        async settled(most = 8000, quiet = 400) {
            const until = Date.now() + most;
            // A visit begins a moment after the click, if it does
            await page.waitForTimeout(100);
            await following;

            // Waiting for: the page itself coming, and what it asked for in
            // the last few seconds
            const waiting = () =>
                [...busy].some(
                    ([request, since]) =>
                        request.resourceType() === 'document' ||
                        Date.now() - since < LONG_HELD,
                );

            while (
                (waiting() || Date.now() - lastBusy < quiet) &&
                Date.now() < until
            ) {
                await page.waitForTimeout(100);
            }
        },
        async close() {
            await context.close().catch(() => {});
            await proxy.close();
        },
    };
}
