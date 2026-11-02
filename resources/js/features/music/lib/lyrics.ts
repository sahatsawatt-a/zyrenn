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

// ------------------------------------------------- Fitted to the song

/** A run of lines in one part, as they were written. */
export type LyricGroup = {
    part: string;
    from: number;
    count: number;
    /** A part sung again later, word for word: most likely a chorus. */
    repeated: boolean;
};

/** A section of the song, in beats along it. */
export type SongSpan = { name: string; bar: number; toBar: number };

const SILENT = /intro|break|interlude|solo|instrument|outro|ending|ท่อนดนตรี/iu;
const CHORUS = /chorus|hook|refrain|ฮุค|ฮุก|คอรัส/iu;
const PLAIN_VERSE = /verse|pre|ท่อน/iu;
const AUTO_PART = /^Part \d+$/;

const named = (part: string) => !!part && !AUTO_PART.test(part);
const bare = (name: string) =>
    name
        .toLowerCase()
        .replace(/[\d\s]+/g, ' ')
        .trim();

/** The lines in runs by part, each said whether it is sung again. */
export function groupsOf(lines: Lyric[]): LyricGroup[] {
    const groups: LyricGroup[] = [];

    lines.forEach((line, at) => {
        const part = line.part ?? '';
        const last = groups[groups.length - 1];

        if (last && last.part === part) {
            last.count++;
        } else {
            groups.push({ part, from: at, count: 1, repeated: false });
        }
    });

    const words = groups.map((group) =>
        lines
            .slice(group.from, group.from + group.count)
            .map((line) => line.text)
            .join('\n'),
    );
    groups.forEach((group, at) => {
        group.repeated = words.filter((one) => one === words[at]).length > 1;
    });

    return groups;
}

/** The song's sections with where each ends; the whole song if it has none. */
export function spansOf(
    sections: { bar: number; name: string }[],
    bars: number,
): SongSpan[] {
    const sorted = [...sections]
        .filter((one) => one.bar <= bars)
        .sort((a, b) => a.bar - b.bar);

    return sorted.length
        ? sorted.map((one, at) => ({
              name: one.name,
              bar: one.bar,
              toBar: (sorted[at + 1]?.bar ?? bars + 1) - 1,
          }))
        : [{ name: 'The whole song', bar: 1, toBar: bars }];
}

/**
 * Which section each group goes to (an index into `spans`), in order along
 * the song: named parts to sections of that name, parts sung again to
 * choruses, the rest to verses, leaving out sections nobody sings in unless
 * there are no others; a section may hold more than one part, and may be left
 * without words. The cheapest way through, so one odd part doesn't push all
 * those after it into the wrong places.
 */
export function planFit(groups: LyricGroup[], spans: SongSpan[]): number[] {
    const sung = spans
        .map((span, at) => ({ span, at }))
        .filter(({ span }) => !SILENT.test(span.name));
    const usable = sung.length ? sung : spans.map((span, at) => ({ span, at }));
    const memo = new Map<string, { cost: number; path: number[] }>();

    const fits = (group: LyricGroup, span: SongSpan) => {
        if (named(group.part)) {
            if (bare(group.part) === bare(span.name)) {
                return -1;
            }

            return CHORUS.test(group.part) === CHORUS.test(span.name) ? 0.8 : 2;
        }

        if (group.repeated) {
            return CHORUS.test(span.name) ? 0 : 1.2;
        }

        return CHORUS.test(span.name)
            ? 1
            : PLAIN_VERSE.test(span.name)
              ? 0
              : 0.3;
    };

    const walk = (g: number, s: number): { cost: number; path: number[] } => {
        const key = `${g}:${s}`;
        const known = memo.get(key);

        if (known) {
            return known;
        }

        const here = usable[s];
        const after = (from: number) => (usable.length - from) * 0.25;
        const cost = fits(groups[g], here.span);
        let best: { cost: number; path: number[] };

        if (g === groups.length - 1) {
            best = { cost: cost + after(s + 1), path: [here.at] };
        } else {
            const share = walk(g + 1, s);
            best = {
                cost: cost + 0.9 + share.cost,
                path: [here.at, ...share.path],
            };

            if (s + 1 < usable.length) {
                const on = walk(g + 1, s + 1);

                if (cost + on.cost <= best.cost) {
                    best = {
                        cost: cost + on.cost,
                        path: [here.at, ...on.path],
                    };
                }
            }
        }

        // Or this section is left without words
        if (s + 1 < usable.length) {
            const skip = walk(g, s + 1);
            const left = /bridge|สะพาน/iu.test(here.span.name) ? 0.3 : 1;

            if (skip.cost + left < best.cost) {
                best = { cost: skip.cost + left, path: skip.path };
            }
        }

        memo.set(key, best);

        return best;
    };

    return groups.length && usable.length ? walk(0, 0).path : [];
}

/**
 * `lines` placed by a plan (a section for each group, or -1 for none): each
 * section's lines evenly over its bars, on the beat. A part with no name of
 * its own takes its section's.
 */
export function applyFit(
    lines: Lyric[],
    groups: LyricGroup[],
    plan: number[],
    spans: SongSpan[],
    beats: number,
): Lyric[] {
    const out = lines.map((line) => ({ ...line }));

    spans.forEach((span, at) => {
        const members = groups.flatMap((group, g) =>
            plan[g] === at
                ? out.slice(group.from, group.from + group.count)
                : [],
        );
        const start = (span.bar - 1) * beats;
        const room = (span.toBar - span.bar + 1) * beats;

        members.forEach((line, n) => {
            line.t = Math.round(start + (n * room) / members.length);
        });
    });
    groups.forEach((group, g) => {
        for (let i = group.from; i < group.from + group.count; i++) {
            if (plan[g] < 0) {
                out[i].t = null;
            } else if (!named(group.part) && spans[plan[g]]) {
                out[i].part = spans[plan[g]].name;
            }
        }
    });

    return out;
}
