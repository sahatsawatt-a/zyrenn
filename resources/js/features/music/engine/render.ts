import * as Tone from 'tone';
import { ceiling } from '../lib/ceiling';
import { MasterChain, masteringOn } from '../lib/masterChain';
import { performed } from '../lib/perform';
import type { Chain } from '../lib/masterChain';
import {
    gainOf,
    hasEq,
    masterLevel,
    hasFilter,
    isRouted,
    worksOnTheWhole,
} from '../lib/mix';
import { heard } from '../lib/song';
import { heardAt, piecesOf, secondsAt, songSeconds } from '../lib/tempo';
import type { NoiseKind } from '../lib/noise';
import type { Note, SongContent, Track } from '../lib/song';
import { makeVoice, voiceOf } from './instruments';
import { noiseBuffers } from './noiseVoices';
import { samplesFor } from './sampledVoices';
import type { Samples } from './sampledVoices';
import { movingOf } from './voice';
import { channelOf, effects, insertsOf, roomOf, shapeWhole } from './channels';
import type { Effects } from './channels';

// The whole song rendered offline as sound, a few bars at a time, every
// track as it is set and its takes, then through the master as it plays live.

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
