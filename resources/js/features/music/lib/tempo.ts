import type { SongContent } from './song';

// The song's tempo along it: its own from the start, then each change from
// its bar -- at once, or gliding there beat by beat from the change before
// it (a ritardando into the last chorus). The player steps the tempo a beat
// at a time the same way, so seconds and beats here are what is heard.
// App\Support\Music\SongContent::seconds works out the length alike.

export type TempoChange = { bar: number; bpm: number; ramp: boolean };

type Point = { beat: number; bpm: number; ramp: boolean };

function points(song: SongContent): Point[] {
    const changes = [...(song.tempos ?? [])]
        .filter((change) => change.bar > 1)
        .sort((a, b) => a.bar - b.bar);

    return [
        { beat: 0, bpm: song.tempo, ramp: false },
        ...changes.map((change) => ({
            beat: (change.bar - 1) * song.beats,
            bpm: change.bpm,
            ramp: change.ramp,
        })),
    ];
}

/** The tempo during whole beat `beat` (from 0). */
export function tempoAt(song: SongContent, beat: number): number {
    const all = points(song);
    const whole = Math.floor(beat);

    for (let i = all.length - 1; i >= 0; i--) {
        if (whole >= all[i].beat) {
            return all[i].bpm;
        }

        // Gliding towards this change from the one before it
        if (all[i].ramp && whole >= all[i - 1].beat) {
            const from = all[i - 1];
            const share = (whole - from.beat) / (all[i].beat - from.beat);

            return from.bpm + (all[i].bpm - from.bpm) * share;
        }
    }

    return song.tempo;
}

/** Each beat's tempo where it changes from the one before, for the player. */
export function tempoSteps(song: SongContent): { beat: number; bpm: number }[] {
    if (!song.tempos?.length) {
        return [];
    }

    const steps: { beat: number; bpm: number }[] = [];
    let last = song.tempo;

    for (let beat = 0; beat < song.bars * song.beats; beat++) {
        const bpm = tempoAt(song, beat);

        if (bpm !== last || beat === 0) {
            steps.push({ beat, bpm });
            last = bpm;
        }
    }

    return steps;
}

/** Seconds from the song's start to beat `beat`. */
export function secondsAt(song: SongContent, beat: number): number {
    if (!song.tempos?.length) {
        return (beat * 60) / song.tempo;
    }

    let seconds = 0;
    let at = 0;

    for (; at + 1 <= beat; at++) {
        seconds += 60 / tempoAt(song, at);
    }

    return seconds + ((beat - at) * 60) / tempoAt(song, at);
}

/** The beat `seconds` from the song's start falls on. */
export function beatAt(song: SongContent, seconds: number): number {
    if (!song.tempos?.length) {
        return (seconds * song.tempo) / 60;
    }

    let left = seconds;
    let beat = 0;

    while (left > 0 && beat < 100000) {
        const one = 60 / tempoAt(song, beat);

        if (left < one) {
            return beat + left / one;
        }

        left -= one;
        beat++;
    }

    return beat;
}

/** How long the whole song plays, in seconds. */
export const songSeconds = (song: SongContent) =>
    secondsAt(song, song.bars * song.beats);

/**
 * Where a note at `beat` is heard, in seconds: moved late as the Transport's
 * swing moves it, most on the off-beat eighth, nothing on the beat.
 */
export function heardAt(song: SongContent, beat: number): number {
    const swing = Math.max(0, Math.min(1, song.swing ?? 0));
    const within = beat - Math.floor(beat);

    return secondsAt(song, beat + (Math.sin(within * Math.PI) * swing) / 3);
}

/**
 * The song cut into runs of whole bars, each at least `seconds` long (the
 * last whatever is left), to be worked on a piece at a time.
 */
export function piecesOf(
    song: SongContent,
    seconds = 4,
): { from: number; to: number; toBar: number }[] {
    const pieces: { from: number; to: number; toBar: number }[] = [];
    let from = 0;

    for (let bar = 1; bar <= song.bars; bar++) {
        const to = bar * song.beats;

        if (
            bar === song.bars ||
            secondsAt(song, to) - secondsAt(song, from) >= seconds
        ) {
            pieces.push({ from, to, toBar: bar });
            from = to;
        }
    }

    return pieces;
}
