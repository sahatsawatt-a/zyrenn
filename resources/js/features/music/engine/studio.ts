import * as Tone from 'tone';
import { CEILING_REACH, ceilingCurve } from '../lib/ceiling';
import { masteringOn } from '../lib/masterChain';
import { performed } from '../lib/perform';
import type { Chain, Mastering } from '../lib/masterChain';
import { loudnessNode, masterNode, masterWorklet } from './masterNode';
import {
    DUCK_RELEASE,
    duckGain,
    echoRepeats,
    echoSeconds,
    gainOf,
    kicksOf,
    levelAt,
    masterLevel,
    roomSeconds,
    autoAt,
    autoLanes,
} from '../lib/mix';
import { heard } from '../lib/song';
import { tempoAt } from '../lib/tempo';
import type { Note, SongContent, Track } from '../lib/song';
import { makeClick, voiceOf } from './instruments';
import { isStereo } from './sampledVoices';
import type { Voice } from './voice';
import { context } from './audioContext';
import {
    channelOf,
    effects,
    insertsOf,
    setHeard,
    setInserts,
} from './channels';
import type { Effects, Inserts } from './channels';
import { partOf, playerOf, shape, steady } from './parts';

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

/** A song with nothing said about its sound, for effects made before one. */
const DEFAULT_SONG = { tempo: 120 } as SongContent;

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
