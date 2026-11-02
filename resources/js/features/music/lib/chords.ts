import type { Note } from './song';

// Chords by their names -- "F", "Dm", "Bbmaj7", "G/B", "Am7b5" -- voiced
// close around middle C (the root from G3 up) with a bass note under them,
// and written into bars in a style: held, struck on each beat, rising note
// by note, or strummed. App\Support\Music\Chords reads the names the same
// way; both are tested on tests/fixtures/chords.json.

const ROOTS: Record<string, number> = {
    C: 0,
    D: 2,
    E: 4,
    F: 5,
    G: 7,
    A: 9,
    B: 11,
};

const QUALITIES: Record<string, number[]> = {
    '': [0, 4, 7],
    '5': [0, 7, 12],
    maj: [0, 4, 7],
    M: [0, 4, 7],
    m: [0, 3, 7],
    min: [0, 3, 7],
    '-': [0, 3, 7],
    '7': [0, 4, 7, 10],
    maj7: [0, 4, 7, 11],
    M7: [0, 4, 7, 11],
    m7: [0, 3, 7, 10],
    min7: [0, 3, 7, 10],
    dim: [0, 3, 6],
    '°': [0, 3, 6],
    dim7: [0, 3, 6, 9],
    m7b5: [0, 3, 6, 10],
    ø: [0, 3, 6, 10],
    aug: [0, 4, 8],
    '+': [0, 4, 8],
    sus: [0, 5, 7],
    sus4: [0, 5, 7],
    sus2: [0, 2, 7],
    add9: [0, 4, 7, 14],
    '6': [0, 4, 7, 9],
    m6: [0, 3, 7, 9],
    '9': [0, 4, 7, 10, 14],
    '11': [0, 4, 7, 10, 14, 17],
    '13': [0, 4, 7, 10, 14, 21],
    m11: [0, 3, 7, 10, 14, 17],
    '7b9': [0, 4, 7, 10, 13],
    '7#9': [0, 4, 7, 10, 15],
    '7#11': [0, 4, 7, 10, 18],
    '7b5': [0, 4, 6, 10],
    '7sus4': [0, 5, 7, 10],
    'maj7#11': [0, 4, 7, 11, 18],
    '69': [0, 4, 7, 9, 14],
    maj9: [0, 4, 7, 11, 14],
    m9: [0, 3, 7, 10, 14],
};

export type ChordStyle = 'sustain' | 'block' | 'arpeggio' | 'strum';

const pitchClass = (letter: string, accidental: string) =>
    (ROOTS[letter] +
        (/[#♯]/.test(accidental) ? 1 : /[b♭]/.test(accidental) ? -1 : 0) +
        12) %
    12;

/** A chord's notes and its bass, or null for a name that isn't one. */
export function readChord(
    name: string,
): { pitches: number[]; bass: number } | null {
    const m = /^([A-G])([#b♯♭]?)(.*?)(?:\/([A-G])([#b♯♭]?))?$/u.exec(
        name.trim(),
    );

    if (!m || !(m[3] in QUALITIES)) {
        return null;
    }

    const root = pitchClass(m[1], m[2]);
    const low = 55 + ((root - 7 + 12) % 12);
    let bass = low - 12;

    if (m[4]) {
        bass += (pitchClass(m[4], m[5] ?? '') - root + 12) % 12;
    }

    return { pitches: QUALITIES[m[3]].map((step) => low + step), bass };
}

/**
 * Chord names a bar each, as written in a line ("F Dm Bb C"), placed from
 * `fromBar` (from 1); "-" or "." keeps the last chord another bar. The
 * names that couldn't be read come back in `wrong`.
 */
export function readLine(
    line: string,
    fromBar = 1,
): { chords: [number, string][]; wrong: string[] } {
    const chords: [number, string][] = [];
    const wrong: string[] = [];

    line.split(/[\s|,]+/)
        .filter(Boolean)
        .forEach((name, at) => {
            if (name === '-' || name === '.') {
                return;
            }

            if (readChord(name)) {
                chords.push([fromBar + at, name]);
            } else {
                wrong.push(name);
            }
        });

    return { chords, wrong };
}

/**
 * Chords placed by bar written as notes, each lasting until the next (or
 * `bars` bars), in `style`; with `bass`, the bass notes instead, on each beat.
 */
export function chordNotes(
    chords: [number, string][],
    style: ChordStyle,
    beats: number,
    bars: number,
    bass = false,
): Note[] {
    const sorted = [...chords].sort((a, b) => a[0] - b[0]);
    const notes: Note[] = [];

    sorted.forEach(([bar, name], at) => {
        const chord = readChord(name);

        if (!chord) {
            return;
        }

        const start = (bar - 1) * beats;
        const end =
            (at + 1 < sorted.length ? sorted[at + 1][0] - 1 : bars) * beats;
        const step = bass || style !== 'sustain' ? 1 : end - start;

        for (let t = start; t < end; t += step) {
            const first = (t - start) % beats === 0;
            const loud = first ? 0.8 : 0.65;
            const beat = t - start;
            const p = chord.pitches;

            if (bass) {
                notes.push({
                    p: chord.bass - 12,
                    t,
                    d: 0.9,
                    v: first ? 0.85 : 0.7,
                });
            } else if (style === 'arpeggio') {
                const order = [...p, p[0] + 12];
                [(beat * 2) % 4, (beat * 2 + 1) % 4].forEach((i, half) =>
                    notes.push({
                        p: order[i % order.length],
                        t: t + half / 2,
                        d: 0.5,
                        v: 0.7,
                    }),
                );
            } else if (style === 'strum') {
                p.forEach((pitch, i) =>
                    notes.push({ p: pitch, t: t + i * 0.02, d: 0.45, v: loud }),
                );
                p.forEach((pitch, i) =>
                    notes.push({
                        p: pitch,
                        t: t + 0.5 + (p.length - 1 - i) * 0.02,
                        d: 0.4,
                        v: 0.55,
                    }),
                );
            } else if (style === 'block') {
                p.forEach((pitch) =>
                    notes.push({ p: pitch, t, d: 0.9, v: loud }),
                );
            } else {
                p.forEach((pitch) =>
                    notes.push({
                        p: pitch,
                        t,
                        d: Math.min(step, end - t),
                        v: 0.7,
                    }),
                );
            }
        }
    });

    return notes.map((note) => ({
        ...note,
        t: Math.round(note.t * 1000) / 1000,
    }));
}
