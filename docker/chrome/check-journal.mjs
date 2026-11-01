/**
 * What a check's page meets, for the app's admins: its console, its errors,
 * the requests that failed, a step at a time.
 */

// What a check's page meets, a step at a time, for the app's admins: its
// console -- errors and warnings, and the rest only while there is little of
// it -- uncaught errors, requests that failed or were answered 400 or worse,
// and the page itself crashing. Each line short, each address without its
// query: nothing a request carried is kept.
const LOG_STEP_LINES = 25;
const LOG_INFO_LINES = 5;
const LOG_LINE = 240;

/** An address as the log writes it: where, without what it asked. */
export const bare = (url) => {
    try {
        const { origin, pathname, protocol } = new URL(url);

        // A page of its own (data:, about:) has no origin: what kind it is
        return /^https?:$/.test(protocol)
            ? `${origin}${pathname}`
            : `${protocol}${pathname.split(',')[0].slice(0, 40)}`;
    } catch {
        return String(url).split(/[?#]/)[0];
    }
};

/**
 * Starts listening on `page`, and answers with `now()` -- ms since -- and
 * `take()`, the lines met since it was last asked.
 */
export function keepJournal(page) {
    const began = Date.now();
    let lines = [];
    let infos = 0;

    const when = () => `+${((Date.now() - began) / 1000).toFixed(1)}s`;
    const add = (line) => {
        if (lines.length < LOG_STEP_LINES) {
            lines.push(`${when()} ${line}`.slice(0, LOG_LINE));
        }
    };

    page.on('console', (message) => {
        const type = message.type();

        if (type === 'error' || type === 'warning') {
            add(
                `console.${type === 'warning' ? 'warn' : 'error'}: ${message.text()}`,
            );
        } else if (infos < LOG_INFO_LINES && ['log', 'info'].includes(type)) {
            infos++;
            add(`console.${type}: ${message.text()}`);
        }
    });
    page.on('pageerror', (error) => add(`page error: ${error.message}`));
    page.on('requestfailed', (request) =>
        add(
            `${request.method()} ${bare(request.url())} failed: ${request.failure()?.errorText ?? 'no answer'}`,
        ),
    );
    page.on('response', (response) => {
        if (response.status() >= 400) {
            add(
                `${response.request().method()} ${bare(response.url())} ${response.status()}`,
            );
        }
    });
    page.on('crash', () => add('the page crashed'));

    return {
        now: () => Date.now() - began,
        take() {
            const taken = lines;
            lines = [];
            infos = 0;

            return taken;
        },
    };
}
