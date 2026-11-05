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
    notes?: Note[];
    takes?: Take[];
};

export type LevelPoint = { bar: number; db: number };

/** What a song's sound check found (lib/soundcheck.ts), kept for the AI too. */
export type SoundCheckResult = {
    /** When it ran. */
    at: string;
    /** What the song was then, to tell whether it has changed since. */
    of: string;
    peak: number;
    rms: number;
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
