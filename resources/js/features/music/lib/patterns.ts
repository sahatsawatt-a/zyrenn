import data from './patterns.json';
import type { Note } from './song';

// Drum parts to start from, a bar of sixteenths each -- "x" a hit, "X" a
// loud one -- written into the bars asked for of a drum track, the last of
// them a fill when asked. A bar of other than four beats takes as much of
// the pattern as fits, round again. The patterns are patterns.json, which
// App\Support\Music\Patterns reads too, for MCP.

type Pattern = { name: string; drums: Record<string, string> };

export const PATTERNS = data.patterns as unknown as Pattern[];
const FILL: Record<string, string> = data.fill;

function bar(drums: Record<string, string>, at: number, steps: number): Note[] {
    const notes: Note[] = [];

    for (const [p, line] of Object.entries(drums)) {
        for (let step = 0; step < steps; step++) {
            const hit = line[step % line.length];

            if (hit === 'x' || hit === 'X') {
                notes.push({
                    p: Number(p),
                    t: at + step / 4,
                    d: 0.25,
                    v: hit === 'X' ? 1 : 0.8,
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
            ),
        );
    }

    return notes;
}
