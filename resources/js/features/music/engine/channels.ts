import * as Tone from 'tone';
import {
    DUCK_RELEASE,
    compressorFor,
    duckGain,
    echoRepeats,
    echoSeconds,
    hasEq,
    kicksOf,
    levelCorners,
    roomSeconds,
    autoCorners,
    autoLanes,
    hasFilter,
} from '../lib/mix';
import { secondsAt } from '../lib/tempo';
import type { SongContent, Track } from '../lib/song';
import { isStereo } from './sampledVoices';

// What a track goes through on its way out, live in the studio and in a
// song rendered offline alike: the shared reverb and delay, its channel and
// its inserts (EQ, filter, compressor, level drawn, ducking), set as the
// song says.

/** The room the reverb is, for how long the song says it rings. */
export const roomOf = (song: SongContent) => ({
    decay: roomSeconds(song),
    preDelay: 0.01,
    wet: 1,
});

/**
 * The shared reverb and delay, each fed by what the tracks send it. Given
 * `roomOut`, what goes to the reverb goes there instead, to be put through
 * the room later.
 */
export function effects(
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

export type Effects = ReturnType<typeof effects>;

/** A track's channel, sending to the effects as much as it is set to. */
export function channelOf(track: Track, out: Tone.ToneAudioNode, fx: Effects) {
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
export function insertsOf(track: Track, into: Tone.ToneAudioNode) {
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

export type Inserts = ReturnType<typeof insertsOf>;

/**
 * A track on or off, on the browser's own gain. Tone's mute goes by reading
 * back a value that is still changing, so while a song played it could read
 * "muted" as "not" and leave a track silent with its button showing it on.
 */
export function setHeard(gate: Tone.Gain, on: boolean): void {
    const { gain, context } = gate.input as unknown as GainNode;
    gain.cancelScheduledValues(context.currentTime);
    gain.setTargetAtTime(on ? 1 : 0, context.currentTime, 0.005);
}

/** The track's EQ and compressor as they are set now, in the way if wanted. */
export function setInserts(track: Track, inserts: Inserts): void {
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
export function shapeWhole(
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
