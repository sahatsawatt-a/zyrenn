/**
 * Finding what a step names on a page, the way a person looks: by its role
 * and words, where it was picked from, in the page's frames -- waited for
 * until it turns up, or the step's time is gone.
 */

import { stepMax, waitingOn } from './check-limits.mjs';

/**
 * What a step's target names, found the way a person looks: a button first,
 * then a link, a field, and last any words on the page -- words written just
 * so before ones that only hold them. Something to type into is only ever a
 * field. Answers once one of them is showing, or throws when none turns up.
 */
function candidates(
    page,
    target,
    field = false,
    where = null,
    frame = null,
    nth = 1,
) {
    // Inside a frame of the page -- a card form, an embedded sign-up -- when
    // that is where it was picked from; or a frame itself, looked in
    const root =
        typeof frame === 'string' ? page.frameLocator(frame) : (frame ?? page);
    const fieldsOf = (exact) =>
        root
            .getByLabel(target, { exact })
            .and(root.locator('input, textarea, select, [contenteditable]'))
            .or(root.getByPlaceholder(target, { exact }))
            .or(root.getByRole('textbox', { name: target, exact }))
            .or(root.getByRole('searchbox', { name: target, exact }))
            .or(root.getByRole('combobox', { name: target, exact }))
            // A list nothing names, by the option it shows
            .or(
                root.locator('select').filter({
                    has: root.locator('option:checked', {
                        hasText: exact
                            ? new RegExp(`^\\s*${RegExp.escape(target)}\\s*$`)
                            : target,
                    }),
                }),
            );
    const kinds = (exact) =>
        field
            ? [fieldsOf(exact)]
            : [
                  root.getByRole('button', { name: target, exact }),
                  root.getByRole('link', { name: target, exact }),
                  root.getByRole('checkbox', { name: target, exact }),
                  root.getByRole('radio', { name: target, exact }),
                  root.getByRole('tab', { name: target, exact }),
                  root.getByRole('menuitem', { name: target, exact }),
                  root.getByRole('option', { name: target, exact }),
                  fieldsOf(exact),
                  root.getByText(target, { exact }),
              ];

    // Where it was picked from the page first, when it has no words to go
    // by; then by its words, should the page have changed
    // The 3rd "Add to cart", when said by its words alone
    const which = Math.max(0, (Number(nth) || 1) - 1);

    return [
        ...(where
            ? [root.locator(where).filter({ visible: true }).first()]
            : []),
        ...[...kinds(true), ...kinds(false)].map((one) =>
            one.filter({ visible: true }).nth(which),
        ),
    ];
}

/**
 * What a step's target names, found the way a person looks: a button first,
 * then a link, a field, and last any words on the page -- words written just
 * so before ones that only hold them. Something to type into is only ever a
 * field. Answers once one of them is showing, or throws when none turns up.
 */
export async function locate(
    page,
    target,
    field = false,
    where = null,
    frame = null,
    nth = 1,
) {
    const order = candidates(page, target, field, where, frame, nth);
    const began = Date.now();
    const deadline = began + stepMax();

    // Found at once, as most are: no wait to speak of
    for (const one of order) {
        if (await one.count().catch(() => 0)) {
            return one;
        }
    }

    return waitingOn(() =>
        lookFor(page, order, began, deadline, target, field, frame, nth),
    );
}

/** locate()'s waiting part: looked for again until it turns up, or the time is gone. */
async function lookFor(
    page,
    order,
    began,
    deadline,
    target,
    field,
    frame,
    nth,
) {
    do {
        for (const one of order) {
            if (await one.count().catch(() => 0)) {
                return one;
            }
        }

        // Not on the page itself after a moment: in one of its frames, for
        // a step written without saying which
        if (!frame && Date.now() - began > 1500) {
            for (const inside of page
                .frames()
                .filter((one) => one.parentFrame() === page.mainFrame())
                .slice(0, 8)) {
                for (const one of candidates(
                    page,
                    target,
                    field,
                    null,
                    inside,
                    nth,
                )) {
                    if (await one.count().catch(() => 0)) {
                        return one;
                    }
                }
            }
        }

        await page.waitForTimeout(150);
    } while (Date.now() < deadline);

    throw new Error(`Timeout ${stepMax()}ms exceeded`);
}

/** Whether `step`'s target -- by its words, or its selector -- shows now, without waiting for it. */
export async function foundNow(page, step) {
    for (const one of candidates(
        page,
        step.target,
        false,
        step.selector ?? null,
        step.frame ?? null,
        step.nth ?? 1,
    )) {
        if (await one.count().catch(() => 0)) {
            return true;
        }
    }

    return false;
}

/**
 * Looks for `step`'s target from now on, while something else goes on -- a
 * caption being read, the pause after a step -- and says whether it showed
 * at any moment: `stop()` ends the looking and answers. So a message that
 * comes and goes in that while is still seen by the "see" that follows.
 */
export function watchFor(page, step) {
    let seen = false;
    let going = true;
    const looking = (async () => {
        while (going && !seen) {
            seen = await foundNow(page, step);

            if (!seen) {
                await page.waitForTimeout(100).catch(() => {
                    going = false;
                });
            }
        }
    })();

    return {
        stop: async () => {
            going = false;
            await looking.catch(() => {});

            return seen;
        },
    };
}

/** Whether anything showing goes by `target` now, without waiting for it. */
export async function showingNow(page, target, frame = null) {
    for (const one of candidates(page, target, false, null, frame)) {
        if (await one.count().catch(() => 0)) {
            return true;
        }
    }

    return false;
}
