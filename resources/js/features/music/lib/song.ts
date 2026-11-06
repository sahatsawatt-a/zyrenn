import type { Chain, Mastering } from './masterChain';
import type { Articulation, Groove, Tuning } from './perform';
import { beatAt, secondsAt } from './tempo';
// A song as the server keeps it (App\Support\Music\SongContent): tempo,
// beats to a bar, bars, and tracks -- drums and instruments with their
// notes, audio with its takes. Times are in beats (quarter notes); a drum hit
// is a note on its General MIDI pitch, so the step grid is a view of the same
// notes.

export type TrackKind = 'drums' | 'notes' | 'audio' | 'noise';

export type Note = {
    /** MIDI pitch: 60 is middle C; on drums, which drum. */
    p: number;
    /** Where it starts, in beats from the song's start. */
    t: number;
    /** How long, in beats. */
    d: number;
    /** How loud, 0 to 1. */
    v: number;
    /**
     * Its pitch moving as a string is bent or slid: [beats into the note,
     * semitones from its own pitch], gliding from one to the next.
     */
    bend?: [number, number][];
    /** Vibrato, how wide in semitones, coming in once the note has sounded. */
    vib?: number;
    /** How likely it is to play, 0 to 1; always when left out (lib/perform.ts). */
    chance?: number;
    /** How it is played. */
    art?: Articulation;
};

export type Take = {
    id: string;
    /** The Drive file it plays. */
    file: string;
    /** Where it starts in the song, in beats. */
    at: number;
    /** How much of the file's start is left out, in seconds. */
    offset: number;
    /** How long it plays, in seconds. */
    length: number;
    /** Louder or quieter, in dB. */
    gain: number;
    /** How long it fades in and out, in seconds. */
    fadeIn?: number;
    fadeOut?: number;
    /** Kept but not heard, for comping one performance from several. */
    mute?: boolean;
};

export type Track = {
    id: string;
    name: string;
    kind: TrackKind;
    instrument: string;
    /** dB, -60 to 6. */
    volume: number;
    /** -1 left to 1 right. */
    pan: number;
    /** How much goes to the shared reverb and delay, 0 to 1. */
    reverb: number;
    delay: number;
    mute: boolean;
    solo: boolean;
    /** Louder or quieter low, in the middle and high, in dB. */
    eq?: { low: number; mid: number; high: number };
    /** How hard it is evened out, 0 to 1 (lib/mix.ts). */
    comp?: number;
    /** How far it dips under each kick, 0 to 1. */
    duck?: number;
    /** Its loudness drawn over the song: points by bar, a line between. */
    levels?: LevelPoint[];
    /** A filter, in the way only while on. */
    filter?: TrackFilter;
    /** Settings drawn over the song, by bar: "db" holds the lane's value. */
    auto?: Partial<Record<AutoLane, LevelPoint[]>>;
    /** How its notes sit against the beat (lib/perform.ts). */
    groove?: Groove;
    /** Where the sustain pedal is down, from and to, in beats. */
    pedal?: [number, number][];
    /** What the "synth" instrument is set to (engine/instruments.ts). */
    synth?: SynthSettings;
    /** What the "sampler" instrument plays. */
    sampler?: SamplerSettings;
    /** Its own EQ, compressor and limiter, with every setting (lib/masterChain.ts). */
    chain?: Chain;
    /** The bus it goes to; the master when left out. */
    output?: string;
    /** How much it also sends to each bus, 0 to 1, after its fader. */
    sends?: { bus: string; level: number }[];
    notes?: Note[];
    takes?: Take[];
};

export type LevelPoint = { bar: number; db: number };

export type AutoLane = 'pan' | 'reverb' | 'delay' | 'filter';

export type TrackFilter = {
    on: boolean;
    type: 'lowpass' | 'highpass';
    /** Where it cuts, in Hz. */
    freq: number;
    /** How sharply it rings there. */
    q: number;
};

export type SynthSettings = {
    wave: 'sine' | 'triangle' | 'sawtooth' | 'square';
    /** Oscillators stacked, and how far apart in cents. */
    voices: number;
    spread: number;
    attack: number;
    decay: number;
    sustain: number;
    release: number;
    cutoff: number;
    resonance: number;
    /** How far its envelope opens the filter, in octaves. */
    sweep: number;
    /** A wobble: how fast, how wide in semitones. */
    wobbleRate: number;
    wobble: number;
};

export type SamplerSettings = {
    /** The Drive file it plays. */
    file: string;
    /** The key at which it sounds as it was recorded. */
    root: number;
    attack: number;
    release: number;
};

/** Tracks mixed together, or a copy of them worked on apart: one channel more. */
export type Bus = {
    id: string;
    name: string;
    /** dB, -60 to 6. */
    volume: number;
    /** -1 left to 1 right. */
    pan: number;
    mute?: boolean;
    chain?: Chain;
};

/** What a song's sound check found (lib/soundcheck.ts), kept for the AI too. */
export type SoundCheckResult = {
    /** When it ran. */
    at: string;
    /** What the song was then, to tell whether it has changed since. */
    of: string;
    peak: number;
    rms: number;
    /** Loudness over the whole song, in LUFS (lib/loudness.ts). */
    lufs?: number | null;
    /** How far its loud and quiet parts lie apart, in LU. */
    range?: number;
    /** The highest peak, between samples too, in dBTP. */
    truePeak?: number | null;
    tracks: { id: string; name: string; peak: number; rms: number }[];
    sections: { bar: number; name: string; rms: number }[];
    notes: SoundCheckNote[];
};

export type SoundCheckNote = {
    level: 'problem' | 'hint';
    text: string;
    /** The track it is about, to go to. */
    track?: string;
};

export type SongContent = {
    tempo: number;
    beats: number;
    bars: number;
    metronome: boolean;
    /** Its key, which the chord strip plays the chords of: "C", "F#", "Bb". */
    key: string;
    scale: 'major' | 'minor';
    /** The words to sing, each line where it starts; null not placed yet. */
    lyrics: Lyric[];
    /** Its parts, "Intro", "Verse", "Chorus", each from a bar (from 1). */
    sections: { bar: number; name: string }[];
    /** Its tempo changing from a bar, at once or gliding there (lib/tempo.ts). */
    tempos: { bar: number; bpm: number; ramp: boolean }[];
    /** How much the off-beat eighths are pushed late, 0 to 1. */
    swing: number;
    /** The room and the echo, as the whole song shares them. */
    fx?: {
        /** How long the room rings, in seconds. */
        room?: number;
        /** What the echo waits, in beats. */
        echo?: number;
        /** How much comes back each time, 0 to 0.9. */
        repeats?: number;
    };
    /** The whole song louder or quieter, in dB. */
    master?: number;
    /** How its keys are tuned, when not equal at A 440 (lib/perform.ts). */
    tuning?: Tuning;
    /** Channels that tracks can go to, and send to. */
    buses?: Bus[];
    /** What the whole song goes through at the end (lib/masterChain.ts). */
    mastering?: Mastering;
    /** The last sound check. */
    check?: SoundCheckResult;
    tracks: Track[];
};

export type Lyric = {
    t: number | null;
    text: string;
    /** The part it is in: "Verse 1", "Chorus". */
    part?: string;
};

export type OpenSong = {
    ref_id: string;
    title: string;
    content: SongContent;
    revision: number;
};

/** What each kind of track may play, as SongContent::INSTRUMENTS says. */
export const INSTRUMENTS: Record<
    TrackKind,
    { value: string; label: string }[]
> = {
    drums: [
        { value: 'kit', label: 'Drum kit' },
        { value: 'electro', label: 'Electronic kit' },
    ],
    notes: [
        { value: 'synth', label: 'Your own synth' },
        { value: 'sampler', label: 'Your own sample' },
        { value: 'piano', label: 'Grand piano' },
        { value: 'strings', label: 'Strings' },
        { value: 'cello', label: 'Cello' },
        { value: 'contrabass', label: 'Double bass' },
        { value: 'violin', label: 'Violin' },
        { value: 'guitar', label: 'Acoustic guitar' },
        { value: 'eguitar', label: 'Electric guitar, clean' },
        { value: 'jazzguitar', label: 'Jazz guitar' },
        { value: 'overdrive', label: 'Electric guitar, overdriven' },
        { value: 'rockguitar', label: 'Electric guitar, rock lead' },
        { value: 'harp', label: 'Harp' },
        { value: 'horn', label: 'French horn' },
        { value: 'trumpet', label: 'Trumpet' },
        { value: 'flute', label: 'Flute' },
        { value: 'ebass', label: 'Electric bass' },
        { value: 'choir', label: 'Choir (ooh)' },
        { value: 'timpani', label: 'Timpani' },
        { value: 'keys', label: 'Electric piano' },
        { value: 'bass', label: 'Synth bass' },
        { value: 'lead', label: 'Lead synth' },
        { value: 'pad', label: 'Pad' },
        { value: 'pluck', label: 'Pluck' },
        { value: 'bell', label: 'Bells' },
        { value: 'fm-piano', label: 'Synth piano' },
    ],
    audio: [{ value: 'audio', label: 'Recording' }],
    noise: [
        { value: 'rain', label: 'Rain' },
        { value: 'white', label: 'White noise' },
        { value: 'pink', label: 'Pink noise, softer' },
        { value: 'brown', label: 'Brown noise, deepest' },
    ],
};

/** An instrument's name as a person reads it. */
export const instrumentName = (instrument: string) =>
    Object.values(INSTRUMENTS)
        .flat()
        .find(({ value }) => value === instrument)?.label ?? instrument;

/** Said when instruments' recordings couldn't load: what is heard instead. */
export const standingInMessage = (instruments: string[]) =>
    `${instruments.map(instrumentName).join(', ')} couldn’t load, so a simpler sound is playing. Check your connection and reload the page.`;

/** The instruments played from recordings, which are credited where chosen. */
export const SAMPLED = [
    'piano',
    'strings',
    'cello',
    'contrabass',
    'violin',
    'guitar',
    'harp',
    'horn',
    'trumpet',
    'flute',
    'ebass',
    'eguitar',
    'jazzguitar',
    'overdrive',
    'rockguitar',
];

/** The drums of a kit, top to bottom as the step grid shows them. */
export const DRUMS: { p: number; name: string; short: string }[] = [
    { p: 49, name: 'Crash', short: 'CR' },
    { p: 51, name: 'Ride', short: 'RD' },
    { p: 46, name: 'Open hi-hat', short: 'OH' },
    { p: 42, name: 'Closed hi-hat', short: 'HH' },
    { p: 50, name: 'High tom', short: 'T1' },
    { p: 48, name: 'Mid tom', short: 'T2' },
    { p: 45, name: 'Low tom', short: 'T3' },
    { p: 39, name: 'Clap', short: 'CP' },
    { p: 38, name: 'Snare', short: 'SN' },
    { p: 36, name: 'Kick', short: 'KK' },
];

const NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];

/** "C4" for 60. */
export const pitchName = (p: number) =>
    `${NAMES[p % 12]}${Math.floor(p / 12) - 1}`;

export const isBlack = (p: number) => [1, 3, 6, 8, 10].includes(p % 12);

/** How long the song is, in beats. */
export const songBeats = (song: SongContent) => song.bars * song.beats;

/** Seconds a beat lasts. */
export const beatSeconds = (song: SongContent) => 60 / song.tempo;

/** "1.3" for the third beat of the first bar. */
export const barBeat = (beat: number, beats: number) =>
    `${Math.floor(beat / beats) + 1}.${Math.floor(beat % beats) + 1}`;

/** A new id for a track or a take, short and its own. */
export const newId = (taken: string[] = []) => {
    let id = '';

    do {
        id = Math.random().toString(36).slice(2, 8);
    } while (taken.includes(id));

    return id;
};

/** A new track of a kind, with a name that is not taken yet. */
export function newTrack(kind: TrackKind, tracks: Track[]): Track {
    const instrument = INSTRUMENTS[kind][0];
    const base = {
        drums: 'Drums',
        audio: 'Recording',
        noise: 'Background',
        notes: 'Piano',
    }[kind];
    let name = base;

    for (let n = 2; tracks.some((track) => track.name === name); n++) {
        name = `${base} ${n}`;
    }

    return {
        id: newId(tracks.map((track) => track.id)),
        name,
        kind,
        instrument: instrument.value,
        volume: 0,
        pan: 0,
        reverb: kind === 'audio' ? 0.15 : 0,
        delay: 0,
        mute: false,
        solo: false,
        ...(kind === 'audio' ? { takes: [] } : { notes: [] }),
    };
}

/** A take's length in beats, where it is in the song. */
export const takeBeats = (song: SongContent, take: Take) =>
    beatAt(song, secondsAt(song, take.at) + take.length) - take.at;

/** Whether a track is heard: not muted, and soloed when any track is. */
export const heard = (track: Track, tracks: Track[]) =>
    !track.mute && (track.solo || !tracks.some((one) => one.solo));
