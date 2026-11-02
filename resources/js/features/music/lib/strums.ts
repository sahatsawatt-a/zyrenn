import { readChord } from './chords';
import type { Note } from './song';
import data from './strums.json';

// Chords played the ways a guitar or a bass plays them, from a pattern a
// bar long written as text (strums.json says how): strummed down and up
// across a real guitar shape, picked string by string, or a bass line on
// the roots, fifths and walks between. How hard -- intensity -- makes it
// louder, its accents stronger, its strums quicker and fuller.
// App\Support\Music\Strums writes the same notes from the same text; both
// are tested on tests/fixtures/strums.json.

export type PatternKind = 'strum' | 'pick' | 'bass' | 'comp';

export type PatternOptions = {
    /** Milliseconds between strings in a strum. */
    speed?: number;
    /** Which strings a strum hits: all, the low three, or the high four. */
    strings?: 'all' | 'low' | 'high';
    /** How long notes last: ringing on, until the next hit, or cut short. */
    ring?: 'ring' | 'next' | 'short';
    /** How hard it is played, 0 to 1. */
    intensity?: number;
};

export type Pattern = PatternOptions & {
    kind: PatternKind;
    text: string;
    name?: string;
};

export const PRESETS: Record<
    PatternKind,
    (PatternOptions & { name: string; text: string })[]
> = data as never;

/** A preset by its name (any case), or the text itself as a pattern. */
export function patternOf(
    kind: PatternKind,
    said: string,
    options: PatternOptions = {},
): Pattern {
    const preset = PRESETS[kind].find(
        (one) => one.name.toLowerCase() === said.trim().toLowerCase(),
    );

    return {
        kind,
        ...(preset ?? { text: said.trim() }),
        ...stripUndefined(options),
    };
}

const stripUndefined = (options: PatternOptions) =>
    Object.fromEntries(
        Object.entries(options).filter(([, value]) => value !== undefined),
    );

// ------------------------------------------------------------------ Shapes

/** The open strings, low E to high E. */
const TUNING = [40, 45, 50, 55, 59, 64];

/**
 * A chord as a guitar plays it: each string, low E first, the note it
 * sounds or null when it isn't played -- from the string that has the
 * chord's bass note, each the lowest fret (0 to 4 above the capo) giving a
 * note of the chord: the open shapes, C x32010, G 320003, Dm xx0231.
 */
export function guitarShape(name: string, capo = 0): (number | null)[] {
    const chord = readChord(name);

    if (!chord) {
        return [null, null, null, null, null, null];
    }

    const classes = new Set(chord.pitches.map((p) => p % 12));
    const bass = chord.bass % 12;
    const fretOf = (string: number, wanted: (pc: number) => boolean) => {
        for (let fret = 0; fret <= 4; fret++) {
            if (wanted((TUNING[string] + capo + fret) % 12)) {
                return fret;
            }
        }

        return null;
    };

    let first = TUNING.findIndex(
        (_, string) => fretOf(string, (pc) => pc === bass) !== null,
    );

    // No string has the bass note near the nut: from the A string, on the chord's notes
    if (first < 0 || first > 2) {
        first = 1;
    }

    return TUNING.map((open, string) => {
        if (string < first) {
            return null;
        }

        const fret =
            string === first
                ? (fretOf(string, (pc) => pc === bass) ??
                  fretOf(string, (pc) => classes.has(pc)))
                : fretOf(string, (pc) => classes.has(pc));

        return fret === null ? null : open + capo + fret;
    });
}

// ------------------------------------------------------------------ Writing

const round = (value: number) => Math.round(value * 1000) / 1000;

/** The steps of a pattern's text, each one hit (or a rest), and how many to a bar. */
function steps(
    kind: PatternKind,
    text: string,
): { hits: string[]; accents: boolean[] } {
    if (kind === 'strum' || kind === 'comp') {
        const hits: string[] = [];
        const accents: boolean[] = [];
        let accent = false;

        for (const char of text.replace(/\s+/g, '')) {
            if (char === '>') {
                accent = true;
                continue;
            }

            if (/[DUx-]/.test(char)) {
                hits.push(char);
                accents.push(accent);
                accent = false;
            }
        }

        return { hits, accents };
    }

    const hits = text.trim().split(/\s+/).filter(Boolean);

    // ">" before a step makes it louder; alone, in a bass line, it walks
    return {
        hits,
        accents: hits.map((hit) => hit.length > 1 && hit.startsWith('>')),
    };
}

/**
 * Chords placed by bar -- each until the next, the last until `toBar` --
 * played in a pattern, each its own if it has one. `tempo` turns a strum's
 * milliseconds into beats.
 */
export function patternNotes(
    chords: { bar: number; name: string; pattern?: Pattern }[],
    pattern: Pattern,
    beats: number,
    toBar: number,
    tempo: number,
    capo = 0,
): Note[] {
    const sorted = [...chords].sort((a, b) => a.bar - b.bar);
    const notes: Note[] = [];

    sorted.forEach((chord, at) => {
        const playing = chord.pattern ?? pattern;
        const from = (chord.bar - 1) * beats;
        const to =
            (at + 1 < sorted.length ? sorted[at + 1].bar - 1 : toBar) * beats;
        const next = sorted[at + 1]?.name ?? null;
        notes.push(
            ...played(chord.name, next, playing, from, to, beats, tempo, capo),
        );
    });

    return notes.map((note) => ({
        ...note,
        t: round(note.t),
        d: round(note.d),
        v: round(note.v),
    }));
}

/** One chord's span, from beat `from` to `to`, in a pattern. */
function played(
    name: string,
    next: string | null,
    pattern: Pattern,
    from: number,
    to: number,
    beats: number,
    tempo: number,
    capo: number,
): Note[] {
    const { hits, accents } = steps(pattern.kind, pattern.text);

    if (!hits.length || !readChord(name)) {
        return [];
    }

    const intensity = Math.max(0, Math.min(1, pattern.intensity ?? 0.6));
    const step = beats / hits.length;
    // Harder: louder, and a quicker strum
    const loud = 0.45 + intensity * 0.5;
    const ms = (pattern.speed ?? 18) * (1.3 - intensity * 0.6);
    const spread = (ms / 1000) * (tempo / 60);
    const notes: Note[] = [];

    // Where each step falls, round the pattern again until the chord's span ends
    const times: { t: number; hit: string; accent: boolean }[] = [];

    for (let bar = from; bar < to; bar += beats) {
        hits.forEach((hit, i) => {
            const t = bar + i * step;

            if (t < to) {
                times.push({ t, hit, accent: accents[i] });
            }
        });
    }

    const sounding = times.filter((one) => one.hit !== '-');
    const until = (i: number) => {
        const later = sounding.find((one) => one.t > times[i].t);

        return later ? later.t : to;
    };
    const length = (i: number) =>
        pattern.ring === 'short'
            ? Math.min(step * 0.6, 0.2)
            : pattern.ring === 'ring'
              ? to - times[i].t
              : Math.max(0.05, until(i) - times[i].t);

    if (pattern.kind === 'bass') {
        const chord = readChord(name)!;
        const root = chord.bass - 12;
        const third = chord.pitches[1] - chord.pitches[0];
        const fifth = chord.pitches[2] - chord.pitches[0];
        // Its seventh where it has one, else the flat seventh a walk goes through
        const seventh =
            chord.pitches[3] !== undefined
                ? chord.pitches[3] - chord.pitches[0]
                : 10;
        const nextRoot = next
            ? (readChord(next)?.bass ?? chord.bass) - 12
            : root;
        // Each word's note; ">" a step next to the next root, walking into it
        const notesOf: Record<string, number> = {
            R: root,
            '2': root + 2,
            '3': root + third,
            '5': root + fifth,
            '6': root + 9,
            '7': root + seventh,
            '8': root + 12,
            '>': nextRoot >= root ? nextRoot - 1 : nextRoot + 1,
        };

        times.forEach(({ t, hit, accent }, i) => {
            const word = hit.length > 1 ? hit.replace(/^>/, '') : hit;
            const p = notesOf[word] ?? null;

            if (p !== null) {
                notes.push({
                    p,
                    t,
                    d: Math.min(length(i), until(i) - t) * 0.95,
                    v: Math.min(
                        1,
                        loud + (accent || i % hits.length === 0 ? 0.1 : 0),
                    ),
                });
            }
        });

        return notes;
    }

    if (pattern.kind === 'comp') {
        // Hit as a piano does: the chord's own notes together, a hair apart
        const pitches = readChord(name)!.pitches;

        times.forEach(({ t, hit, accent }, i) => {
            if (hit === '-') {
                return;
            }

            const ghost = hit === 'x';
            const v = Math.min(
                1,
                ghost
                    ? loud * 0.45
                    : loud + (accent ? 0.12 + intensity * 0.08 : 0),
            );
            pitches.forEach((p, n) =>
                notes.push({
                    p,
                    t: t + n * 0.004,
                    d: ghost ? 0.12 : length(i),
                    v: Math.max(0.05, v - n * 0.015),
                }),
            );
        });

        return notes;
    }

    const shape = guitarShape(name, capo);
    const strings = shape
        .map((p, string) => ({ p, string }))
        .filter((one): one is { p: number; string: number } => one.p !== null);

    if (pattern.kind === 'pick') {
        const bass = strings[0];
        const alternate = strings[1] ?? bass;

        times.forEach(({ t, hit }) => {
            // A percussive slap: the low strings struck dead, short and quiet
            if (hit === 'x') {
                strings.slice(0, 3).forEach((one) =>
                    notes.push({
                        p: one.p,
                        t,
                        d: 0.04,
                        v: Math.max(0.1, loud * 0.4),
                    }),
                );

                return;
            }

            for (const word of hit.replace(/^>/, '').split('+')) {
                const one =
                    word === 'T' || word === 'T1'
                        ? bass
                        : word === 'T2'
                          ? alternate
                          : // String n counts down from the high E
                            /^[1-6]$/.test(word)
                            ? strings.find((s) => s.string === 6 - Number(word))
                            : undefined;

                if (one) {
                    const thumb = word.startsWith('T');
                    notes.push({
                        p: one.p,
                        t,
                        d:
                            pattern.ring === 'short'
                                ? Math.min(step, 0.25)
                                : Math.max(
                                      step,
                                      to - t > step * 2 ? step * 2 : to - t,
                                  ),
                        v: Math.min(1, loud * (thumb ? 1 : 0.85)),
                    });
                }
            }
        });

        return notes;
    }

    // Strums: the strings it hits -- softer ones fewer -- low to high going down, back up going up
    const hitStrings =
        pattern.strings === 'low'
            ? strings.slice(0, 3)
            : pattern.strings === 'high'
              ? strings.slice(-4)
              : intensity < 0.35
                ? strings.slice(-5)
                : strings;

    times.forEach(({ t, hit, accent }, i) => {
        if (hit === '-') {
            return;
        }

        if (hit === 'x') {
            // A muted chuck: the middle strings, short and quiet
            hitStrings.slice(1, 4).forEach((one, n) =>
                notes.push({
                    p: one.p,
                    t: t + n * spread * 0.5,
                    d: 0.06,
                    v: Math.max(0.1, loud * 0.45),
                }),
            );

            return;
        }

        const up = hit === 'U';
        const order = up ? [...hitStrings].reverse().slice(0, 4) : hitStrings;
        const v = Math.min(
            1,
            loud * (up ? 0.8 : 1) + (accent ? 0.15 + intensity * 0.1 : 0),
        );
        const late = up ? spread : 0;

        order.forEach((one, n) =>
            notes.push({
                p: one.p,
                t: t + late + n * spread,
                d: length(i),
                v: Math.max(0.05, v - n * 0.02),
            }),
        );
    });

    return notes;
}
