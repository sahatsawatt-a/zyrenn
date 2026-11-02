// A sung, hummed or played tune heard as notes: the sound brought down to
// 16 kHz, its pitch found every 10 ms by YIN (de Cheveigné and Kawahara,
// 2002) -- the lag at which the sound most nearly repeats itself -- and the
// runs of one pitch kept as notes, each as loud as it was. One voice at a
// time: a chord is heard as its loudest note, if at all.

const RATE = 16000;
const FRAME = 1024;
const HOP = 160;
const LOWEST = 70;
const HIGHEST = 1000;
/** How sure a pitch must be: lower is surer (YIN's own threshold). */
const SURE = 0.15;
/** Quieter than this, a frame is taken for silence. */
const QUIET = 0.01;
/** Notes shorter than this are left out, in seconds. */
const SHORTEST = 0.08;

export type Heard = { p: number; start: number; end: number; v: number };

/** The samples of `buffer` from `from` for `length` seconds, at 16 kHz. */
function downsample(
    buffer: AudioBuffer,
    from: number,
    length: number,
): Float32Array {
    const source = buffer.getChannelData(0);
    const step = buffer.sampleRate / RATE;
    const first = Math.floor(from * buffer.sampleRate);
    const count = Math.max(0, Math.floor(length * RATE));
    const out = new Float32Array(count);

    for (let i = 0; i < count; i++) {
        const at = first + Math.floor(i * step);
        let sum = 0;
        let n = 0;

        for (
            let j = 0;
            j < Math.max(1, Math.floor(step)) && at + j < source.length;
            j++
        ) {
            sum += source[at + j];
            n++;
        }

        out[i] = n ? sum / n : 0;
    }

    return out;
}

/** The pitch of one frame as a MIDI number with its fraction, or null. */
function pitchOf(
    samples: Float32Array,
    at: number,
    diff: Float32Array,
): number | null {
    const least = Math.floor(RATE / HIGHEST);
    const most = Math.min(diff.length - 1, Math.ceil(RATE / LOWEST));

    for (let tau = 1; tau <= most; tau++) {
        let sum = 0;

        for (let i = 0; i < FRAME - most; i++) {
            const d = samples[at + i] - samples[at + i + tau];
            sum += d * d;
        }

        diff[tau] = sum;
    }

    // Each lag against the mean of those before it
    let running = 0;

    for (let tau = 1; tau <= most; tau++) {
        running += diff[tau];
        diff[tau] = running === 0 ? 1 : (diff[tau] * tau) / running;
    }

    for (let tau = least; tau < most; tau++) {
        if (diff[tau] < SURE) {
            // Down to the bottom of this dip
            while (tau + 1 < most && diff[tau + 1] < diff[tau]) {
                tau++;
            }

            // Between the samples, by the parabola through it and its neighbours
            const a = diff[tau - 1];
            const b = diff[tau];
            const c = diff[tau + 1];
            const shift = (a - c) / (2 * (a - 2 * b + c) || 1);
            const frequency = RATE / (tau + shift);

            return 69 + 12 * Math.log2(frequency / 440);
        }
    }

    return null;
}

/**
 * The notes in `length` seconds of `buffer` from `from`, each from and to
 * in seconds from `from`.
 */
export function notesIn(
    buffer: AudioBuffer,
    from = 0,
    length = buffer.duration - from,
): Heard[] {
    const samples = downsample(buffer, from, length);
    const diff = new Float32Array(Math.ceil(RATE / LOWEST) + 2);
    const frames: { p: number | null; loud: number }[] = [];

    for (let at = 0; at + FRAME < samples.length; at += HOP) {
        let power = 0;

        for (let i = 0; i < FRAME; i++) {
            power += samples[at + i] * samples[at + i];
        }

        const loud = Math.sqrt(power / FRAME);
        frames.push({
            p: loud < QUIET ? null : pitchOf(samples, at, diff),
            loud,
        });
    }

    // Each pitch the middle of it and its neighbours: a slip in one frame is not a note
    const steady = frames.map((frame, at) => {
        if (frame.p === null) {
            return null;
        }

        const near = frames
            .slice(Math.max(0, at - 2), at + 3)
            .map((one) => one.p)
            .filter((p): p is number => p !== null)
            .sort((x, y) => x - y);

        return Math.round(near[Math.floor(near.length / 2)]);
    });

    const notes: Heard[] = [];
    let run: { p: number; first: number; loud: number; n: number } | null =
        null;
    const seconds = (frame: number) => (frame * HOP + FRAME / 2) / RATE;

    const end = (frame: number) => {
        if (run && seconds(frame) - seconds(run.first) >= SHORTEST) {
            notes.push({
                p: run.p,
                start: seconds(run.first),
                end: seconds(frame),
                v: Math.min(1, 0.4 + (run.loud / run.n) * 6),
            });
        }

        run = null;
    };

    steady.forEach((p, frame) => {
        if (run && p === run.p) {
            run.loud += frames[frame].loud;
            run.n++;

            return;
        }

        end(frame);

        if (p !== null) {
            run = { p, first: frame, loud: frames[frame].loud, n: 1 };
        }
    });
    end(steady.length);

    return notes;
}
