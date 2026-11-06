import * as Tone from 'tone';
import { LoudnessBlocks } from '../lib/loudness';
import { MasterChain } from '../lib/masterChain';
import type { Chain, Mastering } from '../lib/masterChain';

// The audio thread's side of the master chain and the loudness meter. Each is
// given the code a finished mix goes through, written out whole, so live play and
// an export can't drift apart.

const WORKLET = `
const MasterChain = ${MasterChain.toString()};
const LoudnessBlocks = ${LoudnessBlocks.toString()};

class ZyrennMaster extends AudioWorkletProcessor {
    constructor(options) {
        super();
        this.chain = new MasterChain(sampleRate, options.processorOptions.settings);
        this.quiet = 0;
        this.port.onmessage = (event) => this.chain.set(event.data);
    }

    process(inputs, outputs) {
        const input = inputs[0];
        const output = outputs[0];

        if (!output[0]) {
            return true;
        }

        if (!input[0]) {
            output[0].fill(0);
            output[1]?.fill(0);

            // Still running out the limiter's delay, and told of its key
        }

        const left = output[0];
        const right = output[1] ?? output[0];
        if (input[0]) {
            left.set(input[0]);
            right.set(input[1] ?? input[0]);
        }
        const key = inputs[1];

        this.chain.process(
            left,
            right,
            left.length,
            key?.[0] ?? null,
            key?.[1] ?? key?.[0] ?? null,
        );

        // How much it takes off, about ten times a second
        if (++this.quiet >= 35) {
            this.quiet = 0;
            this.port.postMessage(this.chain.reduction());
        }

        return true;
    }
}

class ZyrennLoudness extends AudioWorkletProcessor {
    constructor() {
        super();
        this.blocks = new LoudnessBlocks(sampleRate);
    }

    process(inputs) {
        const input = inputs[0];

        if (input[0]) {
            this.blocks.push(
                input[0],
                input[1] ?? input[0],
                input[0].length,
                (energy, peak) => this.port.postMessage({ energy, peak }),
            );
        }

        return true;
    }
}

registerProcessor('zyrenn-master', ZyrennMaster);
registerProcessor('zyrenn-loudness', ZyrennLoudness);
`;

let loaded: Promise<void> | null = null;

/** The code, given to the audio thread once. */
export function masterWorklet(): Promise<void> {
    loaded ??= Tone.getContext().addAudioWorkletModule(
        URL.createObjectURL(
            new Blob([WORKLET], { type: 'application/javascript' }),
        ),
    );

    return loaded;
}

/** The chain as a node, for live play. */
export function masterNode(
    settings: Mastering | Chain,
    told: (reduction: { comp: number; limit: number }) => void,
): AudioWorkletNode {
    const node = Tone.getContext().createAudioWorkletNode('zyrenn-master', {
        // Its sound, then what its compressor listens to if not that
        numberOfInputs: 2,
        numberOfOutputs: 1,
        outputChannelCount: [2],
        processorOptions: { settings },
    }) as unknown as AudioWorkletNode;

    node.port.onmessage = (event: MessageEvent) => told(event.data);

    return node;
}

/** The meter as a node: each block of 100 ms comes to `told`. */
export function loudnessNode(
    told: (energy: number, peak: number) => void,
): AudioWorkletNode {
    const node = Tone.getContext().createAudioWorkletNode('zyrenn-loudness', {
        numberOfInputs: 1,
        numberOfOutputs: 0,
    }) as unknown as AudioWorkletNode;

    node.port.onmessage = (event: MessageEvent) =>
        told(event.data.energy, event.data.peak);

    return node;
}
