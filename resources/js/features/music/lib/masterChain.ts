// What the whole song goes through at the end: an EQ, a compressor and a limiter.
// One piece of code, on the audio thread for live play (engine/masterNode.ts) and
// on the finished mix for an export, so the two sound the same. It leans on nothing
// else, for the audio thread to be given it whole.

export type Mastering = {
    /** The loudness aimed at (lib/loudness.ts). */
    target?: string;
    eq?: {
        on: boolean;
        low: number;
        lowFreq: number;
        mid: number;
        midFreq: number;
        midQ: number;
        high: number;
        highFreq: number;
    };
    comp?: {
        on: boolean;
        /** The track it listens to rather than its own sound: a sidechain. */
        key?: string;
        threshold: number;
        ratio: number;
        knee: number;
        attack: number;
        release: number;
        makeup: number;
    };
    limit?: {
        on: boolean;
        gain: number;
        ceiling: number;
    };
};

export const DEFAULT_EQ = {
    on: false,
    low: 0,
    lowFreq: 100,
    mid: 0,
    midFreq: 1000,
    midQ: 1,
    high: 0,
    highFreq: 8000,
};

export const DEFAULT_COMP = {
    on: false,
    threshold: -18,
    ratio: 2,
    knee: 6,
    attack: 30,
    release: 200,
    makeup: 0,
};

// Under -1 dBTP, as it watches the samples and a peak between two can go a little over
export const DEFAULT_LIMIT = { on: false, gain: 0, ceiling: -1.5 };

/** Whether anything is switched on, so the chain is in the path at all. */
export const masteringOn = (mastering: Mastering | undefined): boolean =>
    Boolean(mastering?.eq?.on || mastering?.comp?.on || mastering?.limit?.on);

type Band = { c: number[]; state: number[][] };

export class MasterChain {
    rate: number;
    ahead: number;
    envelope: number;
    limitGain: number;
    compReduction: number;
    limitReduction: number;
    delay: Float32Array[];
    wanted: Float32Array;
    at: number;
    bands: Band[];
    eq!: NonNullable<Mastering['eq']> | null;
    comp!: NonNullable<Mastering['comp']> | null;
    limit!: NonNullable<Mastering['limit']> | null;
    attackBy = 0;
    releaseBy = 0;
    makeup = 1;
    limitIn = 1;
    limitTo = 1;
    limitBack = 0;

    constructor(rate: number, settings: Mastering | undefined) {
        this.rate = rate;
        // How far ahead the limiter sees: the delay it adds
        this.ahead = Math.round(rate * 0.005);
        this.envelope = 0;
        this.limitGain = 1;
        this.compReduction = 0;
        this.limitReduction = 0;
        this.delay = [0, 1].map(() => new Float32Array(this.ahead));
        this.wanted = new Float32Array(this.ahead).fill(1);
        this.at = 0;
        this.bands = [];
        this.set(settings);
    }

    /** New settings, without a click: what is ringing in the filters stays. */
    set(settings: Mastering | undefined): void {
        const { eq, comp, limit } = settings ?? {};
        this.eq = eq?.on ? eq : null;
        this.comp = comp?.on ? comp : null;
        this.limit = limit?.on ? limit : null;

        const old = this.bands;
        this.bands = eq?.on
            ? [
                  MasterChain.shelf(this.rate, eq.lowFreq, eq.low, false),
                  MasterChain.peak(this.rate, eq.midFreq, eq.mid, eq.midQ),
                  MasterChain.shelf(this.rate, eq.highFreq, eq.high, true),
              ].map((c, at) => ({
                  c,
                  state: old[at]?.state ?? [
                      [0, 0],
                      [0, 0],
                  ],
              }))
            : [];

        if (comp?.on) {
            this.attackBy = Math.exp(
                -1 / (Math.max(0.1, comp.attack) * 0.001 * this.rate),
            );
            this.releaseBy = Math.exp(
                -1 / (Math.max(1, comp.release) * 0.001 * this.rate),
            );
            this.makeup = 10 ** (comp.makeup / 20);
        }

        if (limit?.on) {
            this.limitIn = 10 ** (limit.gain / 20);
            this.limitTo = 10 ** (limit.ceiling / 20);
            this.limitBack = Math.exp(-1 / (0.1 * this.rate));
        }
    }

    // Filters from the Audio EQ Cookbook, as [b0, b1, b2, a1, a2]
    static shelf(
        rate: number,
        freq: number,
        db: number,
        high: boolean,
    ): number[] {
        const a = 10 ** (db / 40);
        const w = (2 * Math.PI * Math.min(freq, rate * 0.45)) / rate;
        const cos = Math.cos(w);
        const alpha = (Math.sin(w) / 2) * Math.SQRT2;
        const root = 2 * Math.sqrt(a) * alpha;
        const sign = high ? -1 : 1;
        const a0 = a + 1 + sign * (a - 1) * cos + root;

        return [
            (a * (a + 1 - sign * (a - 1) * cos + root)) / a0,
            (sign * 2 * a * (a - 1 - sign * (a + 1) * cos)) / a0,
            (a * (a + 1 - sign * (a - 1) * cos - root)) / a0,
            (-sign * 2 * (a - 1 + sign * (a + 1) * cos)) / a0,
            (a + 1 + sign * (a - 1) * cos - root) / a0,
        ];
    }

    static peak(rate: number, freq: number, db: number, q: number): number[] {
        const a = 10 ** (db / 40);
        const w = (2 * Math.PI * Math.min(freq, rate * 0.45)) / rate;
        const alpha = Math.sin(w) / (2 * Math.max(0.1, q));
        const a0 = 1 + alpha / a;

        return [
            (1 + alpha * a) / a0,
            (-2 * Math.cos(w)) / a0,
            (1 - alpha * a) / a0,
            (-2 * Math.cos(w)) / a0,
            (1 - alpha / a) / a0,
        ];
    }

    /** Works on `length` samples of each side, where they are. */
    process(
        left: Float32Array,
        right: Float32Array,
        length: number,
        keyLeft?: ArrayLike<number> | null,
        keyRight?: ArrayLike<number> | null,
    ): void {
        for (const { c, state } of this.bands) {
            for (let side = 0; side < 2; side++) {
                const samples = side === 0 ? left : right;
                const s = state[side];

                for (let i = 0; i < length; i++) {
                    const x = samples[i];
                    const y = c[0] * x + s[0];
                    s[0] = c[1] * x - c[3] * y + s[1];
                    s[1] = c[2] * x - c[4] * y;
                    samples[i] = y;
                }
            }
        }

        if (this.comp) {
            this.compress(left, right, length, keyLeft, keyRight);
        }

        if (this.limit) {
            this.limitTo0(left, right, length);
        }
    }

    compress(
        left: Float32Array,
        right: Float32Array,
        length: number,
        keyLeft?: ArrayLike<number> | null,
        keyRight?: ArrayLike<number> | null,
    ): void {
        const { threshold, ratio, knee } = this.comp!;
        const slope = 1 - 1 / Math.max(1, ratio);
        let most = 0;

        for (let i = 0; i < length; i++) {
            // Both sides by the louder, so the middle doesn't wander
            // Told by the key where there is one: this ducks under that
            const level = keyLeft
                ? Math.max(Math.abs(keyLeft[i]), Math.abs(keyRight?.[i] ?? 0))
                : Math.max(Math.abs(left[i]), Math.abs(right[i]));
            const db = level > 1e-6 ? 20 * Math.log10(level) : -120;
            const over = db - threshold;
            // How far it should come down, curving in across the knee
            const wanted =
                knee > 0 && Math.abs(over) <= knee / 2
                    ? (slope * (over + knee / 2) ** 2) / (2 * knee)
                    : over > 0
                      ? slope * over
                      : 0;
            const by = wanted > this.envelope ? this.attackBy : this.releaseBy;
            this.envelope = wanted + by * (this.envelope - wanted);
            const gain = 10 ** (-this.envelope / 20) * this.makeup;
            left[i] *= gain;
            right[i] *= gain;
            most = Math.max(most, this.envelope);
        }

        this.compReduction = most;
    }

    limitTo0(left: Float32Array, right: Float32Array, length: number): void {
        const [dl, dr] = this.delay;
        const size = this.ahead;
        let most = 0;

        for (let i = 0; i < length; i++) {
            const l = left[i] * this.limitIn;
            const r = right[i] * this.limitIn;
            const level = Math.max(Math.abs(l), Math.abs(r));

            // What this sample will need, known before it comes out
            this.wanted[this.at] =
                level > this.limitTo ? this.limitTo / level : 1;
            let need = 1;

            for (let at = 0; at < size; at++) {
                need = Math.min(need, this.wanted[at]);
            }

            this.limitGain =
                need < this.limitGain
                    ? need
                    : need + this.limitBack * (this.limitGain - need);

            const out = (this.at + 1) % size;
            left[i] = dl[out] * this.limitGain;
            right[i] = dr[out] * this.limitGain;
            dl[this.at] = l;
            dr[this.at] = r;
            this.at = out;
            most = Math.max(most, -20 * Math.log10(this.limitGain));
        }

        this.limitReduction = most;
    }

    /** How many dB each is taking off now. */
    reduction(): { comp: number; limit: number } {
        return {
            comp: this.comp ? this.compReduction : 0,
            limit: this.limit ? this.limitReduction : 0,
        };
    }

    /** The whole of a finished mix, lined up again after the limiter's delay. */
    processWhole(
        left: Float32Array,
        right: Float32Array,
        keyLeft?: Float32Array | null,
        keyRight?: Float32Array | null,
    ): void {
        // The sample it just took in comes out this many later
        const ahead = this.limit ? this.ahead - 1 : 0;
        const length = left.length;
        const l = new Float32Array(length + ahead);
        const r = new Float32Array(length + ahead);
        l.set(left);
        r.set(right);
        // The key past the end of the sound is silence
        const key = (samples?: Float32Array | null) => {
            if (!samples) {
                return null;
            }

            const whole = new Float32Array(length + ahead);
            whole.set(
                samples.subarray(0, Math.min(samples.length, whole.length)),
            );

            return whole;
        };
        this.process(l, r, length + ahead, key(keyLeft), key(keyRight));
        left.set(l.subarray(ahead));
        right.set(r.subarray(ahead));
    }
}

/** What a track or a bus goes through: the same parts as the master. */
export type Chain = Pick<Mastering, 'eq' | 'comp' | 'limit'>;
