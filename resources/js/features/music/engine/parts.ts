import * as Tone from 'tone';
import { tempoSteps } from '../lib/tempo';
import type { Note, SongContent, Take } from '../lib/song';
import { movingOf } from './voice';
import type { Voice } from './voice';

// A track's notes as a Part and its takes as players on a Transport --
// the page's, or the one a song is rendered in -- and the Transport's tempo
// set from the audio clock.

/**
 * A track's notes as a Part on the Transport of the context in use -- the
 * page's, or the one a song is rendered in -- each struck by `voice`.
 */
export function partOf(
    notes: Note[],
    voice: Voice,
    transport = Tone.getTransport(),
): Tone.Part {
    const part = new Tone.Part<{ time: string; note: Note }>(
        (time, { note }) => {
            const seconds = (note.d * 60) / transport.bpm.value;

            voice.hit(note.p, time, seconds, note.v, movingOf(note, seconds));
        },
        notes.map((note) => ({
            time: `${Math.round(note.t * transport.PPQ)}i`,
            note,
        })),
    );
    part.start(0);

    return part;
}

/**
 * The Transport's tempo set from the audio clock's start. Setting
 * `bpm.value` would set it from a moment ahead (the look-ahead) and drop
 * what came before, leaving the Transport no tempo to work out where it is
 * now -- it then can't, and playing from anywhere but the start stalls.
 */
export function steady(
    transport: ReturnType<typeof Tone.getTransport>,
    bpm: number,
): void {
    transport.bpm.cancelScheduledValues(0);
    transport.bpm.setValueAtTime(bpm, 0);
}

/**
 * The song's swing, and its tempo stepped a beat at a time where it changes
 * (lib/tempo.ts), put on `transport` -- the events of the last time cleared.
 */
export function shape(
    transport: ReturnType<typeof Tone.getTransport>,
    song: SongContent,
    events: number[],
): void {
    transport.swing = Math.max(0, Math.min(1, song.swing ?? 0));
    transport.swingSubdivision = '8n';

    events.splice(0).forEach((event) => transport.clear(event));

    for (const step of tempoSteps(song)) {
        events.push(
            transport.schedule(
                (time) => transport.bpm.setValueAtTime(step.bpm, time),
                `${Math.round(step.beat * transport.PPQ)}i`,
            ),
        );
    }
}

/** A take as a player on the Transport: from its place, its part of the file. */
export function playerOf(
    take: Take,
    buffer: AudioBuffer,
    transport: ReturnType<typeof Tone.getTransport>,
    out: Tone.ToneAudioNode,
): Tone.Player {
    const player = new Tone.Player(buffer).connect(out);
    player.volume.value = take.gain;
    player.fadeIn = take.fadeIn ?? 0;
    player.fadeOut = take.fadeOut ?? 0;
    // Placed by the Transport's ticks: on its beat whatever the tempo does
    player
        .sync()
        .start(
            `${Math.round(take.at * transport.PPQ)}i`,
            take.offset,
            Math.max(0.01, take.length),
        );

    return player;
}
