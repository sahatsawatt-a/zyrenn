import { describe, expect, it } from 'vitest';
import {
    MONITOR_CEILING,
    isBuiltInMic,
    runawayLevel,
    runawayWatch,
    underCeiling,
} from './micSafety';

describe('what a built-in microphone is called', () => {
    it.each([
        'Built-in Audio Analog Stereo',
        'Default - Built-in Audio Analog Stereo',
        'Internal Microphone',
        'MacBook Pro Microphone',
        'Microphone Array (Realtek Audio)',
        'Fake Default Audio Input',
    ])('%s is', (name) => expect(isBuiltInMic(name)).toBe(true));

    it.each(['iD4 Audio Interface', 'Scarlett 2i2 USB', 'Shure SM7B'])(
        '%s is not',
        (name) => expect(isBuiltInMic(name)).toBe(false),
    );
});

describe('the ceiling on what is heard', () => {
    it('leaves a quiet input nearly as it is', () => {
        expect(underCeiling(0.02)).toBeCloseTo(0.02, 3);
        expect(underCeiling(-0.02)).toBeCloseTo(-0.02, 3);
    });

    it('never goes past it, however loud the input', () => {
        for (const sample of [0.5, 1, 4, 100]) {
            expect(Math.abs(underCeiling(sample))).toBeLessThanOrEqual(
                MONITOR_CEILING,
            );
            expect(Math.abs(underCeiling(-sample))).toBeLessThanOrEqual(
                MONITOR_CEILING,
            );
        }
    });
});

describe('an input running away', () => {
    it('counts once it has stayed loud for a second', () => {
        const watch = runawayWatch(false, 0.1);
        const said = Array.from({ length: 10 }, () => watch(-3));

        expect(said.slice(0, 9)).not.toContain(true);
        expect(said[9]).toBe(true);
    });

    it('starts again when it drops, as a loud word does', () => {
        const watch = runawayWatch(false, 0.1);

        for (let at = 0; at < 30; at++) {
            expect(watch(at % 5 === 4 ? -30 : -3)).toBe(false);
        }
    });

    it('asks less of a built-in microphone, which is quieter', () => {
        expect(runawayLevel(true)).toBeLessThan(runawayLevel(false));
    });
});
