/**
 * What went wrong in a step, in plain words, and which of those say it gave
 * up waiting.
 */

import { stepMax } from './check-limits.mjs';

/** Plain words for what Playwright says went wrong. */
export function plainly(error, step) {
    const message = String(error?.message ?? error).split('\n')[0];

    if (message === 'BOT_WALL') {
        return 'The site stopped the check at a page asking whether a person is there (a bot check), so it went no further. Ask whoever runs the site to let checks in, or check a copy of it without that page.';
    }

    if (message === 'SIGN_IN_FIRST') {
        return 'The site asks for a name and password before it shows the page. Put them in the address, as https://{{user}}:{{password}}@the-site, with both kept as hidden values.';
    }

    if (/Download is starting/i.test(message)) {
        return 'That address downloads a file (a PDF, say) rather than showing a page, so there is nothing on it to check.';
    }

    if (message === 'NO_FILE') {
        return 'Say which file to add.';
    }

    if (message === 'NO_WHERE') {
        return 'Say where to move it to.';
    }

    if (message === 'BAD_PATH') {
        return 'The path could not be followed: give SVG path data, as M 0 0 C 40 -60 120 -60 160 0.';
    }

    if (message === 'NO_BACK') {
        return 'There was no page before this one to go back to.';
    }

    if (message === 'STILL_THERE') {
        return `"${step.target}" was still showing after ${stepMax() / 1000} seconds.`;
    }

    if (message.startsWith('NOT_AT ')) {
        return `The page is at ${message.slice(7)}, which does not have "${step.text}" in it.`;
    }

    if (message === 'NO_OPTION') {
        return `There is no "${step.text}" to choose in "${step.target}".`;
    }

    if (/Timeout .* exceeded/i.test(message)) {
        return step.do === 'open'
            ? 'The page did not load in time.'
            : `Nothing showing "${step.target}" turned up in ${stepMax() / 1000} seconds.`;
    }

    if (
        /ERR_TUNNEL_CONNECTION_FAILED|ERR_BLOCKED_BY_CLIENT|ERR_HTTP_RESPONSE_CODE_FAILURE|ERR_PROXY/.test(
            message,
        )
    ) {
        return 'That address is not on the public internet, so it was not opened.';
    }

    if (/ERR_NAME_NOT_RESOLVED/.test(message)) {
        return 'No site has that name.';
    }

    return message.replace(/^\w+\.\w+: /, '').slice(0, 300);
}

// What a step that gave up waiting says, of each way it can (plainly())
export const TIMED_OUT =
    /still showing after|did not load in time|turned up in \d+ seconds|which does not have/;
