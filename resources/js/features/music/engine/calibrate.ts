import * as Tone from 'tone';
import type { Mic } from './recorder';

// How long this device takes from the page's sound to its input -- out
// through the speakers or headphones, back in through the microphone -- so
// a take recorded along with the song is moved back by that and lands on
// the beat. Measured two ways:
//
// - By ear and microphone (loopback): clicks played out loud, heard by the
//   microphone; the time from each click to where it is heard, the middle
//   of them. Needs speakers, not headphones, and a quiet room.
// - By tapping along: clicks played, a key tapped with each; that is the
//   way out (a key comes in at once), and the input's own delay as the
//   browser says is added for the way in.
//
// Kept for the device in this browser (localStorage): a per-device setting.

const KEY = 'zyrenn.music.roundTrip';
const CLICKS = 8;
const GAP = 0.6;

export type RoundTrip = { seconds: number; how: 'loopback' | 'tap' | 'guess' };

export function keptRoundTrip(): RoundTrip | null {
    try {
        const kept = JSON.parse(localStorage.getItem(KEY) ?? 'null');

        return typeof kept?.seconds === 'number' ? kept : null;
    } catch {
        return null;
    }
}

export function keepRoundTrip(trip: RoundTrip): void {
    try {
        localStorage.setItem(KEY, JSON.stringify(trip));
    } catch {
        // Storage blocked: measured again next time
    }
}

/** Until it is measured: what the device says of its way out, and of its way in. */
export function guessRoundTrip(mic: Mic | null): RoundTrip {
    const raw = Tone.getContext().rawContext as unknown as AudioContext;

    return {
        seconds:
            (raw.baseLatency ?? 0) * 2 +
            (raw.outputLatency ?? 0) +
            (mic?.inputLatency() ?? 0),
        how: 'guess',
    };
}

/** Clicks at set times from a moment from now; the times they were played at. */
function clicks(): { times: number[]; done: number; dispose: () => void } {
    const synth = new Tone.MembraneSynth({
        pitchDecay: 0.005,
        octaves: 2,
        envelope: { attack: 0.0005, decay: 0.03, sustain: 0, release: 0.01 },
    }).toDestination();
    const first = Tone.immediate() + 0.5;
    const times = Array.from({ length: CLICKS }, (_, at) => first + at * GAP);

    times.forEach((time) => synth.triggerAttackRelease('C6', 0.02, time, 1));

    return {
        times,
        done: times[times.length - 1] + 0.7,
        dispose: () => setTimeout(() => synth.dispose(), 1500),
    };
}

const median = (values: number[]) => {
    const sorted = [...values].sort((a, b) => a - b);

    return sorted[Math.floor(sorted.length / 2)];
};

/**
 * Loopback: clicks heard back by the microphone. Null when too few of them
 * were heard -- headphones on, the volume down, a noisy room.
 */
export async function loopback(mic: Mic): Promise<RoundTrip | null> {
    const played = clicks();
    mic.record();
    await new Promise((resolve) =>
        setTimeout(resolve, (played.done - Tone.immediate()) * 1000),
    );
    const recorded = await mic.stop();
    played.dispose();

    const { samples, start, rate } = recorded;
    const delays: number[] = [];

    for (const time of played.times) {
        const from = Math.max(0, Math.round((time - start) * rate));
        const to = Math.min(samples.length, from + Math.round(0.4 * rate));
        // The quiet just before the click, to tell it from the room
        const before = samples.subarray(
            Math.max(0, from - Math.round(0.1 * rate)),
            from,
        );
        const floor = Math.sqrt(
            before.reduce((sum, sample) => sum + sample * sample, 0) /
                Math.max(1, before.length),
        );
        let loudest = 0;

        for (let at = from; at < to; at++) {
            loudest = Math.max(loudest, Math.abs(samples[at]));
        }

        if (loudest < Math.max(0.02, floor * 6)) {
            continue;
        }

        const threshold = Math.max(loudest * 0.35, floor * 4);

        for (let at = from; at < to; at++) {
            if (Math.abs(samples[at]) >= threshold) {
                delays.push(at / rate + start - time);
                break;
            }
        }
    }

    if (delays.length < CLICKS / 2) {
        return null;
    }

    return { seconds: Math.max(0, median(delays)), how: 'loopback' };
}

/**
 * Tapping along: the clicks are played, and `tapped` collects when a key
 * was pressed with each (on the audio clock); the way out is the middle
 * of how late the taps were, the first two left out as the ear finds the
 * beat. Null when too few taps were near a click.
 */
export async function tapAlong(
    mic: Mic | null,
    tapped: number[],
): Promise<RoundTrip | null> {
    const played = clicks();
    await new Promise((resolve) =>
        setTimeout(resolve, (played.done - Tone.immediate()) * 1000),
    );
    played.dispose();

    const delays = tapped
        .map((tap) => {
            const nearest = played.times.reduce((best, time) =>
                Math.abs(tap - time) < Math.abs(tap - best) ? time : best,
            );

            return {
                click: played.times.indexOf(nearest),
                late: tap - nearest,
            };
        })
        .filter(({ click, late }) => click >= 2 && Math.abs(late) < GAP / 2)
        .map(({ late }) => late);

    if (delays.length < 3) {
        return null;
    }

    return {
        seconds: Math.max(0, median(delays) + (mic?.inputLatency() ?? 0)),
        how: 'tap',
    };
}
