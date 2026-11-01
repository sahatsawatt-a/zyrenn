/**
 * What can be gone by on a page, read inside the page itself (page.evaluate):
 * its fields, buttons, links and short pieces of writing, where each one is,
 * and the frames it holds.
 */

/**
 * What can be gone by on the page, as a step names it -- each field by its
 * label or placeholder, each button and link by its words, and short pieces
 * of writing -- where each one is on the page, and how many share a name.
 * Run in the page.
 */
export const thingsOnPage = () => {
    const clean = (text) => (text ?? '').replace(/\s+/g, ' ').trim();
    // The page and every open shadow root in it: a site built of web
    // components keeps its buttons and fields in those
    const roots = [document];

    for (let at = 0; at < roots.length && roots.length < 500; at++) {
        for (const element of roots[at].querySelectorAll('*')) {
            if (element.shadowRoot) {
                roots.push(element.shadowRoot);
            }
        }
    }

    const deepAll = (selector) =>
        roots.flatMap((root) => [...root.querySelectorAll(selector)]);
    // What holds it, out of a shadow root to its host
    const upOf = (node) =>
        node.parentElement ??
        (node.parentNode instanceof ShadowRoot ? node.parentNode.host : null);
    const showing = (element) => {
        const box = element.getBoundingClientRect();
        const style = getComputedStyle(element);

        // See-through still counts, as it does for a step: a tick box drawn
        // by the page over a real one is often an invisible input. A closed
        // menu -- slid off the side, or marked hidden -- is not showing.
        if (
            box.width <= 2 ||
            box.height <= 2 ||
            style.visibility === 'hidden' ||
            box.right <= 0 ||
            box.left >= innerWidth ||
            element.closest('[aria-hidden="true"], [inert]')
        ) {
            return false;
        }

        // Covered by something drawn over it -- a dropdown, a dialog -- is
        // not showing either: what is on top at its middle is it, inside it,
        // around it, or its label. Only what is on screen can be asked; what
        // is further down the page is taken as it is.
        const x = Math.min(
            innerWidth - 1,
            Math.max(0, box.left + box.width / 2),
        );
        const y = box.top + box.height / 2;

        if (y < 0 || y >= innerHeight) {
            return true;
        }

        // Asked of its own root, so a thing in a shadow root is not taken
        // as covered by the component it is in
        const root = element.getRootNode();
        const top = (root.elementFromPoint ? root : document).elementFromPoint(
            x,
            y,
        );

        return (
            !top ||
            element.contains(top) ||
            top.contains(element) ||
            [...(element.labels ?? [])].some((label) => label.contains(top))
        );
    };
    const labelOf = (element) => {
        const aria = element.getAttribute('aria-label');

        if (clean(aria)) {
            return clean(aria);
        }

        const by = element.getAttribute('aria-labelledby');
        const named = by
            ? clean(
                  by
                      .split(/\s+/)
                      .map(
                          (id) =>
                              (
                                  element.getRootNode().getElementById?.(id) ??
                                  document.getElementById(id)
                              )?.textContent,
                      )
                      .join(' '),
              )
            : '';

        if (named) {
            return named;
        }

        const home = element.getRootNode();
        const forIt = element.id
            ? (home.querySelector ? home : document).querySelector(
                  `label[for="${CSS.escape(element.id)}"]`,
              )
            : null;

        const label = forIt ?? element.closest('label');

        if (!label) {
            return '';
        }

        // A label around its list or box: its own words, not the options in it
        const words = label.cloneNode(true);
        words
            .querySelectorAll('select, textarea, datalist')
            .forEach((inner) => inner.remove());

        return clean(words.textContent);
    };
    const things = [];
    // Where something is in the page, as a CSS path -- for what has no
    // words to be found by: a picture, a dropdown nothing names
    const pathOf = (element) => {
        const parts = [];
        const root = element.getRootNode();

        for (
            let node = element;
            node && node !== document.body && node.parentNode !== null;
            node = node.parentElement
        ) {
            if (
                node.id &&
                /^[A-Za-z][\w-]*$/.test(node.id) &&
                root.querySelectorAll(`#${CSS.escape(node.id)}`).length === 1
            ) {
                parts.unshift(`#${CSS.escape(node.id)}`);
                break;
            }

            const tag = node.tagName.toLowerCase();
            const same = [...(node.parentNode?.children ?? [])].filter(
                (other) => other.tagName === node.tagName,
            );
            parts.unshift(
                same.length > 1
                    ? `${tag}:nth-of-type(${same.indexOf(node) + 1})`
                    : tag,
            );

            if (!node.parentElement) {
                break;
            }
        }

        const inside = parts.join(' > ');

        // In a shadow root: where its host is, then where it is in there
        // (a step's locator looks into shadow roots)
        if (root instanceof ShadowRoot) {
            return `${pathOf(root.host)} ${inside}`;
        }

        return parts[0]?.startsWith('#') ? inside : `body > ${inside}`;
    };

    // What a picture with no words of its own is near: the first words of
    // what holds it, e.g. a search result's title
    const besideOf = (element) => {
        for (
            let node = upOf(element);
            node && node !== document.body;
            node = upOf(node)
        ) {
            const words = clean(node.innerText).split('\n')[0];

            if (words) {
                return words.slice(0, 40);
            }
        }

        return '';
    };

    // Each thing, and the element it is, for those that share a name
    const elements = [];
    const add = (
        kind,
        element,
        name,
        where = null,
        drawn = element,
        more = {},
    ) => {
        name = clean(name).slice(0, 80);

        if (!name || things.length >= 400) {
            return;
        }

        // Up to fifty that share a name -- a list of results each with its
        // "comments" -- as many as a step can tell apart
        if (
            things.filter((thing) => thing.kind === kind && thing.name === name)
                .length >= 50
        ) {
            return;
        }

        const box = drawn.getBoundingClientRect();
        elements.push(element);
        things.push({
            kind,
            name,
            count: 1,
            ...(where ? { selector: where } : {}),
            ...more,
            box: {
                x: Math.round(box.left + scrollX),
                y: Math.round(box.top + scrollY),
                w: Math.round(box.width),
                h: Math.round(box.height),
            },
        });
    };

    // What a field is for, when nothing names it
    const FIELD_SAID = {
        range: 'Slider',
        date: 'Date',
        time: 'Time',
        'datetime-local': 'Date and time',
        month: 'Month',
        week: 'Week',
        color: 'Colour',
        file: 'File',
        number: 'Number',
        email: 'Email',
        password: 'Password',
        search: 'Search',
    };

    for (const element of deepAll(
        'input, textarea, select, [contenteditable="true"], [role="textbox"], [role="searchbox"], [role="combobox"]',
    )) {
        const type = (element.getAttribute('type') ?? '').toLowerCase();

        if (type === 'hidden') {
            continue;
        }

        if (!showing(element)) {
            // A file field hidden behind its own button or label: where
            // that is, as a person sees it
            const label = element.labels?.[0];

            if (type === 'file' && label && showing(label)) {
                add(
                    'file',
                    element,
                    labelOf(element) || 'Choose a file',
                    pathOf(element),
                    label,
                );
            }

            // A dropdown drawn by the site around a field too narrow to see
            // (a search-as-you-type one): the box it shows, by what is in it
            if (element.matches('[role="combobox"]')) {
                let box = element.parentElement;

                for (let up = 0; box && up < 4; up++, box = box.parentElement) {
                    const { width, height } = box.getBoundingClientRect();

                    if (width >= 40 && height >= 20) {
                        break;
                    }
                }

                if (box && showing(box)) {
                    add(
                        'button',
                        box,
                        labelOf(element) ||
                            clean(box.innerText).split('\n')[0] ||
                            'A dropdown',
                        pathOf(box),
                    );
                }
            }

            continue;
        }

        if (['submit', 'button', 'reset'].includes(type)) {
            add('button', element, element.value || labelOf(element));
        } else if (['checkbox', 'radio'].includes(type)) {
            add(type, element, labelOf(element));
        } else if (element instanceof HTMLSelectElement) {
            // A list the browser draws itself, outside the page: its options
            // are listed here to choose from, as no picture can show them
            const named = labelOf(element) || element.getAttribute('title');
            const chosen = clean(element.selectedOptions[0]?.textContent);
            add(
                'list',
                element,
                named || chosen,
                named ? null : pathOf(element),
                element,
                {
                    options: [...element.options]
                        .filter((option) => !option.disabled)
                        .map((option) => clean(option.textContent))
                        .filter(Boolean)
                        .slice(0, 500),
                    chosen,
                },
            );
        } else {
            const named =
                labelOf(element) ||
                element.getAttribute('placeholder') ||
                element.getAttribute('title');
            // A slider's ends, a date's form: what to type into it
            const more =
                element instanceof HTMLInputElement && FIELD_SAID[type]
                    ? {
                          input: type,
                          ...(type === 'range'
                              ? {
                                    min: element.min || '0',
                                    max: element.max || '100',
                                }
                              : {}),
                      }
                    : {};
            const kind = type === 'file' ? 'file' : 'field';

            if (named) {
                add(kind, element, named, null, element, more);
            } else if (
                element.matches('[role="combobox"]') &&
                clean(element.innerText)
            ) {
                // A dropdown the site draws, nothing names: by what it shows,
                // and where it is -- its menu opens on the page, to click on
                add('button', element, element.innerText, pathOf(element));
            } else {
                // Nothing names it: by what it is and what it is beside, and
                // found by where it is
                const beside = besideOf(element);
                const said =
                    FIELD_SAID[type] ??
                    (element.matches('[role="combobox"]') ? 'Dropdown' : 'Box');
                add(
                    kind,
                    element,
                    beside ? `${said} beside "${beside}"` : said,
                    pathOf(element),
                    element,
                    more,
                );
            }
        }
    }

    for (const element of deepAll(
        'button, [role="button"], a[href], [role="link"], [role="tab"], [role="menuitem"], [role="option"]',
    )) {
        if (!showing(element)) {
            continue;
        }

        // No words of its own -- a thumbnail, a placeholder, a bare icon:
        // a picture, named by what its picture says, its tooltip, or what
        // it is beside, and found by where it is
        if (!clean(element.innerText) && !labelOf(element)) {
            const box = element.getBoundingClientRect();
            const drawn = element.querySelector(
                'img, svg[role="img"], [role="img"]',
            );
            const said = clean(
                drawn?.getAttribute('alt') ||
                    drawn?.getAttribute('aria-label') ||
                    element.getAttribute('title'),
            );
            const beside = besideOf(element);
            const larger =
                drawn && drawn.getBoundingClientRect().height > box.height
                    ? drawn
                    : element;
            const shown = larger.getBoundingClientRect();

            if (shown.width >= 24 && shown.height >= 24) {
                add(
                    'picture',
                    element,
                    said ||
                        (beside ? `Picture beside "${beside}"` : 'A picture'),
                    pathOf(element),
                    // Drawn where the picture is, when that is larger
                    larger,
                );
            }

            continue;
        }

        {
            add(
                element.matches('a, [role="link"]')
                    ? 'link'
                    : element.matches(
                            '[role="tab"], [role="menuitem"], [role="option"]',
                        )
                      ? 'tab'
                      : 'button',
                element,
                // As it reads on screen, the gaps between its parts kept
                labelOf(element) ||
                    element.innerText ||
                    element.textContent ||
                    element.getAttribute('title'),
            );
        }
    }

    // Pictures standing on their own that say what they are: ones to
    // expect to see (one in a link or button is listed with it, above)
    for (const element of deepAll('img, svg[role="img"], [role="img"]')) {
        const box = element.getBoundingClientRect();
        const said = clean(
            element.getAttribute('alt') ||
                element.getAttribute('aria-label') ||
                element.getAttribute('title'),
        );

        if (
            box.width >= 24 &&
            box.height >= 24 &&
            said &&
            showing(element) &&
            !element.closest('a[href], button, [role="button"], [role="link"]')
        ) {
            add('picture', element, said, pathOf(element));
        }
    }

    // Writing of its own, not a button's or a link's
    for (const element of deepAll(
        'h1, h2, h3, h4, h5, h6, p, li, label, td, th, dt, dd, span, div, strong, em, b, i, u, small, mark, code, pre, blockquote, figcaption, caption, legend, output, time, section, article, main, header, footer, aside, nav, body',
    )) {
        if (
            !showing(element) ||
            element.closest('button, a, [role="button"], [role="link"]')
        ) {
            continue;
        }

        const own = clean(
            [...element.childNodes]
                .filter((node) => node.nodeType === Node.TEXT_NODE)
                .map((node) => node.textContent)
                .join(' '),
        );

        // Words, not only marks: "|" or "( )" between links is not writing
        if (own.length >= 2 && own.length <= 80 && /[\p{L}\p{N}]/u.test(own)) {
            add('words', element, own);
        }
    }

    // Those that share a name: which one each is, and where, so a step can
    // go to the one picked rather than the first
    things.forEach((thing, at) => {
        const same = things.filter(
            (other) => other.kind === thing.kind && other.name === thing.name,
        );

        if (same.length > 1) {
            thing.count = same.length;
            thing.nth = same.indexOf(thing) + 1;
            thing.selector ??= pathOf(elements[at]);
        }
    });

    return {
        things,
        // The frames showing on it, for what is in them to be listed too
        frames: [...document.querySelectorAll('iframe')]
            .map((iframe, index) => {
                const box = iframe.getBoundingClientRect();

                return box.width >= 40 && box.height >= 24 && showing(iframe)
                    ? {
                          index,
                          path: pathOf(iframe),
                          x: Math.round(box.left + scrollX + iframe.clientLeft),
                          y: Math.round(box.top + scrollY + iframe.clientTop),
                          w: iframe.clientWidth,
                          h: iframe.clientHeight,
                      }
                    : null;
            })
            .filter(Boolean),
        scroll: { x: scrollX, y: scrollY },
        height: document.documentElement.scrollHeight,
    };
};
