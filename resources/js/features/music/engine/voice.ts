import * as Tone from 'tone';

// What every instrument a track plays is: a Voice -- hit() for a note the
// song plays at a time on the audio clock, down() and up() for a key held
// now -- and how a note's pitch moves (bends, vibrato).

export type Voice = {
    output: Tone.ToneAudioNode;
    hit(
        p: number,
        time: number,
        duration: number,
        velocity: number,
        moving?: Moving,
    ): void;
    down(p: number, velocity: number): void;
    up(p: number): void;
    allOff(): void;
    dispose(): void;
    /** Settled once it can sound: a sampled one has its notes loaded. */
    readonly ready?: Promise<void>;
    /** A sampled one told which notes it will play, to load those. */
    need?(pitches: Iterable<number>): void;
    /** Whether a sampled one couldn't load, and plays a simpler sound. */
    standingIn?: () => boolean;
    /** A held one's sound on from `time`. */
    hold?(time: number): void;
    /** And off from `time`. */
    letGo?(time: number): void;
};

/** A note's pitch moving (lib/song.ts), with how long a beat lasts there. */
export type Moving = {
    bend?: [number, number][];
    vib?: number;
    beat: number;
};

/** How a note moves, played over `seconds`; undefined when it doesn't. */
export const movingOf = (
    note: { d: number; bend?: [number, number][]; vib?: number },
    seconds: number,
): Moving | undefined =>
    note.bend?.length || note.vib
        ? { bend: note.bend, vib: note.vib, beat: seconds / note.d }
        : undefined;

/** Semitones from its own pitch, `at` seconds into the note. */
export function movedAt(moving: Moving, at: number): number {
    const points = moving.bend ?? [];
    let bent = 0;
    let from: [number, number] = [0, 0];

    for (const [beat, semitones] of points) {
        const seconds = beat * moving.beat;

        if (at >= seconds) {
            bent = semitones;
            from = [seconds, semitones];
            continue;
        }

        bent =
            seconds > from[0]
                ? from[1] +
                  ((semitones - from[1]) * (at - from[0])) / (seconds - from[0])
                : semitones;
        break;
    }

    // Vibrato comes in once the note has sounded a moment, as a player's does
    const width =
        (moving.vib ?? 0) * Math.max(0, Math.min(1, (at - 0.1) / 0.2));

    return bent + width * Math.sin(2 * Math.PI * 5.5 * at);
}

export const freq = (p: number) => Tone.Frequency(p, 'midi').toFrequency();

/**
 * A note played, or let go of quietly when Tone won't: it refuses to start
 * one of a synth's voices again at the very moment it last started, which a
 * busy page can come to -- that one note is lost, not the song.
 */
export function safely(play: () => unknown): void {
    try {
        play();
    } catch (error) {
        if (!String(error).includes('strictly greater')) {
            throw error;
        }
    }
}

/** One of a synth's notes held now, on the audio clock with no look-ahead. */
export const now = () => Tone.immediate();
