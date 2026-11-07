/**
 * Names offered as one is typed, and the one a slip was likely meant to be:
 * shared by the formula boxes (a design's sizes, a table's fields).
 */

/** Edits apart, for "did you mean": how many letters to change, add or take away. */
export const distance = (a: string, b: string): number => {
    const row = Array.from({ length: b.length + 1 }, (_, i) => i);

    for (let i = 1; i <= a.length; i++) {
        let last = row[0];
        row[0] = i;

        for (let j = 1; j <= b.length; j++) {
            const kept = row[j];
            row[j] = Math.min(
                row[j] + 1,
                row[j - 1] + 1,
                last +
                    (a[i - 1].toLowerCase() === b[j - 1].toLowerCase() ? 0 : 1),
            );
            last = kept;
        }
    }

    return row[b.length];
};

/** The name among `names` that `word` was most likely meant to be, or null. */
export function closestName(word: string, names: string[]): string | null {
    let best: string | null = null;
    // A slip or two -- two letters swapped is two -- more for a longer word
    let least = Math.max(1, Math.floor(word.length / 3)) + 1.5;

    for (const name of names) {
        const apart = name.toLowerCase().startsWith(word.toLowerCase())
            ? 0.5
            : distance(word, name);

        if (apart < least) {
            least = apart;
            best = name;
        }
    }

    return best;
}

/**
 * The names that go on from what is typed, any case: those starting with it
 * first, then those holding it, at most `most` -- never the word itself.
 */
export function startingWith(
    names: string[],
    typed: string,
    most = 6,
): string[] {
    const low = typed.toLowerCase();

    if (!low) {
        return [];
    }

    const starts = names.filter(
        (name) => name.toLowerCase().startsWith(low) && name !== typed,
    );
    const holds = names.filter(
        (name) =>
            !name.toLowerCase().startsWith(low) &&
            name.toLowerCase().includes(low),
    );

    return [...starts, ...holds].slice(0, most);
}
