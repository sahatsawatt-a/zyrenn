import * as Tone from 'tone';

// The microphone, or whatever input is chosen, recorded on the audio thread
// (an AudioWorklet): the samples as they came, with no encoding on the way,
// and the frame the first of them was heard at -- so a take is placed on
// the song's beat by the audio clock itself, then moved back by the round
// trip the device was measured to take (calibrate.ts). The input's own
// processing -- echo cancelling, noise suppression, gain riding -- is off:
// each adds delay and changes the sound. Hearing oneself through the page
// is a switch, off by default: a headphone socket on the audio interface
// does it with no delay at all.

const WORKLET = `
class ZyrennRecorder extends AudioWorkletProcessor {
    constructor() {
        super();
        this.on = false;
        this.kept = [];
        this.size = 0;
        this.port.onmessage = (event) => {
            if (event.data === 'start') {
                this.on = true;
                this.first = true;
            } else if (event.data === 'stop') {
                this.on = false;
                this.flush();
                this.port.postMessage({ done: true });
            }
        };
    }

    flush() {
        if (!this.size) {
            return;
        }

        const samples = new Float32Array(this.size);
        let at = 0;

        for (const block of this.kept) {
            samples.set(block, at);
            at += block.length;
        }

        this.kept = [];
        this.size = 0;
        this.port.postMessage({ samples }, [samples.buffer]);
    }

    process(inputs) {
        const channel = inputs[0] && inputs[0][0];

        if (this.on && channel) {
            if (this.first) {
                this.first = false;
                this.port.postMessage({ frame: currentFrame });
            }

            this.kept.push(channel.slice(0));
            this.size += channel.length;

            if (this.size >= 8192) {
                this.flush();
            }
        }

        return true;
    }
}

registerProcessor('zyrenn-recorder', ZyrennRecorder);
`;

let loaded: Promise<void> | null = null;

/** The recorder's code, given to the audio thread once. */
function worklet(): Promise<void> {
    loaded ??= Tone.getContext().addAudioWorkletModule(
        URL.createObjectURL(
            new Blob([WORKLET], { type: 'application/javascript' }),
        ),
    );

    return loaded;
}

export type Recorded = {
    samples: Float32Array;
    /** When the first sample was heard, on the audio clock. */
    start: number;
    rate: number;
    /** Whether `start` is the audio thread's own, not when recording was asked. */
    timed: boolean;
};

export class Mic {
    private stream: MediaStream | null = null;
    private source: MediaStreamAudioSourceNode | null = null;
    private node: AudioWorkletNode | null = null;
    private silence: GainNode | null = null;
    private monitor: Tone.Gain;
    private parts: Float32Array[] = [];
    // When the first sample was heard, once the audio thread says; when asked, until then
    private start: number | null = null;
    private asked = 0;
    private finished: (() => void) | null = null;
    device = '';

    constructor(to: Tone.ToneAudioNode) {
        this.monitor = new Tone.Gain(0).connect(to);
    }

    get open(): boolean {
        return this.stream !== null;
    }

    /** The inputs there are; their names once the page may use one. */
    static async devices(): Promise<{ id: string; name: string }[]> {
        const found = await navigator.mediaDevices.enumerateDevices();

        return found
            .filter((device) => device.kind === 'audioinput')
            .map((device, at) => ({
                id: device.deviceId,
                name: device.label || `Input ${at + 1}`,
            }));
    }

    /** The input, asked for, its own processing off. */
    async openInput(device = ''): Promise<void> {
        this.close();
        await worklet();

        this.stream = await navigator.mediaDevices.getUserMedia({
            audio: {
                ...(device ? { deviceId: { exact: device } } : {}),
                echoCancellation: false,
                noiseSuppression: false,
                autoGainControl: false,
                channelCount: 1,
                // As little as the device allows
                latency: 0,
            } as MediaTrackConstraints,
        });
        this.device =
            this.stream.getAudioTracks()[0]?.getSettings().deviceId ?? device;

        const context = Tone.getContext();
        const raw = context.rawContext as unknown as AudioContext;
        this.source = raw.createMediaStreamSource(this.stream);
        this.node = context.createAudioWorkletNode('zyrenn-recorder', {
            numberOfInputs: 1,
            numberOfOutputs: 1,
        }) as unknown as AudioWorkletNode;
        // Pulled along with everything else, and heard by nobody
        this.silence = raw.createGain();
        this.silence.gain.value = 0;
        this.source.connect(this.node);
        this.node.connect(this.silence);
        this.silence.connect(raw.destination);
        Tone.connect(this.source, this.monitor);

        this.node.port.onmessage = (event: MessageEvent) => {
            const data = event.data as {
                frame?: number;
                samples?: Float32Array;
                done?: boolean;
            };

            if (data.frame !== undefined) {
                this.start = data.frame / raw.sampleRate;
            }

            if (data.samples) {
                this.parts.push(data.samples);
            }

            if (data.done) {
                this.finished?.();
            }
        };
    }

    /**
     * How long the input itself says it takes, in seconds, where the browser
     * says (Chrome does); otherwise nothing is assumed.
     */
    inputLatency(): number {
        const settings = this.stream?.getAudioTracks()[0]?.getSettings() as
            | (MediaTrackSettings & { latency?: number })
            | undefined;

        return settings?.latency ?? 0;
    }

    /** Hearing oneself through the page, or not. */
    hear(on: boolean): void {
        this.monitor.gain.rampTo(on ? 1 : 0, 0.02);
    }

    record(): void {
        this.parts = [];
        this.start = null;
        this.asked = Tone.immediate();
        this.node?.port.postMessage('start');
    }

    /** What was recorded since record(), once the audio thread has sent it all. */
    async stop(): Promise<Recorded> {
        const done = new Promise<void>((resolve) => (this.finished = resolve));
        this.node?.port.postMessage('stop');
        await Promise.race([done, new Promise((r) => setTimeout(r, 1000))]);
        this.finished = null;

        const size = this.parts.reduce((sum, part) => sum + part.length, 0);
        const samples = new Float32Array(size);
        let at = 0;

        for (const part of this.parts) {
            samples.set(part, at);
            at += part.length;
        }

        this.parts = [];

        return {
            samples,
            start: this.start ?? this.asked,
            timed: this.start !== null,
            rate: Tone.getContext().sampleRate,
        };
    }

    close(): void {
        this.node?.port.postMessage('stop');
        this.source?.disconnect();
        this.node?.disconnect();
        this.silence?.disconnect();
        this.stream?.getTracks().forEach((track) => track.stop());
        this.stream = null;
        this.source = null;
        this.node = null;
        this.silence = null;
    }

    dispose(): void {
        this.close();
        this.monitor.dispose();
    }
}

/** Recorded samples as sound a file can be made of. */
export function bufferOf(recorded: Recorded, from = 0): AudioBuffer {
    const samples = recorded.samples.slice(from);
    const buffer = new AudioBuffer({
        length: Math.max(1, samples.length),
        numberOfChannels: 1,
        sampleRate: recorded.rate,
    });
    buffer.copyToChannel(samples, 0);

    return buffer;
}
