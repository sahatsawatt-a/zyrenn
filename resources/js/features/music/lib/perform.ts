import type { Note, SongContent, Track } from './song';

// How a track's written notes are played: its groove, each note's chance and way
// of being played, the sustain pedal, and the song's tuning. It works on the notes
// before anything sounds, for live play and an export alike, and its "random" is
// worked out from each note, so a song always plays and exports the same way.

export type Groove = {
    /** Where the off-beat falls, as a share of the pair: 0.5 is straight. */
    swing?: number;
    /** What swings: eighths or sixteenths. */
    grid?: 8 | 16;
    /** Each note up to this many milliseconds early or late. */
    timing?: number;
    /** Each note up to this share louder or softer. */
    velocity?: number;
    /** Changed to roll its chances and looseness again. */
    seed?: number;
};

/** Ways of playing a note. */
export const ARTICULATIONS = [
    { value: 'staccato', label: 'Staccato', hint: 'Short and detached' },
    { value: 'legato', label: 'Legato', hint: 'Held to the next note' },
    { value: 'accent', label: 'Accent', hint: 'Louder' },
    { value: 'ghost', label: 'Ghost', hint: 'Barely there' },
] as const;

export type Articulation = (typeof ARTICULATIONS)[number]['value'];

/** Swing as drum machines number it: where the off-beat falls, in percent. */
export const SWING_PRESETS = [
    { label: 'Straight', swing: 0.5 },
    { label: '54%', swing: 0.54 },
    { label: '58%', swing: 0.58 },
    { label: '62%', swing: 0.62 },
    { label: '66% (triplet)', swing: 2 / 3 },
    { label: '71%', swing: 0.71 },
];

/** A number from 0 to 1 that is always the same for what it is given. */
export function chanceOf(...parts: (string | number)[]): number {
    let hash = 2166136261;

    for (const char of parts.join('|')) {
        hash ^= char.charCodeAt(0);
        hash = Math.imul(hash, 16777619);
    }

    // A last stir, as a hash's low end is the most even
    hash = Math.imul(hash ^ (hash >>> 15), 2246822507);
    hash = Math.imul(hash ^ (hash >>> 13), 3266489909);

    return ((hash ^ (hash >>> 16)) >>> 0) / 4294967296;
}

/** Where a beat falls with each pair of `grid` notes pushed to `swing`. */
export function swung(beat: number, swing: number, grid: 8 | 16): number {
    const pair = grid === 8 ? 1 : 0.5;
    const start = Math.floor(beat / pair) * pair;
    const within = (beat - start) / pair;
    const moved =
        within < 0.5
            ? within * (swing / 0.5)
            : swing + (within - 0.5) * ((1 - swing) / 0.5);

    return start + moved * pair;
}

export type Tuning = {
    /** Each step above the root, in cents, the octave (or other period) last. */
    cents?: number[];
    /** The key the scale starts on. */
    root?: number;
    /** What A above middle C is, in Hz. */
    a4?: number;
    /** Each white key a step, for a scale of seven; else every key a step. */
    white?: boolean;
    name?: string;
};

const WHITE = [0, 2, 4, 5, 7, 9, 11];

/** The pitch a key sounds, in semitones that needn't be whole. */
export function tunedPitch(p: number, tuning: Tuning | undefined): number {
    if (!tuning) {
        return p;
    }

    const concert = tuning.a4 ? 12 * Math.log2(tuning.a4 / 440) : 0;
    const cents = tuning.cents;

    if (!cents?.length) {
        return p + concert;
    }

    const root = tuning.root ?? 60;
    const size = cents.length;
    const period = cents[size - 1] / 100;
    // Which step of the scale this key is, and how many periods round
    let steps = p - root;

    if (tuning.white) {
        const octaves = Math.floor((p - root) / 12);
        const within = (((p - root) % 12) + 12) % 12;
        const nearest = WHITE.reduce(
            (best, one, at) =>
                Math.abs(one - within) < Math.abs(WHITE[best] - within)
                    ? at
                    : best,
            0,
        );
        steps = octaves * size + nearest;
    }

    const rounds = Math.floor(steps / size);
    const step = steps - rounds * size;
    const above = step === 0 ? 0 : cents[step - 1] / 100;

    return root + rounds * period + above + concert;
}

/**
 * The notes as a sustain pedal holds them: one ending while the pedal is down
 * rings until it comes up.
 */
function pedalled(notes: Note[], pedal: [number, number][]): Note[] {
    return notes.map((note) => {
        const end = note.t + note.d;
        const holding = pedal.find(([from, to]) => end >= from && end < to);

        return holding ? { ...note, d: holding[1] - note.t } : note;
    });
}

/** Whether anything would change how the track's notes are played. */
export const isPerformed = (track: Track, song: SongContent): boolean =>
    Boolean(
        track.groove ||
        track.pedal?.length ||
        (track.kind === 'notes' && song.tuning) ||
        track.notes?.some((note) => note.art || (note.chance ?? 1) < 1),
    );

/** How the notes are played. */
export function performed(track: Track, song: SongContent): Note[] {
    const written = track.notes ?? [];

    if (!isPerformed(track, song)) {
        return written;
    }

    const {
        swing,
        grid = 16,
        timing = 0,
        velocity = 0,
        seed = 0,
    } = track.groove ?? {};
    const tuning = track.kind === 'notes' ? song.tuning : undefined;
    // Beats to the second at the song's tempo, near enough for a few milliseconds
    const perMs = song.tempo / 60000;
    // Each legato note is held to the next that starts after it, by pitch or not
    const starts = [...new Set(written.map((note) => note.t))].sort(
        (a, b) => a - b,
    );
    let notes: Note[] = [];

    for (const note of written) {
        const key = [track.id, seed, note.p, note.t];

        if (chanceOf(...key, 'chance') >= (note.chance ?? 1)) {
            continue;
        }

        const next = starts.find((start) => start > note.t);
        let d = note.d;
        let v = note.v;

        if (note.art === 'staccato') {
            d *= 0.4;
        } else if (note.art === 'legato' && next !== undefined) {
            d = next - note.t + 0.02;
        } else if (note.art === 'accent') {
            v = Math.min(1, v * 1.3);
        } else if (note.art === 'ghost') {
            v *= 0.35;
        }

        let t = swing !== undefined ? swung(note.t, swing, grid) : note.t;
        t += (chanceOf(...key, 'when') * 2 - 1) * timing * perMs;
        v *= 1 + (chanceOf(...key, 'loud') * 2 - 1) * velocity;

        notes.push({
            ...note,
            p: tunedPitch(note.p, tuning),
            t: Math.max(0, t),
            d,
            v: Math.max(0.01, Math.min(1, v)),
        });
    }

    if (track.pedal?.length) {
        notes = pedalled(notes, track.pedal);
    }

    return notes;
}

/** A Scala tuning file's steps, in cents; null when it can't be read as one. */
export function readScala(
    text: string,
): { name: string; cents: number[] } | null {
    const lines = text
        .split(/\r?\n/)
        .filter((line) => !line.trim().startsWith('!'))
        .map((line) => line.trim());
    const count = Number.parseInt(lines[1] ?? '', 10);

    if (!Number.isInteger(count) || count < 1 || count > 128) {
        return null;
    }

    const cents: number[] = [];

    for (const line of lines.slice(2, 2 + count)) {
        const word = line.split(/\s+/)[0];

        if (/^-?\d+\.\d*$/.test(word)) {
            cents.push(Number.parseFloat(word));
        } else if (/^\d+(\/\d+)?$/.test(word)) {
            const [top, bottom = '1'] = word.split('/');
            cents.push(1200 * Math.log2(Number(top) / Number(bottom)));
        } else {
            return null;
        }
    }

    return cents.length === count
        ? { name: lines[0] || 'A tuning', cents }
        : null;
}

/** Tunings to start from: an equal division is only arithmetic, so it's exact. */
export const TUNING_PRESETS: { key: string; label: string; tuning?: Tuning }[] =
    [
        { key: 'equal', label: 'Equal (12 notes)' },
        {
            key: 'just',
            label: 'Just intonation (5-limit, from C)',
            tuning: {
                name: 'Just intonation (5-limit)',
                root: 60,
                cents: [
                    111.73, 203.91, 315.64, 386.31, 498.04, 590.22, 701.96,
                    813.69, 884.36, 996.09, 1088.27, 1200,
                ],
            },
        },
        {
            key: 'seven',
            label: 'Seven equal steps, on the white keys',
            tuning: {
                name: 'Seven equal steps',
                root: 60,
                white: true,
                cents: Array.from({ length: 7 }, (_, at) =>
                    Math.round(((at + 1) * 1200) / 7),
                ),
            },
        },
    ];
