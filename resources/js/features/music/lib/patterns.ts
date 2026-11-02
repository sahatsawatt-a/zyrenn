import data from './patterns.json';
import type { Note } from './song';

// Drum parts to start from, a bar of sixteenths each -- "x" a hit, "X" a
// loud one, "g" a ghost -- written into the bars asked for of a drum track,
// each hit as strong as real drummers play that place in the bar, the last of
// them a fill when asked. A bar of other than four beats takes as much of
// the pattern as fits, round again. The patterns are patterns.json, which
// App\Support\Music\Patterns reads too, for MCP.

type Pattern = { name: string; drums: Record<string, string> };

export const PATTERNS = data.patterns as unknown as Pattern[];
const FILL: Record<string, string> = data.fill;

/** How hard a ghost note is played: about 30 of 127, by real drummers. */
const GHOST = 0.28;

/**
 * How strong a drum is at a place in the bar, of its strongest there: the
 * means of 13 hours of real drummers (the Groove MIDI Dataset, rock, funk and
 * hip-hop). Cymbals lean on the backbeat, then the beat, the "and", and least
 * the notes between; the snare on the backbeat, the kick on 1 and 3.
 * As App\Support\Music\Patterns::accent.
 */
export function accentOf(p: number, t: number, beats: number): number {
    const beat = Math.floor(t % beats);
    const within = t - Math.floor(t);
    const on = within < 0.02;
    const backbeat = on && beat % 2 === 1;

    if ([42, 44, 46, 51, 53].includes(p)) {
        return on
            ? backbeat
                ? 1
                : 0.9
            : Math.abs(within - 0.5) < 0.02
              ? 0.74
              : 0.55;
    }

    if (p === 38) {
        return backbeat ? 1 : 0.75;
    }

    if (p === 36) {
        return on && beat % 2 === 0 ? 1 : 0.85;
    }

    return 1;
}

/** The drums whose hits are all as strong: written, not yet played. */
export function flatDrums(notes: Note[]): Set<number> {
    const first = new Map<number, number>();
    const uneven = new Set<number>();

    for (const note of notes) {
        const was = first.get(note.p) ?? note.v;
        first.set(note.p, was);

        if (Math.abs(note.v - was) >= 0.02) {
            uneven.add(note.p);
        }
    }

    return new Set([...first.keys()].filter((p) => !uneven.has(p)));
}

function bar(
    drums: Record<string, string>,
    at: number,
    steps: number,
    beats: number,
): Note[] {
    const notes: Note[] = [];

    for (const [p, line] of Object.entries(drums)) {
        for (let step = 0; step < steps; step++) {
            const hit = line[step % line.length];

            if (hit === 'x' || hit === 'X' || hit === 'g') {
                const t = at + step / 4;
                const strength = {
                    X: 1,
                    g: GHOST,
                    x: 0.8 * accentOf(Number(p), t, beats),
                }[hit];
                notes.push({
                    p: Number(p),
                    t,
                    d: 0.25,
                    v: Math.round(strength * 1000) / 1000,
                });
            }
        }
    }

    return notes;
}

/**
 * A pattern in bars `fromBar` to `toBar` (from 1, both in), the last a
 * fill when `fill` is on and there is more than one bar.
 */
export function writePattern(
    pattern: Pattern,
    beats: number,
    toBar: number,
    fill: boolean,
    fromBar = 1,
): Note[] {
    const notes: Note[] = [];

    for (let at = fromBar - 1; at < toBar; at++) {
        const last = fill && at === toBar - 1 && toBar > fromBar;
        notes.push(
            ...bar(
                last ? { 42: pattern.drums[42] ?? '', ...FILL } : pattern.drums,
                at * beats,
                beats * 4,
                beats,
            ),
        );
    }

    return notes;
}
