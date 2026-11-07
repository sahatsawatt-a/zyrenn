import * as Tone from 'tone';
import { CEILING_REACH, ceiling, ceilingCurve } from '../lib/ceiling';
import { MasterChain, masteringOn } from '../lib/masterChain';
import { performed } from '../lib/perform';
import type { Chain, Mastering } from '../lib/masterChain';
import { loudnessNode, masterNode, masterWorklet } from './masterNode';
import {
    DUCK_RELEASE,
    compressorFor,
    duckGain,
    echoRepeats,
    echoSeconds,
    gainOf,
    hasEq,
    kicksOf,
    levelAt,
    levelCorners,
    masterLevel,
    roomSeconds,
    autoAt,
    autoCorners,
    autoLanes,
    hasFilter,
    isRouted,
    worksOnTheWhole,
} from '../lib/mix';
import { heard } from '../lib/song';
import {
    heardAt,
    piecesOf,
    secondsAt,
    songSeconds,
    tempoAt,
    tempoSteps,
} from '../lib/tempo';
import type { NoiseKind } from '../lib/noise';
import type { Note, SongContent, Take, Track } from '../lib/song';
import {
    isStereo,
    makeClick,
    makeVoice,
    voiceOf,
    movingOf,
    noiseBuffers,
    samplesFor,
} from './instruments';
import type { Samples, Voice } from './instruments';

// The song as it sounds: a channel per track (volume, pan, mute, solo, how
// much goes to the shared reverb and delay) with its instrument and its
// notes as a Part on the Transport, or its recorded takes as players kept
// in step with the Transport; and a metronome. Kept in step with the song as
// it is edited (sync), played from a beat, looped over its bars. Live notes
// go straight to a track's instrument; the Transport's look-ahead is kept
// short, and is never in their way.
//
// What the device adds -- its buffer and its way to the speakers -- is read
// from the audio context (latency()); a key's note is placed in the song
// where the player heard the song when they pressed it (heardBeat()).

/**
 * How far ahead the song's notes are scheduled, in seconds: room for the
 * page to be busy a moment without a note coming late. Keys played live
 * never wait on it (Tone.immediate), nor do notes recorded, which are
 * placed by the audio clock.
 */
const LOOK_AHEAD = 0.1;

/** A song with nothing said about its sound, for effects made before one. */
const DEFAULT_SONG = { tempo: 120 } as SongContent;

/**
 * How the page's sound is set up, chosen in the studio and kept for the
 * device: "smooth", the default, works the sound in larger pieces and
 * schedules further ahead, so a busy computer doesn't crackle; "quick" the
 * smallest pieces, for playing keys live. Recordings land on the beat
 * either way: they are placed by the delay the device reports.
 */
export type SoundMode = 'smooth' | 'quick';

const MODE_KEY = 'zyrenn.music.mode';

export function soundMode(): SoundMode {
    try {
        return localStorage.getItem(MODE_KEY) === 'quick' ? 'quick' : 'smooth';
    } catch {
        return 'smooth';
    }
}

/** Kept for the next time the page opens; the sound is made then. */
export function keepSoundMode(mode: SoundMode): void {
    try {
        localStorage.setItem(MODE_KEY, mode);
    } catch {
        // Storage blocked: smooth, as ever
    }
}

let ready = false;

/**
 * The page's audio context, made once as the sound mode says -- before any
 * instrument, which would otherwise make the default one.
 */
function context(): void {
    if (ready) {
        return;
    }

    ready = true;
    const quick = soundMode() === 'quick';
    // The browser's own context, so it can be pointed at another output
    // (follow()) -- Tone works on it as on its own
    Tone.setContext(
        new Tone.Context({
            context: new AudioContext({
                latencyHint: quick ? 'interactive' : 'playback',
            }),
            lookAhead: quick ? LOOK_AHEAD : 0.2,
        }),
    );
}

/**
 * Sound going on to whatever is the computer's output now. When headphones
 * are plugged in or out, or the sound system restarts, a page's sound can
 * be left on an output that is gone, silent, while other pages carry on;
 * this points it at the current default again and wakes it. True when it
 * is running after.
 */
export async function follow(): Promise<boolean> {
    const raw = Tone.getContext().rawContext as AudioContext & {
        setSinkId?: (id: string) => Promise<void>;
    };

    try {
        await raw.setSinkId?.('');
    } catch {
        // Not offered by this browser, or the output still settling
    }

    if (raw.state !== 'running') {
        await raw.resume().catch(() => {});
    }

    return raw.state === 'running';
}

/** A note's start on the Transport, in its ticks. */
const ticks = (beats: number) =>
    `${Math.round(beats * Tone.getTransport().PPQ)}i`;

/**
 * The notes summed up in a few characters, to tell cheaply whether a
 * track's notes changed: a long song's thousands are not written out as
 * text on every edit.
 */
function fingerprint(notes: Note[]): string {
    let hash = notes.length;

    for (const note of notes) {
        hash =
            (hash * 31 +
                note.p * 7919 +
                Math.round(note.t * 960) * 104729 +
                Math.round(note.d * 960) * 13 +
                Math.round(note.v * 127) +
                Math.round((note.vib ?? 0) * 100) * 31 +
                (note.bend ?? []).reduce(
                    (sum, [at, by]) =>
                        sum + Math.round(at * 960) * 17 + Math.round(by * 100),
                    0,
                )) |
            0;
    }

    return `${notes.length}:${hash}`;
}

/** A recording as its list draws it: how long, and how loud along it. */
export type Heard = { duration: number; peaks: Float32Array };

/** How many loudness marks a second of a recording is drawn with. */
const PEAKS_A_SECOND = 100;

function peaksOf(buffer: AudioBuffer): Float32Array {
    const samples = buffer.getChannelData(0);
    const size = Math.max(1, Math.round(buffer.sampleRate / PEAKS_A_SECOND));
    const peaks = new Float32Array(Math.ceil(samples.length / size));

    for (let at = 0; at < peaks.length; at++) {
        let loudest = 0;

        for (
            let i = at * size;
            i < Math.min(samples.length, (at + 1) * size);
            i++
        ) {
            loudest = Math.max(loudest, Math.abs(samples[i]));
        }

        peaks[at] = loudest;
    }

    return peaks;
}

/** The room the reverb is, for how long the song says it rings. */
const roomOf = (song: SongContent) => ({
    decay: roomSeconds(song),
    preDelay: 0.01,
    wet: 1,
});

/**
 * The shared reverb and delay, each fed by what the tracks send it. Given
 * `roomOut`, what goes to the reverb goes there instead, to be put through
 * the room later.
 */
function effects(
    song: SongContent,
    out: Tone.ToneAudioNode,
    roomOut?: Tone.ToneAudioNode,
) {
    const reverb = roomOut ? null : new Tone.Reverb(roomOf(song));
    const delay = new Tone.FeedbackDelay({
        delayTime: echoSeconds(song),
        // It needs room for the longest echo: at 30 bpm, a half note
        maxDelay: 4.1,
        feedback: echoRepeats(song),
        wet: 1,
    });
    const reverbIn = new Tone.Gain(1).chain(
        ...(reverb ? [reverb, out] : [roomOut!]),
    );
    const delayIn = new Tone.Gain(1).chain(delay, out);

    return {
        reverb,
        delay,
        reverbIn,
        delayIn,
        ready: reverb?.ready ?? Promise.resolve(),
        dispose: () =>
            [reverb, delay, reverbIn, delayIn].forEach((node) =>
                node?.dispose(),
            ),
    };
}

type Effects = ReturnType<typeof effects>;

/** A track's channel, sending to the effects as much as it is set to. */
function channelOf(track: Track, out: Tone.ToneAudioNode, fx: Effects) {
    const channel = new Tone.Channel({
        volume: track.volume,
        pan: track.pan,
        // Sound with two sides keeps them: summed to one, parts of it cancel
        ...(isStereo(track.instrument) ? { channelCount: 2 } : {}),
    }).connect(out);
    const reverb = new Tone.Gain(track.reverb ?? 0).connect(fx.reverbIn);
    const delay = new Tone.Gain(track.delay ?? 0).connect(fx.delayIn);
    channel.connect(reverb);
    channel.connect(delay);

    return { channel, reverb, delay };
}

/**
 * What a track goes through before its channel, in order; `input` is where its
 * sound goes in. The EQ and the compressor are only in the way while they are
 * wanted: even flat, a split into bands colours the sound, and a compressor
 * always holds it back 6 ms, which a song made without them must not pay.
 */
function insertsOf(track: Track, into: Tone.ToneAudioNode) {
    const input = new Tone.Gain(1);
    const level = new Tone.Gain(1);
    const duck = new Tone.Gain(1);
    const gate = new Tone.Gain(1);
    level.chain(duck, gate, into);
    const inserts = {
        input,
        level,
        duck,
        gate,
        eq: null as Tone.EQ3 | null,
        filter: null as Tone.Filter | null,
        comp: null as Tone.Compressor | null,
        // Its own chain on the audio thread, only on the page and only while on
        chain: null as AudioWorkletNode | null,
        chainFor: '',
        taken: { comp: 0, limit: 0 },
        // What is in the way now, so the route is only touched when it changes
        route: '',
        dispose: () =>
            [
                input,
                level,
                duck,
                gate,
                inserts.eq,
                inserts.filter,
                inserts.comp,
                inserts.chain && { dispose: () => inserts.chain?.disconnect() },
            ].forEach((node) => node?.dispose()),
    };
    setInserts(track, inserts);

    return inserts;
}

type Inserts = ReturnType<typeof insertsOf>;

/**
 * A track on or off, on the browser's own gain. Tone's mute goes by reading
 * back a value that is still changing, so while a song played it could read
 * "muted" as "not" and leave a track silent with its button showing it on.
 */
function setHeard(gate: Tone.Gain, on: boolean): void {
    const { gain, context } = gate.input as unknown as GainNode;
    gain.cancelScheduledValues(context.currentTime);
    gain.setTargetAtTime(on ? 1 : 0, context.currentTime, 0.005);
}

/** The track's EQ and compressor as they are set now, in the way if wanted. */
function setInserts(track: Track, inserts: Inserts): void {
    const amount = track.comp ?? 0;
    const wantEq = hasEq(track);
    const wantFilter = hasFilter(track);
    const route = `${Boolean(inserts.chain)}:${wantEq}:${wantFilter}:${amount > 0}`;

    if (route !== inserts.route) {
        inserts.route = route;
        inserts.input.disconnect();
        inserts.eq?.disconnect();
        inserts.comp?.disconnect();
        inserts.chain?.disconnect();
        inserts.filter?.disconnect();
        let last: Tone.ToneAudioNode | AudioWorkletNode = inserts.input;

        if (inserts.chain) {
            Tone.connect(inserts.input, inserts.chain);
            last = inserts.chain;
        }

        if (wantEq) {
            inserts.eq ??= new Tone.EQ3();
            Tone.connect(last, inserts.eq);
            last = inserts.eq;
        }

        if (wantFilter) {
            inserts.filter ??= new Tone.Filter();
            Tone.connect(last, inserts.filter);
            last = inserts.filter;
        }

        if (amount > 0) {
            inserts.comp ??= new Tone.Compressor();
            Tone.connect(last, inserts.comp);
            last = inserts.comp;
        }

        Tone.connect(last, inserts.level);
    }

    if (inserts.eq) {
        inserts.eq.low.value = track.eq?.low ?? 0;
        inserts.eq.mid.value = track.eq?.mid ?? 0;
        inserts.eq.high.value = track.eq?.high ?? 0;
    }

    if (inserts.filter && track.filter) {
        inserts.filter.type = track.filter.type;
        inserts.filter.Q.value = track.filter.q;

        // A drawn filter is moved by its lane
        if (!track.auto?.filter?.length) {
            inserts.filter.frequency.value = track.filter.freq;
        }
    }

    if (inserts.comp && amount > 0) {
        const set = compressorFor(amount);
        inserts.comp.threshold.value = set.threshold;
        inserts.comp.ratio.value = set.ratio;
        inserts.comp.attack.value = set.attack;
        inserts.comp.release.value = set.release;
    }
}

/** The dips under each kick and the drawn level, put on a whole song's gains. */
function shapeWhole(
    track: Track,
    song: SongContent,
    level: Tone.Gain,
    duck: Tone.Gain,
    lanes?: {
        pan: Tone.Param<'audioRange'>;
        reverb: Tone.Param<'gain'>;
        delay: Tone.Param<'gain'>;
        filter: Tone.Signal<'frequency'> | null;
    },
): void {
    for (const lane of autoLanes(track)) {
        const param = lanes?.[lane];

        autoCorners(track, lane, song).forEach(([seconds, value], at) => {
            if (at === 0) {
                param?.setValueAtTime(value as never, 0);
            } else {
                param?.linearRampToValueAtTime(value as never, seconds);
            }
        });
    }

    levelCorners(track, song).forEach(([seconds, gain], at) => {
        if (at === 0) {
            level.gain.setValueAtTime(gain, 0);
        } else {
            level.gain.linearRampToValueAtTime(gain, seconds);
        }
    });

    const amount = track.duck ?? 0;

    if (amount > 0) {
        for (const beat of kicksOf(song)) {
            const at = secondsAt(song, beat);
            duck.gain.setValueAtTime(duckGain(amount), at);
            duck.gain.linearRampToValueAtTime(1, at + DUCK_RELEASE);
        }
    }
}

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
function steady(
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
function shape(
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
function playerOf(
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

type Played = {
    kind: Track['kind'];
    channel: Tone.Channel;
    reverb: Tone.Gain;
    delay: Tone.Gain;
    inserts: Inserts;
    // The settings its own synth or sample was made from
    madeOf: string;
    // Where its channel goes now: the master, or a bus by id
    goesTo: string;
    // What it sends to each bus
    sends: Map<string, Tone.Gain>;
    // What its compressor listens to, wired in
    keyFrom: string;
    keyWire: Tone.Gain | null;
    // The kicks it ducks under, and what they were last worked out from
    ducking: Tone.Part | null;
    duckedTo: string;
    // Whether it is heard now, so the gate is only touched when that changes
    on: boolean | null;
    meter: AnalyserNode | null;
    voice: Voice | null;
    instrument: string;
    part: Tone.Part | null;
    notes: string;
    // Each take's player, once its file is loaded, and what it was made for
    players: Map<string, { player: Tone.Player | null; key: string }>;
};

export class Studio {
    private played = new Map<string, Played>();
    private click: ReturnType<typeof makeClick>;
    private clickEvent: number | null = null;
    private metronome = true;
    private beats = 4;
    private fx: Effects;
    private buffers = new Map<string, Promise<AudioBuffer>>();
    readonly master: Tone.Channel;
    private limiter: Tone.WaveShaper;
    private intoLimiter: Tone.Gain;
    private masterMeter: AnalyserNode | null = null;
    // What the whole song goes through, only while something in it is on
    private chain: AudioWorkletNode | null = null;
    private workletReady = false;
    // Files its samplers play, once fetched
    private loaded = new Map<string, AudioBuffer>();
    private buses = new Map<
        string,
        {
            input: Tone.Gain;
            channel: Tone.Channel;
            chain: AudioWorkletNode | null;
            chainFor: string;
            taken: { comp: number; limit: number };
            route: string;
            meter: AnalyserNode | null;
            keyFrom: string;
            keyWire: Tone.Gain | null;
        }
    >();
    private chainFor = '';
    private chainTurn = 0;
    /** How many dB the master's compressor and limiter take off now. */
    masterReduction = { comp: 0, limit: 0 };
    private meterNode: AudioWorkletNode | null = null;
    // A step a quarter of a beat along, setting the levels drawn on tracks
    private levelEvent: number | null = null;
    /** Told as each recording is loaded: how long, how loud along it. */
    onHeard: (file: string, heard: Heard) => void = () => {};
    /** Whether the song goes round; off while a take is recorded. */
    looping = true;
    private song: SongContent | null = null;
    // The Transport's tempo steps and swing, as last set for the song
    private tempoEvents: number[] = [];
    /** Beats it goes round between, picked on the ruler; null for all of it. */
    range: [number, number] | null = null;

    constructor(private srcOf: (file: string) => string) {
        context();
        // Two channels: a Channel on its own default sums everything to one
        this.master = new Tone.Channel({ channelCount: 2 });
        // A loud chorus is bent under the top rather than clipped at the speakers
        this.limiter = new Tone.WaveShaper(ceilingCurve, 8193).toDestination();
        this.intoLimiter = new Tone.Gain(1 / CEILING_REACH);
        this.master.chain(this.intoLimiter, this.limiter);
        this.fx = effects(DEFAULT_SONG, this.master);
        this.click = makeClick();
        this.click.output.connect(this.master);
    }

    /** Sound on: a browser keeps audio off until the page is touched. */
    async wake(): Promise<void> {
        await Tone.start();
    }

    get running(): boolean {
        return Tone.getContext().state === 'running';
    }

    /**
     * What the device adds, in seconds: the buffer the audio is worked in,
     * and the way from there to the speakers.
     */
    latency(): { base: number; output: number; rate: number } {
        const raw = Tone.getContext().rawContext as AudioContext;

        return {
            base: raw.baseLatency ?? 0,
            output: raw.outputLatency ?? 0,
            rate: raw.sampleRate,
        };
    }

    // ------------------------------------------------------------ Recordings

    /** A recording's sound, loaded once. */
    buffer(file: string): Promise<AudioBuffer> {
        let loading = this.buffers.get(file);

        if (!loading) {
            loading = fetch(this.srcOf(file), { credentials: 'same-origin' })
                .then((response) => {
                    if (!response.ok) {
                        throw new Error(
                            `The recording answered ${response.status}`,
                        );
                    }

                    return response.arrayBuffer();
                })
                .then((bytes) => Tone.getContext().decodeAudioData(bytes))
                .then((buffer) => {
                    this.onHeard(file, {
                        duration: buffer.duration,
                        peaks: peaksOf(buffer),
                    });

                    return buffer;
                });
            loading.catch(() => this.buffers.delete(file));
            this.buffers.set(file, loading);
        }

        return loading;
    }

    /** A sound file's bytes as sound; refused when they aren't sound. */
    decode(bytes: ArrayBuffer): Promise<AudioBuffer> {
        return Tone.getContext().decodeAudioData(bytes);
    }

    /** A take just recorded, kept so it is not fetched back. */
    keep(file: string, buffer: AudioBuffer): void {
        this.buffers.set(file, Promise.resolve(buffer));
        this.onHeard(file, {
            duration: buffer.duration,
            peaks: peaksOf(buffer),
        });
    }

    // ------------------------------------------------------------ In step

    /** The song, as it now is: tempo, loop, tracks, notes, takes. */
    sync(song: SongContent, playAll = false): void {
        const transport = Tone.getTransport();
        this.song = song;

        // While playing, the tempo is the song's own to change as it goes
        if (transport.state !== 'started') {
            steady(transport, song.tempo);
        }

        transport.timeSignature = song.beats;
        shape(transport, song, this.tempoEvents);
        transport.loop = this.looping;
        // A range picked on the ruler goes round; otherwise the whole song
        const [from, to] = this.range ?? [0, song.bars * song.beats];
        transport.loopStart = ticks(Math.max(0, from));
        transport.loopEnd = ticks(Math.min(song.bars * song.beats, to));
        this.metronome = song.metronome;
        this.beats = song.beats;
        this.master.volume.value = masterLevel(song);
        this.shapeEffects(song);
        void this.shapeMaster(song);
        this.shapeBuses(song);

        const kept = new Set<string>();

        for (const track of song.tracks) {
            kept.add(track.id);
            this.track(track, song, playAll);
        }

        this.wireKeys(song);
        this.dropBuses(song);

        for (const [id, played] of this.played) {
            if (!kept.has(id)) {
                this.drop(played);
                this.played.delete(id);
            }
        }

        this.listen();
        this.followLevels(song);
    }

    // The default room, as effects() is first made
    private room = roomSeconds(DEFAULT_SONG);

    /** The room's length and the echo's time and repeats, as the song says. */
    /** The master chain in the path while something in it is on, and only then. */
    private async shapeMaster(song: SongContent): Promise<void> {
        const wanted = masteringOn(song.mastering)
            ? JSON.stringify(song.mastering)
            : '';

        if (wanted === this.chainFor) {
            return;
        }

        this.chainFor = wanted;
        const turn = ++this.chainTurn;

        if (!wanted) {
            if (this.chain) {
                this.master.disconnect(this.chain);
                this.chain.disconnect();
                this.chain = null;
                this.master.connect(this.intoLimiter);
                this.masterReduction = { comp: 0, limit: 0 };
            }

            return;
        }

        // A plain copy: what Vue watches can't be sent to the audio thread
        const settings = JSON.parse(wanted) as Mastering;

        if (this.chain) {
            this.chain.port.postMessage(settings);

            return;
        }

        await masterWorklet();

        // Changed again while the code was on its way
        if (turn !== this.chainTurn || this.chain) {
            return;
        }

        this.chain = masterNode(settings, (reduction) => {
            this.masterReduction = reduction;
        });
        this.master.disconnect(this.intoLimiter);
        Tone.connect(this.master, this.chain);
        Tone.connect(this.chain, this.intoLimiter);
    }

    /** Every 100 ms of what reaches the speakers comes to `told`, until stopped. */
    async startLoudness(
        told: (energy: number, peak: number) => void,
    ): Promise<void> {
        await masterWorklet();
        this.stopLoudness();
        this.meterNode = loudnessNode(told);
        Tone.connect(this.limiter, this.meterNode);
    }

    stopLoudness(): void {
        this.meterNode?.port.close();
        this.meterNode?.disconnect();

        if (this.meterNode) {
            this.limiter.disconnect(this.meterNode);
        }

        this.meterNode = null;
    }

    private shapeEffects(song: SongContent): void {
        this.fx.delay.delayTime.value = echoSeconds(song);
        this.fx.delay.feedback.value = echoRepeats(song);
        const room = roomSeconds(song);

        if (room !== this.room && this.fx.reverb) {
            this.room = room;
            this.fx.reverb.decay = room;
            void this.fx.reverb.generate();
        }
    }

    /**
     * The levels drawn on tracks, followed as the song goes, wherever it is
     * played from: a look a quarter of a beat along rather than a schedule of
     * its own for each, which a jump to another bar would leave behind.
     */
    private followLevels(song: SongContent): void {
        const transport = Tone.getTransport();

        if (this.levelEvent !== null) {
            transport.clear(this.levelEvent);
            this.levelEvent = null;
        }

        const drawn = song.tracks.filter(
            (track) => track.levels?.length || autoLanes(track).length,
        );

        for (const track of song.tracks) {
            if (!track.levels?.length) {
                this.played.get(track.id)?.inserts.level.gain.rampTo(1, 0.03);
            }
        }

        if (!drawn.length) {
            return;
        }

        const set = (time?: number) => {
            const beat =
                transport.getTicksAtTime(time ?? Tone.immediate()) /
                transport.PPQ;

            for (const track of drawn) {
                const played = this.played.get(track.id);

                if (track.levels?.length) {
                    played?.inserts.level.gain.rampTo(
                        gainOf(levelAt(track, beat, song.beats)),
                        0.05,
                        time,
                    );
                }

                for (const lane of autoLanes(track)) {
                    const value = autoAt(track, lane, beat, song.beats);
                    const param =
                        lane === 'pan'
                            ? played?.channel.pan
                            : lane === 'reverb'
                              ? played?.reverb.gain
                              : lane === 'delay'
                                ? played?.delay.gain
                                : played?.inserts.filter?.frequency;

                    (param as Tone.Param | undefined)?.rampTo(
                        value as never,
                        0.05,
                        time,
                    );
                }
            }
        };

        // Stopped, it is right from where it will start
        set();
        this.levelEvent = transport.scheduleRepeat(set, '16n', 0);
    }

    /** Dips under each kick, on the Transport; made again when they change. */
    private duckUnder(track: Track, song: SongContent, played: Played): void {
        const amount = track.duck ?? 0;
        const beats = amount > 0 ? kicksOf(song) : [];
        const key = `${amount}:${beats.join()}`;

        if (key === played.duckedTo) {
            return;
        }

        played.duckedTo = key;
        played.ducking?.dispose();
        played.ducking = null;
        played.inserts.duck.gain.cancelScheduledValues(0);
        played.inserts.duck.gain.value = 1;

        if (!beats.length) {
            return;
        }

        const transport = Tone.getTransport();
        const param = played.inserts.duck.gain;
        played.ducking = new Tone.Part<{ time: string }>(
            (time) => {
                param.setValueAtTime(duckGain(amount), time);
                param.linearRampToValueAtTime(1, time + DUCK_RELEASE);
            },
            beats.map((beat) => ({
                time: `${Math.round(beat * transport.PPQ)}i`,
            })),
        );
        played.ducking.start(0);
    }

    /** A chain on the audio thread while something in it is on, and only then. */
    private chainOn(
        chain: Chain | undefined,
        holder: {
            chain: AudioWorkletNode | null;
            chainFor: string;
            taken: { comp: number; limit: number };
        },
    ): void {
        const wanted = masteringOn(chain) ? JSON.stringify(chain) : '';

        if (wanted === holder.chainFor) {
            return;
        }

        if (!wanted) {
            holder.chain?.disconnect();
            holder.chain = null;
            holder.chainFor = '';

            return;
        }

        if (!this.workletReady) {
            // Once its code is there, the song is gone over again
            void masterWorklet().then(() => {
                this.workletReady = true;

                if (this.song) {
                    this.sync(this.song);
                }
            });

            return;
        }

        const settings = JSON.parse(wanted) as Chain;
        holder.chainFor = wanted;

        if (holder.chain) {
            holder.chain.port.postMessage(settings);
        } else {
            holder.chain = masterNode(settings, (taken) => {
                holder.taken = taken;
            });
        }
    }

    /** The buses as the song has them, each a channel into the master. */
    private shapeBuses(song: SongContent): void {
        for (const bus of song.buses ?? []) {
            let played = this.buses.get(bus.id);

            if (!played) {
                const channel = new Tone.Channel({ channelCount: 2 }).connect(
                    this.master,
                );
                played = {
                    input: new Tone.Gain(1),
                    channel,
                    chain: null,
                    chainFor: '',
                    taken: { comp: 0, limit: 0 },
                    route: '',
                    meter: null,
                    keyFrom: '',
                    keyWire: null,
                };
                played.input.channelCount = 2;
                played.input.channelCountMode = 'explicit';
                this.buses.set(bus.id, played);
            }

            this.chainOn(bus.chain, played);
            const route = String(Boolean(played.chain));

            if (route !== played.route) {
                played.route = route;
                played.input.disconnect();
                played.chain?.disconnect();

                if (played.chain) {
                    Tone.connect(played.input, played.chain);
                    Tone.connect(played.chain, played.channel);
                } else {
                    played.input.connect(played.channel);
                }
            }

            played.channel.volume.value = bus.volume;
            played.channel.pan.value = bus.pan;
            played.channel.mute = Boolean(bus.mute);
        }
    }

    /** Buses no longer wanted, once nothing goes to them: after the tracks moved. */
    private dropBuses(song: SongContent): void {
        const wanted = new Set((song.buses ?? []).map((bus) => bus.id));

        for (const [id, played] of this.buses) {
            if (!wanted.has(id)) {
                played.chain?.disconnect();
                played.keyWire?.dispose();
                played.input.dispose();
                played.channel.dispose();
                this.buses.delete(id);
            }
        }
    }

    /** Its channel into its bus or the master, and to each bus it sends to. */
    private route(track: Track, played: Played): void {
        const output = this.buses.has(track.output ?? '')
            ? (track.output as string)
            : '';

        if (output !== played.goesTo) {
            played.channel.disconnect(
                this.buses.get(played.goesTo)?.input ?? this.master,
            );
            played.goesTo = output;
            played.channel.connect(
                this.buses.get(output)?.input ?? this.master,
            );
        }

        const wanted = new Set<string>();

        for (const send of track.sends ?? []) {
            const bus = this.buses.get(send.bus);

            if (!bus) {
                continue;
            }

            wanted.add(send.bus);
            let wire = played.sends.get(send.bus);

            if (!wire) {
                wire = new Tone.Gain(0).connect(bus.input);
                played.channel.connect(wire);
                played.sends.set(send.bus, wire);
            }

            wire.gain.value = send.level;
        }

        for (const [id, wire] of played.sends) {
            if (!wanted.has(id)) {
                wire.dispose();
                played.sends.delete(id);
            }
        }
    }

    /** What each compressor listens to, once every track is there to listen to. */
    private wireKeys(song: SongContent): void {
        const wire = (
            key: string | undefined,
            chain: AudioWorkletNode | null,
            holder: { keyFrom: string; keyWire: Tone.Gain | null },
        ) => {
            const from = chain && key ? this.played.get(key) : undefined;
            const wanted = from ? key! : '';

            if (wanted === holder.keyFrom) {
                return;
            }

            holder.keyWire?.dispose();
            holder.keyWire = null;
            holder.keyFrom = wanted;

            if (from && chain) {
                holder.keyWire = new Tone.Gain(1);
                from.channel.connect(holder.keyWire);
                Tone.connect(holder.keyWire, chain, 0, 1);
            }
        };

        for (const track of song.tracks) {
            const played = this.played.get(track.id);

            if (played) {
                wire(track.chain?.comp?.key, played.inserts.chain, played);
            }
        }

        for (const bus of song.buses ?? []) {
            const played = this.buses.get(bus.id);

            if (played) {
                wire(bus.chain?.comp?.key, played.chain, played);
            }
        }
    }

    private track(track: Track, song: SongContent, playAll: boolean): void {
        let played = this.played.get(track.id);

        // One with two sides for one with one: a channel to suit
        if (
            played &&
            isStereo(played.instrument) !== isStereo(track.instrument)
        ) {
            this.drop(played);
            this.played.delete(track.id);
            played = undefined;
        }

        // Another instrument: a new voice on the same channel
        if (played && played.instrument !== track.instrument) {
            played.part?.dispose();
            played.voice?.dispose();
            played.voice = null;
            played.instrument = track.instrument;
            played.part = null;
            played.notes = '';
        }

        // Its own synth or sample changed: made again with what it now is
        const madeOf = JSON.stringify([track.synth, track.sampler]);

        if (played && played.madeOf !== madeOf) {
            played.part?.dispose();
            played.voice?.dispose();
            played.voice = null;
            played.part = null;
            played.notes = '';
            played.madeOf = madeOf;
        }

        if (!played) {
            const { channel, reverb, delay } = channelOf(
                track,
                this.master,
                this.fx,
            );
            played = {
                kind: track.kind,
                channel,
                reverb,
                delay,
                inserts: insertsOf(track, channel),
                madeOf: JSON.stringify([track.synth, track.sampler]),
                goesTo: '',
                sends: new Map(),
                keyFrom: '',
                keyWire: null,
                ducking: null,
                duckedTo: '',
                on: null,
                meter: null,
                voice: null,
                instrument: track.instrument,
                part: null,
                notes: '',
                players: new Map(),
            };
            this.played.set(track.id, played);
        }

        played.channel.volume.value = track.volume;

        // What is drawn is set as the song goes
        if (!track.auto?.pan?.length) {
            played.channel.pan.value = track.pan;
        }

        if (!track.auto?.reverb?.length) {
            played.reverb.gain.value = track.reverb ?? 0;
        }

        if (!track.auto?.delay?.length) {
            played.delay.gain.value = track.delay ?? 0;
        }

        this.chainOn(track.chain, played.inserts);
        setInserts(track, played.inserts);
        this.route(track, played);
        this.duckUnder(track, song, played);
        // Muted or left out by a solo elsewhere; every one heard when playing all
        const on = playAll || heard(track, song.tracks);

        if (on !== played.on) {
            played.on = on;
            setHeard(played.inserts.gate, on);
        }

        if (track.kind === 'audio') {
            this.takes(track, song, played);

            return;
        }

        if (!played.voice) {
            const sampledFile = track.sampler?.file;

            played.voice = voiceOf(
                track,
                undefined,
                track.instrument === 'sampler' && sampledFile
                    ? (this.loaded.get(sampledFile) ?? null)
                    : null,
            );
            played.voice.output.connect(played.inserts.input);

            // Its sample's file on the way: made again once it is here
            if (
                track.instrument === 'sampler' &&
                sampledFile &&
                !this.loaded.has(sampledFile)
            ) {
                void this.buffer(sampledFile)
                    .then((buffer) => {
                        this.loaded.set(sampledFile, buffer);
                        played!.madeOf = '';

                        if (this.song) {
                            this.sync(this.song);
                        }
                    })
                    .catch(() => {});
            }

            // Added or changed while the song plays: on at once
            if (Tone.getTransport().state === 'started') {
                played.voice.hold?.(Tone.now());
            }
        }

        if (track.kind === 'noise') {
            return;
        }

        const playedNotes = performed(track, song);
        const notes = fingerprint(playedNotes);

        if (notes !== played.notes) {
            played.voice.need?.(playedNotes.map((note) => Math.round(note.p)));
            played.part?.dispose();
            played.part = partOf(playedNotes, played.voice);
            played.notes = notes;
        }
    }

    /** Each take a player, made again only when it moved or changed. */
    private takes(track: Track, song: SongContent, played: Played): void {
        const wanted = new Set<string>();

        for (const take of (track.takes ?? []).filter((one) => !one.mute)) {
            const key = JSON.stringify([take, song.tempo]);
            wanted.add(take.id);

            if (played.players.get(take.id)?.key === key) {
                continue;
            }

            played.players.get(take.id)?.player?.dispose();
            const slot: { player: Tone.Player | null; key: string } = {
                player: null,
                key,
            };
            played.players.set(take.id, slot);

            void this.buffer(take.file)
                .then((buffer) => {
                    // Still the take as it was asked for, and still here
                    if (played.players.get(take.id) === slot) {
                        slot.player = playerOf(
                            take,
                            buffer,
                            Tone.getTransport(),
                            played.inserts.input,
                        );
                    }
                })
                .catch(() => {});
        }

        for (const [id, slot] of played.players) {
            if (!wanted.has(id)) {
                slot.player?.dispose();
                played.players.delete(id);
            }
        }
    }

    private drop(played: Played): void {
        played.sends.forEach((wire) => wire.dispose());
        played.keyWire?.dispose();
        played.part?.dispose();
        played.voice?.dispose();
        played.players.forEach((slot) => slot.player?.dispose());
        played.ducking?.dispose();
        played.inserts.dispose();
        played.meter?.disconnect();
        played.reverb.dispose();
        played.delay.dispose();
        played.channel.dispose();
    }

    /** How loud the metronome is, up or down from its own level, in dB. */
    clickLevel(db: number): void {
        this.click.level(db);
    }

    /** The metronome on the Transport: a click a beat, higher on the bar. */
    private listen(): void {
        const transport = Tone.getTransport();

        if (this.clickEvent !== null) {
            transport.clear(this.clickEvent);
        }

        this.clickEvent = transport.scheduleRepeat(
            (time) => {
                if (!this.metronome && !this.counting) {
                    return;
                }

                const beat = Math.round(
                    transport.getTicksAtTime(time) / transport.PPQ,
                );
                this.click.click(time, beat % this.beats === 0);
            },
            '4n',
            0,
        );
    }

    /**
     * Once every track's instrument can sound -- the sampled ones loaded --
     * or `most` milliseconds, whichever is first.
     */
    async ready(most = 10000): Promise<void> {
        await Promise.race([
            Promise.all(
                [...this.played.values()].map(
                    (played) => played.voice?.ready ?? Promise.resolve(),
                ),
            ),
            new Promise((resolve) => setTimeout(resolve, most)),
        ]);
    }

    /** The instruments that couldn't load, playing a simpler sound for now. */
    standingIn(): string[] {
        return [...this.played.values()]
            .filter((played) => played.voice?.standingIn?.())
            .map((played) => played.instrument);
    }

    // ------------------------------------------------------------ Playing

    /** Whether the metronome is heard anyway, while recording. */
    counting = false;

    get playing(): boolean {
        return Tone.getTransport().state === 'started';
    }

    /**
     * Play from `beat`, after `countIn` bars of clicks; the time on the
     * audio clock the song starts at.
     */
    play(beat = 0, countIn = 0): number {
        const transport = Tone.getTransport();
        // At the tempo of the bar it starts in
        if (this.song) {
            steady(transport, tempoAt(this.song, beat));
        }

        const beatTime = 60 / transport.bpm.value;
        const start = Tone.now() + countIn * this.beats * beatTime;

        for (let at = 0; at < countIn * this.beats; at++) {
            this.click.click(Tone.now() + at * beatTime, at % this.beats === 0);
        }

        transport.start(start, ticks(beat));
        this.played.forEach((played) => played.voice?.hold?.(start));

        return start;
    }

    stop(): void {
        const transport = Tone.getTransport();
        transport.stop();
        this.played.forEach((played) => played.voice?.allOff());
    }

    /** Where the song is now, in beats, as it is being worked out. */
    beat(): number {
        const transport = Tone.getTransport();

        return transport.getTicksAtTime(Tone.immediate()) / transport.PPQ;
    }

    /**
     * Where the song was as the player heard it at this moment: the sound
     * reaching their ears now left the page `output` seconds ago.
     */
    heardBeat(): number {
        const transport = Tone.getTransport();
        const { base, output } = this.latency();
        // Not before the audio clock began, which the Transport knows nothing of
        const at = Math.max(0, Tone.immediate() - base - output);

        return Math.max(0, transport.getTicksAtTime(at) / transport.PPQ);
    }

    // ------------------------------------------------------------ Meters

    /** How loud something is now, of 1, from its analyser. */
    private loudness(analyser: AnalyserNode): number {
        const samples = new Float32Array(analyser.fftSize);
        analyser.getFloatTimeDomainData(samples);
        let peak = 0;

        for (const sample of samples) {
            peak = Math.max(peak, Math.abs(sample));
        }

        return peak;
    }

    private analyser(from: Tone.ToneAudioNode): AnalyserNode {
        const raw = Tone.getContext().rawContext as AudioContext;
        const analyser = raw.createAnalyser();
        analyser.fftSize = 1024;
        // Tone's own connect, which is what it knows how to undo
        Tone.connect(from, analyser as unknown as AudioNode);

        return analyser;
    }

    /** How loud a track is now, after its fader, of 1. */
    trackLevel(id: string): number {
        const played = this.played.get(id);

        if (!played) {
            return 0;
        }

        played.meter ??= this.analyser(played.channel);

        return this.loudness(played.meter);
    }

    /** What a track's own compressor and limiter take off now. */
    trackTaken(id: string): { comp: number; limit: number } {
        return this.played.get(id)?.inserts.taken ?? { comp: 0, limit: 0 };
    }

    /** What a bus's compressor and limiter take off now. */
    busTaken(id: string): { comp: number; limit: number } {
        return this.buses.get(id)?.taken ?? { comp: 0, limit: 0 };
    }

    /** How loud a bus is now, of 1. */
    busLevel(id: string): number {
        const played = this.buses.get(id);

        if (!played) {
            return 0;
        }

        played.meter ??= this.analyser(played.channel);

        return this.loudness(played.meter);
    }

    /** How loud the whole song is now, of 1, before the ceiling. */
    masterLevelNow(): number {
        this.masterMeter ??= this.analyser(this.master);

        return this.loudness(this.masterMeter);
    }

    // ------------------------------------------------------------ Live

    down(track: string, p: number, velocity = 0.8): void {
        this.played.get(track)?.voice?.down(p, velocity);
    }

    up(track: string, p: number): void {
        this.played.get(track)?.voice?.up(p);
    }

    dispose(): void {
        const transport = Tone.getTransport();
        transport.stop();
        transport.cancel();
        this.clickEvent = null;
        this.levelEvent = null;
        this.masterMeter?.disconnect();
        this.stopLoudness();
        this.chain?.disconnect();
        this.played.forEach((played) => this.drop(played));
        this.played.clear();
        this.click.dispose();
        this.fx.dispose();
        this.master.dispose();
        this.intoLimiter.dispose();
        this.limiter.dispose();
    }
}

/** How long a piece of a rendered song goes on after its last note ends. */
const RING_OUT = 3;

/**
 * The whole song played once, from its start, as sound: every track as it
 * is set (mute and solo, reverb and delay too), its takes from `buffer`,
 * and a moment after for the last notes to ring out.
 *
 * Worked a few bars at a time and added together, each piece's notes ringing
 * on past its end. An offline context builds every note before it renders
 * any sound, then works all of them for every moment, so one song-long
 * render takes four times as long each time the song doubles -- a full song
 * never finishes. Adding pieces is the same sound because all that follows a
 * note is linear; the ceiling, which isn't, goes on after they are added.
 * Takes are few and long, so they are one piece of their own. The reverb is
 * the heaviest thing a piece would hold, so the pieces only say what goes to
 * it, and all of that goes through one room at the end.
 */
export async function renderSong(
    edited: SongContent,
    buffer: (file: string) => Promise<AudioBuffer>,
    options: RenderOptions = {},
): Promise<AudioBuffer> {
    // As it is now: it may be edited while this works
    const written: SongContent = JSON.parse(JSON.stringify(edited));
    // As they are played: done once, here, for everything below to hear the same
    const song: SongContent = {
        ...written,
        tracks: written.tracks.map((track) => ({
            ...track,
            notes: performed(track, written),
        })),
    };
    const { signal } = options;
    const { mix, toRoom } = isRouted(song)
        ? await routedMix(song, buffer, options)
        : await mixOf(song, buffer, options);

    if (toRoom) {
        signal?.throwIfAborted();
        const heardInRoom = await Tone.Offline(async () => {
            const reverb = new Tone.Reverb(roomOf(song)).toDestination();
            await reverb.ready;
            new Tone.Player(toRoom).connect(reverb).start(0);
        }, mix.duration);
        addSound(mix, heardInRoom.get() as AudioBuffer, 0, 0);
    }

    // The ceiling live play has, on what the pieces came to together, as loud
    // as the master says
    const masterGain = gainOf(masterLevel(song));

    if (masteringOn(song.mastering)) {
        const [left, right] = [mix.getChannelData(0), mix.getChannelData(1)];

        for (let i = 0; i < left.length; i++) {
            left[i] *= masterGain;
            right[i] *= masterGain;
        }

        // The same code live play's chain runs (engine/masterNode.ts)
        new MasterChain(mix.sampleRate, song.mastering).processWhole(
            left,
            right,
        );

        for (let i = 0; i < left.length; i++) {
            left[i] = ceiling(left[i]);
            right[i] = ceiling(right[i]);
        }

        return mix;
    }

    for (let c = 0; c < 2; c++) {
        const channel = mix.getChannelData(c);

        for (let i = 0; i < channel.length; i++) {
            channel[i] = ceiling(channel[i] * masterGain);
        }
    }

    return mix;
}

/** `from`'s channels from `first` on, added into `into` from `start` on. */
function addSound(
    into: AudioBuffer,
    from: AudioBuffer,
    first: number,
    start: number,
    by = 1,
): void {
    for (let c = 0; c < 2; c++) {
        const to = into.getChannelData(c);
        const sound = from.getChannelData(first + c);
        const most = Math.min(sound.length, to.length - start);

        for (let i = 0; i < most; i++) {
            to[start + i] += sound[i] * by;
        }
    }
}

/** What a track sounds like by itself after its fader, for a key to listen to. */
async function keySound(
    song: SongContent,
    id: string,
    buffer: (file: string) => Promise<AudioBuffer>,
): Promise<AudioBuffer | null> {
    const track = song.tracks.find((one) => one.id === id);

    if (!track) {
        return null;
    }

    const { mix } = await mixOf(
        {
            ...song,
            buses: [],
            tracks: [
                {
                    ...track,
                    mute: false,
                    solo: false,
                    reverb: 0,
                    delay: 0,
                    output: undefined,
                    sends: undefined,
                    chain: withoutKey(track.chain),
                },
            ],
        },
        buffer,
    );

    return mix;
}

/** A track's or a bus's chain, the compressor told to listen to its own sound. */
const withoutKey = (chain: Chain | undefined): Chain | undefined =>
    chain?.comp ? { ...chain, comp: { ...chain.comp, key: undefined } } : chain;

/** A chain on a whole sound, listening to what its compressor is told to. */
async function throughChain(
    chain: Chain | undefined,
    sound: AudioBuffer,
    song: SongContent,
    buffer: (file: string) => Promise<AudioBuffer>,
): Promise<void> {
    if (!masteringOn(chain)) {
        return;
    }

    const key =
        chain?.comp?.on && chain.comp.key
            ? await keySound(song, chain.comp.key, buffer)
            : null;

    new MasterChain(sound.sampleRate, chain).processWhole(
        sound.getChannelData(0),
        sound.getChannelData(1),
        key?.getChannelData(0),
        key?.getChannelData(1),
    );
}

/**
 * A song with buses: those that go straight to the master together, and each that
 * goes to a bus or sends to one by itself, as it sounds after its fader. Each bus
 * then hears what it was given, through its chain, fader and pan, into the mix.
 */
async function routedMix(
    song: SongContent,
    buffer: (file: string) => Promise<AudioBuffer>,
    options: RenderOptions,
): Promise<{ mix: AudioBuffer; toRoom: AudioBuffer | null }> {
    const buses = new Map((song.buses ?? []).map((bus) => [bus.id, bus]));
    const isRoutedTrack = (track: Track) =>
        (track.output && buses.has(track.output)) ||
        track.sends?.some((send) => send.level > 0 && buses.has(send.bus));
    const playing = song.tracks.filter((track) => heard(track, song.tracks));
    const routed = playing.filter(isRoutedTrack);
    const straight = playing.filter((track) => !isRoutedTrack(track));
    const { mix, toRoom: room } = await mixOf(
        {
            ...song,
            // Each heard, or not, as the whole song says
            tracks: song.tracks.map((track) => ({
                ...track,
                mute: !straight.includes(track),
                solo: false,
            })),
        },
        buffer,
        options,
    );
    let toRoom = room;
    const heardBy = new Map<string, AudioBuffer>();
    const busSound = (id: string) => {
        let sound = heardBy.get(id);

        if (!sound) {
            sound = new AudioBuffer({
                numberOfChannels: 2,
                length: mix.length,
                sampleRate: mix.sampleRate,
            });
            heardBy.set(id, sound);
        }

        return sound;
    };

    for (const track of routed) {
        options.signal?.throwIfAborted();
        const stem = await mixOf(
            {
                ...song,
                tracks: [{ ...track, mute: false, solo: false }],
            },
            buffer,
            { signal: options.signal },
        );

        if (stem.toRoom) {
            if (toRoom) {
                addSound(toRoom, stem.toRoom, 0, 0);
            } else {
                toRoom = stem.toRoom;
            }
        }

        addSound(
            track.output && buses.has(track.output)
                ? busSound(track.output)
                : mix,
            stem.mix,
            0,
            0,
        );

        for (const send of track.sends ?? []) {
            if (send.level > 0 && buses.has(send.bus)) {
                addSound(busSound(send.bus), stem.mix, 0, 0, send.level);
            }
        }
    }

    for (const [id, sound] of heardBy) {
        const bus = buses.get(id)!;

        if (bus.mute) {
            continue;
        }

        await throughChain(bus.chain, sound, song, buffer);

        // Its fader and pan, the same channel a live bus has
        const out = await Tone.Offline(
            () => {
                const channel = new Tone.Channel({
                    volume: bus.volume,
                    pan: bus.pan,
                    channelCount: 2,
                }).toDestination();
                new Tone.Player(sound).connect(channel).start(0);
            },
            sound.duration,
            2,
        );
        addSound(mix, out.get() as AudioBuffer, 0, 0);
    }

    return { mix, toRoom };
}

type RenderOptions = {
    /** Told how many of the song's bars are done. */
    progress?: (bars: number) => void;
    /** Stops it between pieces, with an AbortError. */
    signal?: AbortSignal;
    /** Told the instruments that couldn't load, once it knows. */
    standingIn?: (instruments: string[]) => void;
    /** How long a piece is, at least. */
    pieceSeconds?: number;
};

/** All the tracks heard, added up: what goes to the master, and to the room. */
async function mixOf(
    song: SongContent,
    buffer: (file: string) => Promise<AudioBuffer>,
    {
        progress,
        signal,
        standingIn,
        pieceSeconds = 4,
    }: {
        /** Told how many of the song's bars are done. */
        progress?: (bars: number) => void;
        /** Stops it between pieces, with an AbortError. */
        signal?: AbortSignal;
        /** Told the instruments that couldn't load, once it knows. */
        standingIn?: (instruments: string[]) => void;
        /** How long a piece is, at least. */
        pieceSeconds?: number;
    } = {},
): Promise<{ mix: AudioBuffer; toRoom: AudioBuffer | null }> {
    const playing = song.tracks.filter((track) => heard(track, song.tracks));
    const sounds = new Map<string, AudioBuffer>();

    for (const track of playing) {
        for (const take of track.takes ?? []) {
            sounds.set(take.file, await buffer(take.file));
        }
    }

    // What each sampler plays
    for (const track of playing) {
        if (track.instrument === 'sampler' && track.sampler?.file) {
            sounds.set(track.sampler.file, await buffer(track.sampler.file));
        }
    }

    const samples = new Map<string, Samples | undefined>();

    for (const instrument of new Set(
        playing
            .filter((track) => track.kind !== 'audio')
            .map((track) => track.instrument),
    )) {
        const pitches = new Set(
            playing
                .filter((track) => track.instrument === instrument)
                .flatMap((track) => track.notes ?? [])
                .map((note) => Math.round(note.p)),
        );

        // A track with no notes yet needs no recordings
        if (pitches.size) {
            samples.set(instrument, await samplesFor(instrument, pitches));
        }
    }

    const missing = [...samples]
        .filter(([, loaded]) => loaded && !loaded.size)
        .map(([instrument]) => instrument);

    if (missing.length) {
        standingIn?.(missing);
    }

    const sampleRate = Tone.getContext().sampleRate;
    const length = Math.ceil((songSeconds(song) + RING_OUT) * sampleRate);
    const stereo = () =>
        new AudioBuffer({ numberOfChannels: 2, length, sampleRate });
    const mix = stereo();
    const toRoom = playing.some((track) => (track.reverb ?? 0) > 0)
        ? stereo()
        : null;

    const add = addSound;

    /** `seconds` of sound from `build`, added into the mix from `at` on. */
    const addIn = async (
        at: number,
        seconds: number,
        build: (
            out: Tone.ToneAudioNode,
            fx: Effects,
            keep: (node: { dispose(): unknown }) => void,
        ) => void,
        into: AudioBuffer = mix,
    ) => {
        // All a piece made, let go once it is rendered: a song's worth of
        // them left waiting for the collector runs a phone out of memory
        const made: { dispose(): unknown }[] = [];
        let done: Tone.BaseContext | null = null;
        // Four channels: the sound itself, then what goes to the room
        const rendered = await Tone.Offline(
            async (context) => {
                done = context;
                const raw = context.rawContext;
                const split = () => raw.createChannelSplitter(2);
                const [dry, room] = [split(), split()];
                const into = raw.createChannelMerger(4);
                dry.connect(into, 0, 0);
                dry.connect(into, 1, 1);
                room.connect(into, 0, 2);
                room.connect(into, 1, 3);
                into.connect(raw.destination);
                const stereoInto = (split: ChannelSplitterNode) => {
                    const gain = new Tone.Gain(1);
                    // Always two: a splitter takes one channel as the left only
                    gain.channelCount = 2;
                    gain.channelCountMode = 'explicit';
                    gain.connect(split);

                    return gain;
                };
                const out = stereoInto(dry);
                const roomOut = stereoInto(room);
                const fx = effects(song, out, roomOut);
                made.push(out, roomOut, fx);
                build(out, fx, (node) => made.push(node));
            },
            seconds,
            4,
        );
        const sound = rendered.get() as AudioBuffer;
        const start = Math.round(at * sampleRate);
        add(into, sound, 0, start);

        if (toRoom && into === mix) {
            add(toRoom, sound, 2, start);
        }

        made.forEach((node) => node.dispose());
        (done as Tone.BaseContext | null)?.dispose();
    };

    /**
     * A channel that hears the track's whole length in one piece, with all it
     * goes through: where its sound goes in. A compressor answers to what came
     * just before, so it can't be worked in pieces and added.
     */
    const wholeChannel = (
        track: Track,
        out: Tone.ToneAudioNode,
        fx: Effects,
        keep: (node: { dispose(): unknown }) => void,
    ) => {
        const { channel, reverb, delay } = channelOf(track, out, fx);
        const inserts = insertsOf(track, channel);
        shapeWhole(track, song, inserts.level, inserts.duck, {
            pan: channel.pan as never,
            reverb: reverb.gain as never,
            delay: delay.gain as never,
            filter: inserts.filter?.frequency ?? null,
        });
        [channel, reverb, delay, inserts].forEach(keep);

        return inserts.input;
    };

    /** A piece's notes on `into`, heard as `voice`, its EQ on the way. */
    const strike = (
        notes: Note[],
        track: Track,
        start: number,
        into: Tone.ToneAudioNode,
        keep: (node: { dispose(): unknown }) => void,
    ) => {
        const voice = voiceOf(
            track,
            samples.get(track.instrument),
            track.sampler ? sounds.get(track.sampler.file) : null,
        );
        keep(voice);
        voice.output.connect(into);

        for (const note of notes) {
            voice.hit(
                note.p,
                Math.max(0, heardAt(song, note.t) - start),
                secondsOf(song, note),
                note.v,
                movingOf(note, secondsOf(song, note)),
            );
        }
    };

    if (sounds.size) {
        await addIn(0, mix.duration, (out, fx, keep) => {
            for (const track of playing) {
                if (track.kind === 'audio' && !masteringOn(track.chain)) {
                    const input = wholeChannel(track, out, fx, keep);

                    for (const take of (track.takes ?? []).filter(
                        (one) => !one.mute,
                    )) {
                        const player = new Tone.Player(sounds.get(take.file)!)
                            .connect(input)
                            .set({
                                volume: take.gain,
                                fadeIn: take.fadeIn ?? 0,
                                fadeOut: take.fadeOut ?? 0,
                            })
                            .start(
                                secondsAt(song, take.at),
                                take.offset,
                                Math.max(0.01, take.length),
                            );
                        keep(player);
                    }
                }
            }
        });
    }

    // Noise is long, and just one source going round: a piece of its own too
    const noises = playing.filter(
        (track) => track.kind === 'noise' && !masteringOn(track.chain),
    );

    if (noises.length) {
        await Promise.all(
            noises.map((track) =>
                noiseBuffers(track.instrument as NoiseKind, sampleRate),
            ),
        );
        await addIn(0, mix.duration, (out, fx, keep) => {
            for (const track of noises) {
                const input = wholeChannel(track, out, fx, keep);
                const voice = makeVoice(track.instrument);
                keep(voice);
                voice.output.connect(input);
                voice.hold?.(0);
                voice.letGo?.(mix.duration - 0.3);
            }
        });
    }

    // Compressed, ducked or drawn on: played into a sound of its own first,
    // which then goes through all of that from start to end
    const wholes = new Map<string, AudioBuffer>(
        playing
            .filter(
                (track) =>
                    masteringOn(track.chain) ||
                    ((track.kind === 'notes' || track.kind === 'drums') &&
                        worksOnTheWhole(track) &&
                        track.notes?.length),
            )
            .map((track) => [track.id, stereo()]),
    );

    // Recordings and noise with a chain of their own: gathered the same way
    for (const track of playing) {
        const whole = wholes.get(track.id);

        if (whole && track.kind === 'audio') {
            await addIn(
                0,
                mix.duration,
                (out, _fx, keep) => {
                    for (const take of (track.takes ?? []).filter(
                        (one) => !one.mute,
                    )) {
                        keep(
                            new Tone.Player(sounds.get(take.file)!)
                                .connect(out)
                                .set({
                                    volume: take.gain,
                                    fadeIn: take.fadeIn ?? 0,
                                    fadeOut: take.fadeOut ?? 0,
                                })
                                .start(
                                    secondsAt(song, take.at),
                                    take.offset,
                                    Math.max(0.01, take.length),
                                ),
                        );
                    }
                },
                whole,
            );
        } else if (whole && track.kind === 'noise') {
            await noiseBuffers(track.instrument as NoiseKind, sampleRate);
            await addIn(
                0,
                mix.duration,
                (out, _fx, keep) => {
                    const voice = makeVoice(track.instrument);
                    keep(voice);
                    voice.output.connect(out);
                    voice.hold?.(0);
                    voice.letGo?.(mix.duration - 0.3);
                },
                whole,
            );
        }
    }

    const pieces = piecesOf(song, pieceSeconds);

    for (const piece of pieces) {
        signal?.throwIfAborted();

        // On a sample, never after its first note: a time before now is refused
        const start =
            Math.floor(secondsAt(song, piece.from) * sampleRate) / sampleRate;
        const tracks = playing
            .filter((track) => track.kind === 'notes' || track.kind === 'drums')
            .map((track) => ({
                track,
                notes: (track.notes ?? [])
                    .filter((n) => n.t >= piece.from && n.t < piece.to)
                    .sort((a, b) => a.t - b.t),
            }))
            .filter(({ notes }) => notes.length);

        if (tracks.length) {
            const last = Math.max(
                ...tracks.flatMap(({ notes }) =>
                    notes.map((n) => heardAt(song, n.t) + secondsOf(song, n)),
                ),
            );

            await addIn(start, last - start + RING_OUT, (out, fx, keep) => {
                for (const { track, notes } of tracks) {
                    const whole = wholes.get(track.id);

                    if (whole) {
                        continue;
                    }

                    const { channel, reverb, delay } = channelOf(
                        track,
                        out,
                        fx,
                    );
                    [channel, reverb, delay].forEach(keep);
                    let into: Tone.ToneAudioNode = channel;

                    if (hasEq(track) || hasFilter(track)) {
                        const inserts = insertsOf(track, channel);
                        keep(inserts);
                        into = inserts.input;
                    }

                    strike(notes, track, start, into, keep);
                }
            });

            // Those heard whole: their sound alone, gathered for later
            for (const { track, notes } of tracks) {
                const whole = wholes.get(track.id);

                if (whole) {
                    await addIn(
                        start,
                        last - start + RING_OUT,
                        (out, _fx, keep) =>
                            strike(notes, track, start, out, keep),
                        whole,
                    );
                }
            }
        }

        progress?.(piece.toBar);
        // A moment for the collector to catch up
        await new Promise((resolve) => setTimeout(resolve, 0));
    }

    for (const [id, whole] of wholes) {
        signal?.throwIfAborted();
        const track = song.tracks.find((one) => one.id === id)!;
        await throughChain(track.chain, whole, song, buffer);
        await addIn(0, mix.duration, (out, fx, keep) => {
            const input = wholeChannel(track, out, fx, keep);
            keep(new Tone.Player(whole).connect(input).start(0));
        });
    }

    return { mix, toRoom };
}

/** How long a note lasts where it is in the song, in seconds. */
const secondsOf = (song: SongContent, note: Note) =>
    secondsAt(song, note.t + note.d) - secondsAt(song, note.t);
