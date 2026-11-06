// Choosing several things in a list at once, as a file manager does: a click
// with Ctrl or Cmd (or on a tick) adds or takes away one, Shift adds every
// one between the last clicked and this, in the order the list shows them.
// Pure, so the page keeps the state and these say what a click makes of it.

export type Chosen = {
    // What is chosen, in the order the list shows it
    keys: string[];
    // The one a Shift-click counts from: the last clicked on its own
    anchor: string | null;
};

export const nothingChosen = (): Chosen => ({ keys: [], anchor: null });

/** Only what `order` still shows, in its order. */
export function within(
    keys: readonly string[],
    order: readonly string[],
): string[] {
    const chosen = new Set(keys);

    return order.filter((key) => chosen.has(key));
}

/**
 * What a click on `key` makes of `chosen`. `range`: Shift was held, so
 * everything from the anchor to `key` is added (one with no anchor yet is
 * toggled, and becomes it). Otherwise `key` is added or taken away.
 */
export function clicked(
    chosen: Chosen,
    order: readonly string[],
    key: string,
    range = false,
): Chosen {
    const from = chosen.anchor === null ? -1 : order.indexOf(chosen.anchor);
    const to = order.indexOf(key);

    if (to === -1) {
        return chosen;
    }

    if (range && from !== -1) {
        const between = order.slice(Math.min(from, to), Math.max(from, to) + 1);

        return {
            keys: within([...chosen.keys, ...between], order),
            anchor: chosen.anchor,
        };
    }

    const keys = chosen.keys.includes(key)
        ? chosen.keys.filter((one) => one !== key)
        : within([...chosen.keys, key], order);

    return { keys, anchor: key };
}

/** Everything the list shows, and no more. */
export const everything = (order: readonly string[]): Chosen => ({
    keys: [...order],
    anchor: order[0] ?? null,
});

/** Kept to what the list shows now: one gone from it is chosen no longer. */
export function kept(chosen: Chosen, order: readonly string[]): Chosen {
    const keys = within(chosen.keys, order);

    return {
        keys,
        anchor:
            chosen.anchor !== null && order.includes(chosen.anchor)
                ? chosen.anchor
                : null,
    };
}
