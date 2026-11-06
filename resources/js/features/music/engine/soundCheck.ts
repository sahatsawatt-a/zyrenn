import { secondsAt } from '../lib/tempo';
import { measureLoudness } from '../lib/loudness';
import { decibels, resultOf } from '../lib/soundcheck';
import type { Measured, Measures } from '../lib/soundcheck';
import type { SongContent, SoundCheckResult } from '../lib/song';
import { heard } from '../lib/song';
import { renderSong } from './studio';

// A song's sound check: the song rendered once as it is, and each track that
// plays by itself, then measured. That is about two exports' work, as all the
// tracks alone come to one song.

const measure = (
    sound: AudioBuffer,
): { peak: number; rms: number; side: number } => {
    const left = sound.getChannelData(0);
    const right = sound.getChannelData(sound.numberOfChannels > 1 ? 1 : 0);
    let peak = 0;
    let lefts = 0;
    let rights = 0;

    for (let at = 0; at < left.length; at++) {
        const [l, r] = [left[at], right[at]];
        peak = Math.max(peak, Math.abs(l), Math.abs(r));
        lefts += l * l;
        rights += r * r;
    }

    return {
        peak,
        rms: decibels(Math.sqrt((lefts + rights) / (2 * left.length))),
        side: decibels(Math.sqrt(lefts)) - decibels(Math.sqrt(rights)),
    };
};

/** How loud between two times, in dB, over both sides. */
const between = (sound: AudioBuffer, from: number, to: number): number => {
    const [left, right] = [
        sound.getChannelData(0),
        sound.getChannelData(sound.numberOfChannels > 1 ? 1 : 0),
    ];
    const first = Math.floor(from * sound.sampleRate);
    const last = Math.min(left.length, Math.floor(to * sound.sampleRate));
    let sum = 0;

    for (let at = first; at < last; at++) {
        sum += left[at] * left[at] + right[at] * right[at];
    }

    return decibels(Math.sqrt(sum / Math.max(1, 2 * (last - first))));
};

/** The song's sections, each with how loud it is in `sound`. */
const sectionsOf = (song: SongContent, sound: AudioBuffer) =>
    song.sections.map((section, at) => {
        const next = song.sections[at + 1]?.bar ?? song.bars + 1;

        return {
            bar: section.bar,
            name: section.name,
            rms: between(
                sound,
                secondsAt(song, (section.bar - 1) * song.beats),
                secondsAt(song, (next - 1) * song.beats),
            ),
        };
    });

export async function soundCheck(
    edited: SongContent,
    buffer: (file: string) => Promise<AudioBuffer>,
    {
        progress,
        signal,
    }: {
        /** Told what it is working on, and how far along of 1. */
        progress?: (doing: string, done: number) => void;
        signal?: AbortSignal;
    } = {},
): Promise<SoundCheckResult> {
    const song: SongContent = JSON.parse(JSON.stringify(edited));
    const tracks = song.tracks.filter(
        (track) =>
            heard(track, song.tracks) &&
            ((track.notes?.length ?? 0) > 0 ||
                (track.takes?.length ?? 0) > 0 ||
                track.kind === 'noise'),
    );
    const steps = tracks.length + 1;

    progress?.('The whole song', 0);
    const whole = await renderSong(song, buffer, {
        signal,
        progress: (bars) =>
            progress?.('The whole song', bars / song.bars / steps),
    });
    const all = measure(whole);
    const sections = sectionsOf(song, whole);
    const measured: Measured[] = [];

    for (const [at, track] of tracks.entries()) {
        signal?.throwIfAborted();
        progress?.(track.name, (at + 1) / steps);
        const alone = await renderSong(
            {
                ...song,
                tracks: song.tracks.map((one) => ({
                    ...one,
                    solo: one.id === track.id,
                    mute: false,
                })),
            },
            buffer,
            { signal },
        );
        const { peak, rms, side } = measure(alone);
        measured.push({ id: track.id, name: track.name, peak, rms, side });
    }

    const measures: Measures = {
        peak: all.peak,
        rms: all.rms,
        side: all.side,
        loudness: measureLoudness(
            whole.getChannelData(0),
            whole.getChannelData(whole.numberOfChannels > 1 ? 1 : 0),
            whole.sampleRate,
        ),
        sections,
        tracks: measured,
    };

    // Of the song as it was measured, which may have been edited since
    return resultOf(song, measures, new Date().toISOString());
}
