import * as Tone from 'tone';
import { noiseChannel, partsOf } from '../lib/noise';
import type { NoiseKind, NoisePart } from '../lib/noise';
import { now } from './voice';
import type { Voice } from './voice';

// Noise held as an instrument -- white, pink, brown, rain -- made once a
// kind and looped while its note is held.

export const NOISES = ['white', 'pink', 'brown', 'rain'];

/**
 * One channel of noise, made off the page's own thread: half a minute of it
 * takes long enough to be heard as a stumble in whatever else is playing. Made
 * here instead, stumble and all, where no worker can be started.
 */
function noiseMade(
    part: NoisePart,
    length: number,
    rate: number,
    seed: number,
    level: number,
): Promise<Float32Array> {
    return new Promise((resolve) => {
        const here = () =>
            resolve(noiseChannel(part, length, rate, seed, level));

        try {
            const worker = new Worker(
                new URL('./noise.worker.ts', import.meta.url),
                { type: 'module' },
            );
            worker.onmessage = ({ data }) => {
                worker.terminate();
                resolve(data);
            };
            worker.onerror = () => {
                worker.terminate();
                here();
            };
            worker.postMessage({ part, length, rate, seed, level });
        } catch {
            here();
        }
    });
}

/** Each noise's parts as sound, made once for the rate it is played at. */
const noises = new Map<string, Promise<AudioBuffer[]>>();
/** The same once they are made, for what can't wait. */
const noisesMade = new Map<string, AudioBuffer[]>();

/** A noise made, ready for a voice to play it from then on. */
export function noiseBuffers(
    kind: NoiseKind,
    rate: number,
): Promise<AudioBuffer[]> {
    const key = `${kind}@${rate}`;
    let making = noises.get(key);

    if (!making) {
        making = Promise.all(
            partsOf(kind).map(async ({ part, seconds, level }, at) => {
                const length = Math.round(seconds * rate);
                // Two unrelated channels: around the listener, not in one spot
                const [left, right] = await Promise.all([
                    noiseMade(part, length, rate, 2 * at + 1, level),
                    noiseMade(part, length, rate, 2 * at + 2, level),
                ]);
                const sound = new AudioBuffer({
                    numberOfChannels: 2,
                    length,
                    sampleRate: rate,
                });
                sound.copyToChannel(left as Float32Array<ArrayBuffer>, 0);
                sound.copyToChannel(right as Float32Array<ArrayBuffer>, 1);

                return sound;
            }),
        ).then((sounds) => {
            noisesMade.set(key, sounds);

            return sounds;
        });
        noises.set(key, making);
    }

    return making;
}

/** Noise held for as long as the song plays, going round; no notes. */
export function held(kind: NoiseKind): Voice {
    const output = new Tone.Gain(1);
    const rate = output.context.sampleRate;
    const players: Tone.Player[] = [];
    let sounding = false;
    let gone = false;

    const start = (sounds: AudioBuffer[]) => {
        if (gone) {
            return;
        }

        for (const url of sounds) {
            players.push(
                new Tone.Player({
                    context: output.context,
                    url,
                    loop: true,
                    fadeIn: 0.05,
                    fadeOut: 0.3,
                }).connect(output),
            );
        }
    };
    const made = noisesMade.get(`${kind}@${rate}`);

    if (made) {
        start(made);
    }

    const ready = made
        ? Promise.resolve()
        : noiseBuffers(kind, rate).then((sounds) => {
              start(sounds);

              // Asked for while it was being made: on as soon as it is
              if (sounding) {
                  players.forEach((player) =>
                      player.start(output.context.currentTime + 0.05),
                  );
              }
          });

    const letGo = (time: number) => {
        if (sounding) {
            sounding = false;
            players.forEach((player) => player.stop(time));
        }
    };

    return {
        output,
        ready,
        hit: () => {},
        down: () => {},
        up: () => {},
        allOff: () => letGo(now()),
        dispose: () => {
            gone = true;
            players.forEach((player) => player.dispose());
            output.dispose();
        },
        hold: (time) => {
            if (!sounding) {
                sounding = true;
                players.forEach((player) => player.start(time));
            }
        },
        letGo,
    };
}
