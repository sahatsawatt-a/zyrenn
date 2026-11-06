// Loudness as streaming services and broadcasters measure it: ITU-R BS.1770 and
// EBU R128. LoudnessBlocks reads the sound and has nothing else to lean on, so
// that the audio thread can run the same code (engine/masterNode.ts).

/** One block of the sound, 100 ms long: how much weighted energy it held. */
type Stage = {
    c: number[];
    x1: number;
    x2: number;
    y1: number;
    y2: number;
};

export class LoudnessBlocks {
    size: number;
    energy: number;
    count: number;
    peak: number;
    filters: Stage[][];
    taps: Float32Array[];
    history: Float32Array[];

    constructor(rate: number) {
        this.size = Math.round(rate * 0.1);
        this.energy = 0;
        this.count = 0;
        this.peak = 0;
        this.filters = [0, 1].map(() => LoudnessBlocks.weighting(rate));
        this.taps = LoudnessBlocks.oversampling();
        this.history = [0, 1].map(() => new Float32Array(12));
    }

    /** The K-weighting filter of BS.1770, its two stages at any sample rate. */
    static weighting(rate: number): Stage[] {
        // Stage one: the head, a shelf up at high frequencies
        let f = 1681.974450955533;
        const gain = 3.999843853973347;
        let q = 0.7071752369554196;
        let k = Math.tan((Math.PI * f) / rate);
        const vh = 10 ** (gain / 20);
        const vb = vh ** 0.4996667741545416;
        let a0 = 1 + k / q + k * k;
        const shelf = [
            (vh + (vb * k) / q + k * k) / a0,
            (2 * (k * k - vh)) / a0,
            (vh - (vb * k) / q + k * k) / a0,
            (2 * (k * k - 1)) / a0,
            (1 - k / q + k * k) / a0,
        ];

        // Stage two: low frequencies count for less
        f = 38.13547087602444;
        q = 0.5003270373238773;
        k = Math.tan((Math.PI * f) / rate);
        a0 = 1 + k / q + k * k;
        const low = [
            1,
            -2,
            1,
            (2 * (k * k - 1)) / a0,
            (1 - k / q + k * k) / a0,
        ];

        return [
            { c: shelf, x1: 0, x2: 0, y1: 0, y2: 0 },
            { c: low, x1: 0, x2: 0, y1: 0, y2: 0 },
        ];
    }

    /** Four times the samples, for peaks that fall between two of them. */
    static oversampling(): Float32Array[] {
        const phases = [];

        for (let phase = 1; phase < 4; phase++) {
            const taps = new Float32Array(12);

            for (let at = 0; at < 12; at++) {
                const x = at - 5.5 + (phase / 4 - 0.5);
                const sinc =
                    x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
                // A Hann window across the twelve taps
                const window = 0.5 + 0.5 * Math.cos((Math.PI * x) / 6);
                taps[at] = sinc * window;
            }

            phases.push(taps);
        }

        return phases;
    }

    /**
     * Reads `length` samples of each side; `told` gets each block finished,
     * with its energy and the highest true peak since the last one.
     */
    push(
        left: ArrayLike<number>,
        right: ArrayLike<number>,
        length: number,
        told: (energy: number, peak: number) => void,
    ): void {
        const [fl, fr] = this.filters;
        const [hl, hr] = this.history;

        for (let i = 0; i < length; i++) {
            let sum = 0;

            for (let side = 0; side < 2; side++) {
                const sample = side === 0 ? left[i] : right[i];
                const stages = side === 0 ? fl : fr;
                const history = side === 0 ? hl : hr;
                let value = sample;

                for (const stage of stages) {
                    const { c } = stage;
                    const out =
                        c[0] * value +
                        c[1] * stage.x1 +
                        c[2] * stage.x2 -
                        c[3] * stage.y1 -
                        c[4] * stage.y2;
                    stage.x2 = stage.x1;
                    stage.x1 = value;
                    stage.y2 = stage.y1;
                    stage.y1 = out;
                    value = out;
                }

                sum += value * value;

                // The sample itself, then those between it and the last
                history.copyWithin(0, 1);
                history[11] = sample;
                this.peak = Math.max(this.peak, Math.abs(sample));

                for (const taps of this.taps) {
                    let between = 0;

                    for (let at = 0; at < 12; at++) {
                        between += taps[at] * history[at];
                    }

                    this.peak = Math.max(this.peak, Math.abs(between));
                }
            }

            this.energy += sum;
            this.count++;

            if (this.count === this.size) {
                told(this.energy / this.size, this.peak);
                this.energy = 0;
                this.count = 0;
                this.peak = 0;
            }
        }
    }
}

export type Loudness = {
    /** The last 400 ms, in LUFS. */
    momentary: number;
    /** The last 3 s, in LUFS. */
    shortTerm: number;
    /** The whole of it, gated, in LUFS: what a service compares with its target. */
    integrated: number;
    /** The loudest 3 s, in LUFS. */
    shortTermMost: number;
    /** How far the loud and quiet parts lie apart, in LU (EBU Tech 3342). */
    range: number;
    /** The highest peak, between samples too, in dBTP. */
    truePeak: number;
};

const SILENT = -Infinity;
const toLufs = (energy: number) =>
    energy > 0 ? -0.691 + 10 * Math.log10(energy) : SILENT;
const fromLufs = (lufs: number) => 10 ** ((lufs + 0.691) / 10);

const average = (values: number[]) =>
    values.reduce((sum, one) => sum + one, 0) / Math.max(1, values.length);

/** The energy over each window of `size` blocks, moved on one block at a time. */
const windows = (blocks: number[], size: number): number[] => {
    const found: number[] = [];
    let sum = 0;

    blocks.forEach((energy, at) => {
        sum += energy;

        if (at >= size) {
            sum -= blocks[at - size];
        }

        if (at >= size - 1) {
            found.push(sum / size);
        }
    });

    return found;
};

/** What the blocks come to. They are 100 ms each; peak is the highest of all. */
export function loudnessOf(blocks: number[], peak: number): Loudness {
    const gating = windows(blocks, 4);
    const shorts = windows(blocks, 30);

    // Gated: silence doesn't count, nor what lies 10 LU below the rest
    const audible = gating.filter((energy) => toLufs(energy) > -70);
    const gate = fromLufs(toLufs(average(audible)) - 10);
    const counted = audible.filter((energy) => energy > gate);

    // The same over 3 s, 20 LU down, between the 10th and 95th percentiles
    const heard = shorts.filter((energy) => toLufs(energy) > -70);
    const rangeGate = fromLufs(toLufs(average(heard)) - 20);
    const inRange = heard
        .filter((energy) => energy > rangeGate)
        .map(toLufs)
        .sort((a, b) => a - b);
    const percentile = (share: number) =>
        inRange[Math.round((inRange.length - 1) * share)];

    return {
        momentary: toLufs(gating.at(-1) ?? 0),
        shortTerm: toLufs(shorts.at(-1) ?? average(blocks.slice(-30))),
        integrated: counted.length ? toLufs(average(counted)) : SILENT,
        shortTermMost: Math.max(SILENT, ...heard.map(toLufs)),
        range: inRange.length ? percentile(0.95) - percentile(0.1) : 0,
        truePeak: peak > 0 ? 20 * Math.log10(peak) : SILENT,
    };
}

/** The loudness of a whole sound. */
export function measureLoudness(
    left: Float32Array,
    right: Float32Array,
    rate: number,
): Loudness {
    const reader = new LoudnessBlocks(rate);
    const blocks: number[] = [];
    let most = 0;

    reader.push(left, right, left.length, (energy: number, peak: number) => {
        blocks.push(energy);
        most = Math.max(most, peak);
    });

    return loudnessOf(blocks, most);
}

/** Where a song may be aimed, and what each one's loudness is compared with. */
export const LOUDNESS_TARGETS: {
    key: string;
    label: string;
    lufs: number;
    truePeak: number;
}[] = [
    // Spotify's own figures; the others as they are generally given
    { key: 'spotify', label: 'Spotify', lufs: -14, truePeak: -1 },
    { key: 'youtube', label: 'YouTube', lufs: -14, truePeak: -1 },
    { key: 'apple', label: 'Apple Music', lufs: -16, truePeak: -1 },
    {
        key: 'broadcast',
        label: 'Broadcast (EBU R128)',
        lufs: -23,
        truePeak: -1,
    },
];

/** The target a song is aimed at. */
export const targetOf = (key: string | undefined) =>
    LOUDNESS_TARGETS.find((one) => one.key === key) ?? LOUDNESS_TARGETS[0];
