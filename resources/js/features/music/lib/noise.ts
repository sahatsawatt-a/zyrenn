// Noise a track holds under a whole song: white, pink, brown, or rain. One
// channel of it made from a seed, so the same each time, and made to go round
// with no join heard. All are as loud as each other by measure, and quiet
// enough to sit under a song with the track's level left as it is.

export type NoiseKind = 'white' | 'pink' | 'brown' | 'rain';

/** How loud each is, in dB from full scale, averaged over time. */
export const NOISE_LEVEL = -24;

/** How long a stretch of it is before it goes round, in seconds. */
export const NOISE_SECONDS = 30;

/** How long its end fades into its start, in seconds. */
const JOIN = 0.5;

/** Made first and thrown away, while the filters settle. */
const SETTLE = 1;

/** Numbers from -1 to 1, the same from the same seed. */
function randomFrom(seed: number) {
    let state = seed | 0;

    return () => {
        state = (state + 0x6d2b79f5) | 0;
        let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
        mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;

        return ((mixed ^ (mixed >>> 14)) >>> 0) / 2147483648 - 1;
    };
}

function white(length: number, random: () => number): Float32Array {
    return Float32Array.from({ length }, () => random());
}

/** Falling 3 dB an octave (Paul Kellet's filter): even to the ear. */
function pink(length: number, random: () => number): Float32Array {
    const out = new Float32Array(length);
    let [b0, b1, b2, b3, b4, b5, b6] = [0, 0, 0, 0, 0, 0, 0];

    for (let i = 0; i < length; i++) {
        const w = random();
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.969 * b2 + w * 0.153852;
        b3 = 0.8665 * b3 + w * 0.3104856;
        b4 = 0.55 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.016898;
        out[i] = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362;
        b6 = w * 0.115926;
    }

    return out;
}

/** Falling 6 dB an octave: a deep rumble, as of a far-off waterfall. */
function brown(
    length: number,
    rate: number,
    random: () => number,
): Float32Array {
    const out = new Float32Array(length);
    // Leaks away below about 20 Hz, where a speaker could only strain at it
    const keep = Math.exp((-2 * Math.PI * 20) / rate);
    let held = 0;

    for (let i = 0; i < length; i++) {
        held = keep * held + random();
        out[i] = held;
    }

    return out;
}

/** `sound` with all below `low` Hz and above `high` Hz taken down. */
function between(
    sound: Float32Array,
    rate: number,
    low: number,
    high: number,
): Float32Array {
    const out = new Float32Array(sound.length);
    const up = 1 - Math.exp((-2 * Math.PI * high) / rate);
    const down = 1 - Math.exp((-2 * Math.PI * low) / rate);
    let smooth = 0;
    let deep = 0;

    for (let i = 0; i < sound.length; i++) {
        smooth += up * (sound[i] - smooth);
        deep += down * (smooth - deep);
        out[i] = smooth - deep;
    }

    return out;
}

const rms = (sound: Float32Array) => {
    let sum = 0;

    for (const sample of sound) {
        sum += sample * sample;
    }

    return Math.sqrt(sum / Math.max(1, sound.length));
};

/** `sound` brought to `gain` over its own loudness. */
function scaled(sound: Float32Array, gain: number): Float32Array {
    const by = gain / (rms(sound) || 1);

    return sound.map((sample) => sample * by);
}

/**
 * Rain: the wash of far drops, the patter of near ones as thousands of tiny
 * bright ticks, most of them faint, and a little low weight beneath.
 */
function rain(length: number, rate: number, random: () => number) {
    const wash = scaled(between(pink(length, random), rate, 500, 9000), 1);
    const rumble = scaled(brown(length, rate, random), 0.3);
    const ticks = new Float32Array(length);
    const unit = () => (random() + 1) / 2;

    for (let drop = 0; drop < (length / rate) * 300; drop++) {
        const at = Math.floor(unit() * length);
        // Most faint, a few close by
        const loud = unit() ** 4;
        const pitch = 1200 * (7000 / 1200) ** unit();
        const fade = (0.0015 + unit() * 0.0045) * rate;
        const last = Math.min(length, at + Math.ceil(fade * 5));

        for (let i = at; i < last; i++) {
            const t = i - at;
            ticks[i] +=
                loud *
                Math.exp(-t / fade) *
                Math.sin((2 * Math.PI * pitch * t) / rate);
        }
    }

    const patter = scaled(ticks, 0.7);

    return wash.map((sample, i) => sample + rumble[i] + patter[i]);
}

/** A channel of it, `length` samples, whose end runs on into its start. */
export function noiseChannel(
    kind: NoiseKind,
    length: number,
    rate: number,
    seed: number,
): Float32Array {
    const random = randomFrom(seed);
    const join = Math.min(Math.floor(JOIN * rate), Math.floor(length / 2));
    const settle = Math.floor(SETTLE * rate);
    const whole = length + join + settle;
    const made =
        kind === 'rain'
            ? rain(whole, rate, random)
            : kind === 'brown'
              ? between(brown(whole, rate, random), rate, 20, rate / 2)
              : kind === 'pink'
                ? pink(whole, random)
                : white(whole, random);
    const used = made.subarray(settle);
    const out = new Float32Array(length);
    out.set(used.subarray(0, length));

    for (let i = 0; i < join; i++) {
        const along = ((i / join) * Math.PI) / 2;
        // Even power: the two are unrelated, so their sum keeps its loudness
        out[i] = used[i] * Math.sin(along) + used[length + i] * Math.cos(along);
    }

    return scaled(out, 10 ** (NOISE_LEVEL / 20));
}
