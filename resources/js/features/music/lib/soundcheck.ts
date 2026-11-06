import { targetOf } from './loudness';
import type { Loudness } from './loudness';
import type { SoundCheckNote, SoundCheckResult, SongContent } from './song';

// What a song's sound check says, from what was measured of the song and of
// each track alone (engine/soundCheck.ts). The AI reads the same result through
// get-song. It can only find what can be measured: whether a song is good stays
// the ears' to say.

/** A track at its loudest this far under the song's loudest is hard to hear. */
const BURIED_DB = 24;

/** A track this close to the whole mix is all that is heard. */
const DROWNING_DB = 1.5;

/** A song quieter than this over its length sounds weak beside others. */
const QUIET_RMS = -30;

/** Sections closer together than this are all as loud as each other. */
const FLAT_DB = 2;

export const decibels = (value: number) =>
    value > 0 ? 20 * Math.log10(value) : -120;

export type Measured = {
    id: string;
    name: string;
    peak: number;
    rms: number;
    /** Left against right over its length, in dB: + is louder on the left. */
    side?: number;
};

export type Measures = {
    peak: number;
    rms: number;
    loudness?: Loudness;
    tracks: Measured[];
    sections: { bar: number; name: string; rms: number }[];
    side?: number;
};

const dB = (value: number) => `${Math.round(Math.abs(value))} dB`;

/** How many different rhythms a part plays against how many bars it plays. */
function rhythms(notes: { t: number }[], beats: number) {
    const bars = new Map<number, Set<number>>();

    for (const note of notes) {
        const bar = Math.floor(note.t / beats);
        const place = Math.round(((note.t % beats) + Number.EPSILON) * 4);
        (bars.get(bar) ?? bars.set(bar, new Set()).get(bar)!).add(place);
    }

    return {
        bars: bars.size,
        different: new Set(
            [...bars.values()].map((set) =>
                [...set].sort((a, b) => a - b).join(),
            ),
        ).size,
    };
}

/** What is worth saying about a song, the problems first. */
export function judge(song: SongContent, measures: Measures): SoundCheckNote[] {
    const notes: SoundCheckNote[] = [];
    const sounding = song.tracks.filter(
        (track) =>
            !track.mute &&
            ((track.notes?.length ?? 0) > 0 ||
                (track.takes?.length ?? 0) > 0 ||
                track.kind === 'noise'),
    );
    const measured = measures.tracks.filter((one) =>
        sounding.some((track) => track.id === one.id),
    );

    if (measures.peak < 0.0005) {
        notes.push({
            level: 'problem',
            text: sounding.length
                ? 'The song makes no sound. Check the faders and the master.'
                : 'There is nothing to hear yet: every track is empty or muted.',
        });

        return notes;
    }

    // Against where it is aimed, as the service would measure it
    if (measures.loudness && Number.isFinite(measures.loudness.integrated)) {
        const aim = targetOf(song.mastering?.target);
        const { integrated, truePeak } = measures.loudness;
        const over = integrated - aim.lufs;
        // Spotify asks more room of a master louder than its target
        const most = aim.key === 'spotify' && over > 0 ? -2 : aim.truePeak;

        if (truePeak > most) {
            notes.push({
                level: 'problem',
                text: `Its true peak is ${truePeak.toFixed(1)} dBTP, over the ${most} dBTP ${aim.label} asks for here, and it can distort when it's encoded. Turn on the master limiter, or bring its ceiling down.`,
            });
        }

        if (Math.abs(over) >= 1) {
            notes.push({
                level: 'hint',
                text:
                    over > 0
                        ? `It measures ${integrated.toFixed(1)} LUFS, ${over.toFixed(1)} LU over ${aim.label}'s ${aim.lufs}, so it would be turned down by about that.`
                        : `It measures ${integrated.toFixed(1)} LUFS, ${(-over).toFixed(1)} LU under ${aim.label}'s ${aim.lufs}.`,
            });
        }
    }

    const quiet = measures.rms < QUIET_RMS;

    if (measures.peak >= 0.97) {
        notes.push({
            level: 'problem',
            text: quiet
                ? 'A few moments hit the ceiling while the rest is quiet. Find what is so much louder than the rest and bring it down.'
                : 'The song reaches the ceiling, so its loudest moments get squashed. Bring the master or the loudest track down a little.',
        });
    } else if (quiet) {
        notes.push({
            level: 'problem',
            text: `The song is quiet overall (${Math.round(measures.rms)} dB). Bring the master up.`,
        });
    }

    for (const one of measured) {
        if (one.peak < 0.002) {
            notes.push({
                level: 'problem',
                text: `${one.name} makes almost no sound.`,
                track: one.id,
            });
            continue;
        }

        const under = decibels(measures.peak) - decibels(one.peak);

        if (under >= BURIED_DB) {
            notes.push({
                level: 'problem',
                text: `${one.name} is ${dB(under)} under the loudest part of the song, so it may be hard to hear. Bring its fader up.`,
                track: one.id,
            });
        }
    }

    if (measured.length >= 3) {
        for (const one of measured) {
            if (one.peak >= 0.002 && measures.rms - one.rms < DROWNING_DB) {
                notes.push({
                    level: 'problem',
                    text: `${one.name} makes up nearly all of the sound, so the other tracks hardly come through. Bring it down.`,
                    track: one.id,
                });
            }
        }
    }

    if (Math.abs(measures.side ?? 0) >= 3) {
        notes.push({
            level: 'hint',
            text: `The song leans ${dB(measures.side!)} to the ${measures.side! > 0 ? 'left' : 'right'}. Check the tracks' left or right.`,
        });
    }

    if (measures.sections.length >= 3) {
        const levels = measures.sections.map((section) => section.rms);

        if (Math.max(...levels) - Math.min(...levels) < FLAT_DB) {
            notes.push({
                level: 'hint',
                text: 'Every section is about as loud as the others, so nothing lifts. Try less in the verses, or draw the level up for a chorus.',
            });
        }
    }

    for (const track of sounding) {
        if ((track.reverb ?? 0) >= 0.7 || (track.delay ?? 0) >= 0.4) {
            notes.push({
                level: 'hint',
                text: `${track.name} has a lot of ${(track.reverb ?? 0) >= 0.7 ? 'reverb' : 'echo'}, which can blur it.`,
                track: track.id,
            });
        }

        if (track.kind === 'notes' && track.notes?.length) {
            const { bars, different } = rhythms(track.notes, song.beats);

            if (bars >= 24 && different <= bars / 10) {
                notes.push({
                    level: 'hint',
                    text: `${track.name} plays only ${different} rhythms over ${bars} bars, which can sound mechanical. Change it up from section to section.`,
                    track: track.id,
                });
            }
        }
    }

    return notes;
}

/** What can change how a song sounds, each value in a fixed place. */
const soundParts = (song: SongContent) => [
    song.tempo,
    song.beats,
    song.bars,
    song.swing ?? 0,
    (song.tempos ?? []).map((one) => [one.bar, one.bpm, !!one.ramp]),
    (song.sections ?? []).map((one) => one.bar),
    [song.mastering ?? null],
    [song.fx?.room ?? null, song.fx?.echo ?? null, song.fx?.repeats ?? null],
    song.master ?? 0,
    song.tracks.map((track) => [
        track.id,
        track.kind,
        track.instrument,
        track.volume,
        track.pan,
        track.reverb ?? 0,
        track.delay ?? 0,
        track.mute,
        track.solo,
        [track.eq?.low ?? 0, track.eq?.mid ?? 0, track.eq?.high ?? 0],
        track.comp ?? 0,
        track.duck ?? 0,
        [...(track.levels ?? [])]
            .sort((one, other) => one.bar - other.bar)
            .map((point) => [point.bar, point.db]),
        [...(track.notes ?? [])]
            .sort((one, other) => one.t - other.t || one.p - other.p)
            .map((note) => [
                note.p,
                note.t,
                note.d,
                note.v,
                note.bend?.length ? note.bend : 0,
                note.vib ?? 0,
            ]),
        (track.takes ?? []).map((take) => [
            take.file,
            take.at,
            take.offset,
            take.length,
            take.gain,
        ]),
    ]),
];

/**
 * What a song sounds like, in a few characters, to tell whether a check still
 * holds. A save puts its keys in another order and drops what is flat, and a
 * name or the words change nothing heard, so none of those count.
 */
export function soundOf(song: SongContent): string {
    const text = JSON.stringify(soundParts(song));
    let hash = text.length;

    for (let at = 0; at < text.length; at++) {
        hash = (hash * 31 + text.charCodeAt(at)) | 0;
    }

    return `${text.length}.${(hash >>> 0).toString(36)}`;
}

/** The result to keep, each number rounded so it stays small. */
export function resultOf(
    song: SongContent,
    measures: Measures,
    at: string,
): SoundCheckResult {
    // Fine enough that a very faint track doesn't come out as none at all
    const round = (value: number) => Math.round(value * 100000) / 100000;
    const tenth = (value: number) => Math.round(value * 10) / 10;

    return {
        at,
        of: soundOf(song),
        peak: round(measures.peak),
        rms: tenth(measures.rms),
        ...(measures.loudness
            ? {
                  lufs: Number.isFinite(measures.loudness.integrated)
                      ? tenth(measures.loudness.integrated)
                      : null,
                  range: tenth(measures.loudness.range),
                  truePeak: Number.isFinite(measures.loudness.truePeak)
                      ? tenth(measures.loudness.truePeak)
                      : null,
              }
            : {}),
        tracks: measures.tracks.map((one) => ({
            id: one.id,
            name: one.name,
            peak: round(one.peak),
            rms: tenth(one.rms),
        })),
        sections: measures.sections.map((section) => ({
            ...section,
            rms: tenth(section.rms),
        })),
        notes: judge(song, measures),
    };
}
