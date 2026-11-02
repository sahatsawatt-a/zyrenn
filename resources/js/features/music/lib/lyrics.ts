import type { Lyric } from './song';

// The words to sing as text and back: a line each, "[Chorus]" starting a part
// and a blank line starting one that has no name yet; a line kept as it was
// keeps its place. And placing them: by a place typed as "17.3" (bar and
// beat), or spread evenly over the bars. App\Support\Music\SongContent::lyrics
// keeps them in the same order (ordered, below).

const HEADING = /^\[(.+)\]$/u;
const MOST_PART = 60;

/** The lines written in `text`, each keeping the place it had if unchanged. */
export function readLyrics(text: string, before: Lyric[]): Lyric[] {
    const left = [...before];
    const lines: Lyric[] = [];
    // Which line of `before` each came from, if any
    const from: number[] = [];
    let part: string | undefined;
    let blank = false;

    for (const raw of text.split('\n')) {
        const words = raw.trim();

        if (!words) {
            blank = lines.length > 0;
            continue;
        }

        const heading = HEADING.exec(words);

        if (heading) {
            part = heading[1].trim().slice(0, MOST_PART);
            blank = false;
            continue;
        }

        if (blank) {
            part = `Part ${new Set(lines.map((one) => one.part ?? '')).size + 1}`;
            blank = false;
        }

        // The same line in the same part first: a chorus sung twice keeps each place
        const found = left.findIndex(
            (one) => one.text === words && one.part === part,
        );
        const same =
            found >= 0 ? found : left.findIndex((one) => one.text === words);
        const kept = same >= 0 ? left.splice(same, 1)[0] : null;

        from.push(kept ? before.indexOf(kept) : -1);
        lines.push({
            text: words,
            t: kept?.t ?? null,
            ...(part ? { part } : {}),
        });
    }

    // A line reworded takes the place of the one it replaced: the next old
    // line after the one before it, in its part, that nothing else kept
    lines.forEach((line, at) => {
        const old = before[(from[at - 1] ?? -1) + 1];

        if (
            from[at] < 0 &&
            old &&
            left.includes(old) &&
            old.part === line.part
        ) {
            line.t = old.t;
            from[at] = before.indexOf(old);
            left.splice(left.indexOf(old), 1);
        }
    });

    return lines;
}

/** The lines as text, each part under its name, a blank line between. */
export function writeLyrics(lines: Lyric[]): string {
    const out: string[] = [];
    let part: string | undefined;

    lines.forEach((line, at) => {
        if (line.part !== part) {
            if (at > 0) {
                out.push('');
            }

            if (line.part) {
                out.push(`[${line.part}]`);
            }

            part = line.part;
        }

        out.push(line.text);
    });

    return out.join('\n');
}

/**
 * In the order they are sung: those placed by their places, one waiting to be
 * placed staying after the line it was written after.
 */
export function ordered(lines: Lyric[]): Lyric[] {
    const groups: Lyric[][] = [];

    for (const line of lines) {
        if (line.t === null && groups.length) {
            groups[groups.length - 1].push(line);
        } else {
            groups.push([line]);
        }
    }

    const start = (group: Lyric[]) => group[0].t ?? -1;

    return groups
        .map((group, at) => ({ group, at }))
        .sort((a, b) => start(a.group) - start(b.group) || a.at - b.at)
        .flatMap(({ group }) => group);
}

/** "12.4.75" for beat 4.75 of bar 12, from beats along the song. */
export function placeOf(t: number, beats: number): string {
    const bar = Math.floor(t / beats) + 1;
    const beat = Math.round(((t % beats) + 1) * 1000) / 1000;

    return `${bar}.${beat}`;
}

/** Beats along the song from "12", "12.4" or "12.4.75"; null if it isn't one. */
export function readPlace(said: string, beats: number): number | null {
    const m = /^(\d+)(?:\.(\d+(?:\.\d+)?))?$/.exec(said.trim());

    if (!m || Number(m[1]) < 1) {
        return null;
    }

    const beat = m[2] === undefined ? 1 : Number(m[2]);

    return beat >= 1 && beat < beats + 1
        ? (Number(m[1]) - 1) * beats + beat - 1
        : null;
}

/**
 * `lines` with those of `part` (all, if null) placed one after another: the
 * first at `fromBar`, one every `everyBars` bars.
 */
export function spread(
    lines: Lyric[],
    part: string | null,
    fromBar: number,
    everyBars: number,
    beats: number,
): Lyric[] {
    let next = 0;

    return lines.map((line) =>
        part === null || (line.part ?? '') === part
            ? {
                  ...line,
                  t: (fromBar - 1 + everyBars * next++) * beats,
              }
            : line,
    );
}

/** The parts the lines are in, in order; a line in none is under "". */
export const partsOf = (lines: Lyric[]) => [
    ...new Set(lines.map((line) => line.part ?? '')),
];
