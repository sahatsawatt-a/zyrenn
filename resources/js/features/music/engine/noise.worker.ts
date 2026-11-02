import { noiseChannel } from '../lib/noise';

// A channel of noise, made away from the page's own thread (instruments.ts).
self.onmessage = ({ data: { part, length, rate, seed, level } }) => {
    const sound = noiseChannel(part, length, rate, seed, level);

    self.postMessage(sound, { transfer: [sound.buffer] });
};
