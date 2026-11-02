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

/** What a part most likely is, from how its words come back. */
export type PartRole = 'verse' | 'pre' | 'chorus';

/** A run of lines in one part, as they were written. */
export type LyricGroup = {
    part: string;
    from: number;
    count: number;
    /** Most of its words are sung again elsewhere. */
    repeated: boolean;
    role: PartRole;
    /** Parts sharing most of their words have the same one. */
    family: number;
    /** Goes on from the part before: the same chorus, split by a blank line. */
    continues: boolean;
};

/** A section of the song, in bars. */
export type SongSpan = { name: string; bar: number; toBar: number };

const SILENT = /intro|break|interlude|solo|instrument|outro|ending|ท่อนดนตรี/iu;
const CHORUS = /chorus|hook|refrain|ฮุค|ฮุก|คอรัส/iu;
const PRE = /pre|ก่อนฮุค/iu;
const OPTIONAL = /bridge|สะพาน/iu;
const AUTO_PART = /^Part \d+$/;
/** A line in brackets is an echo, sung over the end of the line before. */
const ECHO = /^[(（].*[)）]$/u;

const named = (part: string) => !!part && !AUTO_PART.test(part);
const isPre = (name: string) => PRE.test(name) && !/^chorus/iu.test(name);
const isChorus = (name: string) => CHORUS.test(name) && !isPre(name);

/** Of sections left without words, the choruses: a part may be misplaced. */
export const choruses = (names: string[]) => [
    ...new Set(names.filter(isChorus)),
];
const bare = (name: string) =>
    name
        .toLowerCase()
        .replace(/[\d\s]+/g, ' ')
        .trim();
const isEcho = (line: Lyric) => ECHO.test(line.text);

/**
 * The lines in runs by part, each said what it most likely is: a part whose
 * lines mostly come back elsewhere is a repeat, parts sharing words one family,
 * and of two families back to back the first leads into the second -- a
 * pre-chorus, then the chorus. One alone is the chorus.
 */
export function groupsOf(lines: Lyric[]): LyricGroup[] {
    const groups: LyricGroup[] = [];

    lines.forEach((line, at) => {
        const part = line.part ?? '';
        const last = groups[groups.length - 1];

        if (last && last.part === part) {
            last.count++;
        } else {
            groups.push({
                part,
                from: at,
                count: 1,
                repeated: false,
                role: 'verse',
                family: groups.length,
                continues: false,
            });
        }
    });

    const words = groups.map((group) =>
        lines
            .slice(group.from, group.from + group.count)
            .filter((line) => !isEcho(line))
            .map((line) => line.text),
    );
    const shared = (a: string[], b: string[]) =>
        a.filter((word) => b.includes(word)).length;

    // Over half of one's lines in another: the same words come back
    const root = (at: number): number =>
        groups[at].family === at ? at : root(groups[at].family);

    groups.forEach((group, a) => {
        groups.forEach((other, b) => {
            if (a !== b && shared(words[a], words[b]) * 2 > words[a].length) {
                group.repeated = true;
                other.repeated = true;
                groups[Math.max(root(a), root(b))].family = Math.min(
                    root(a),
                    root(b),
                );
            }
        });
    });
    groups.forEach((group, at) => {
        group.family = root(at);
    });
    // Same family, but none of the same lines as the part just before: more
    // of it, where the same lines again would be the chorus sung once more
    groups.forEach((group, at) => {
        const before = groups[at - 1];

        group.continues =
            !!before &&
            group.repeated &&
            before.repeated &&
            group.family === before.family &&
            shared(words[at], words[at - 1]) === 0;
    });

    // A family that runs straight into a different one leads into it
    const leads = new Set<number>();

    groups.forEach((group, at) => {
        const next = groups[at + 1];

        if (group.repeated && next?.repeated && next.family !== group.family) {
            leads.add(group.family);
        }
    });
    groups.forEach((group) => {
        group.role = !group.repeated
            ? 'verse'
            : leads.has(group.family)
              ? 'pre'
              : 'chorus';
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
 * the song: named parts to sections of that name, choruses to choruses, the
 * rest to verses, leaving out sections nobody sings in unless there are no
 * others; a section may hold more than one part, and may be left without
 * words. The cheapest way through, so one odd part doesn't push all those
 * after it into the wrong places.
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

            return isChorus(group.part) === isChorus(span.name) ? 0.8 : 2;
        }

        const chorus = isChorus(span.name);
        const pre = isPre(span.name);

        if (group.role === 'chorus') {
            return chorus ? 0 : pre ? 1.5 : 1.5;
        }

        if (group.role === 'pre') {
            return pre ? 0 : chorus ? 1 : 1.2;
        }

        return chorus ? 1.5 : pre ? 0.5 : OPTIONAL.test(span.name) ? 0.4 : 0;
    };

    // What it costs to leave a section without words
    const without = (name: string) =>
        isPre(name) || OPTIONAL.test(name) ? 0.2 : isChorus(name) ? 1.5 : 1;

    const walk = (g: number, s: number): { cost: number; path: number[] } => {
        const key = `${g}:${s}`;
        const known = memo.get(key);

        if (known) {
            return known;
        }

        const here = usable[s];
        const cost = fits(groups[g], here.span);
        let best: { cost: number; path: number[] };

        if (g === groups.length - 1) {
            best = {
                cost: cost + (usable.length - s - 1) * 0.25,
                path: [here.at],
            };
        } else {
            // Sharing this section with the next part: costs nothing if it
            // goes on with more of the same chorus
            const share = walk(g + 1, s);
            best = {
                cost:
                    cost + (groups[g + 1].continues ? -0.5 : 0.9) + share.cost,
                path: [here.at, ...share.path],
            };

            if (s + 1 < usable.length) {
                const on = walk(g + 1, s + 1);

                if (cost + on.cost < best.cost) {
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
            const left = without(here.span.name);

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
 * Where each line of a section starts: all but echoes share its bars evenly,
 * on the beat; an echo comes half a slot after the line before it. Answers
 * those lines' places by their index, and how long a slot is, in beats.
 */
function slots(
    members: { index: number; line: Lyric }[],
    span: SongSpan,
    beats: number,
) {
    const start = (span.bar - 1) * beats;
    const room = (span.toBar - span.bar + 1) * beats;
    const echo = (at: number) => at > 0 && isEcho(members[at].line);
    const sung = members.filter((_, at) => !echo(at)).length;
    const slot = room / Math.max(1, sung);
    const places = new Map<number, number>();
    let n = 0;
    let last = start;

    members.forEach(({ index }, at) => {
        if (echo(at)) {
            places.set(index, Math.round((last + slot / 2) * 4) / 4);
        } else {
            last = Math.round(start + n++ * slot);
            places.set(index, last);
        }
    });

    return { places, slot };
}

/** The lines going to section `at` by a plan, in order. */
const membersOf = (
    lines: Lyric[],
    groups: LyricGroup[],
    plan: number[],
    at: number,
) =>
    groups.flatMap((group, g) =>
        plan[g] === at
            ? Array.from({ length: group.count }, (_, i) => ({
                  index: group.from + i,
                  line: lines[group.from + i],
              }))
            : [],
    );

/**
 * `lines` placed by a plan (a section for each group, or -1 for none). A part
 * with no name of its own takes its section's.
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
        slots(membersOf(lines, groups, plan, at), span, beats).places.forEach(
            (t, index) => {
                out[index].t = t;
            },
        );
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

/** Where a part goes by a plan: its own bars, and the beats each line gets. */
export function partPlace(
    lines: Lyric[],
    groups: LyricGroup[],
    plan: number[],
    spans: SongSpan[],
    beats: number,
    g: number,
): { fromBar: number; toBar: number; slot: number } | null {
    const span = spans[plan[g]];

    if (!span) {
        return null;
    }

    const { places, slot } = slots(
        membersOf(lines, groups, plan, plan[g]),
        span,
        beats,
    );
    const group = groups[g];
    const first = places.get(group.from) ?? 0;
    const last = places.get(group.from + group.count - 1) ?? first;

    return {
        fromBar: Math.floor(first / beats) + 1,
        toBar: Math.min(span.toBar, Math.ceil((last + slot) / beats)),
        slot,
    };
}
