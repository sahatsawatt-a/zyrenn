import { describe, expect, it } from 'vitest';
import { notesIn } from './pitch';

/** Tones one after another, as an AudioBuffer would hold them. */
function tones(parts: { hz: number; seconds: number }[], rate = 48000) {
    const total = parts.reduce((sum, part) => sum + part.seconds, 0);
    const samples = new Float32Array(Math.round(total * rate));
    let at = 0;

    for (const { hz, seconds } of parts) {
        for (let i = 0; i < seconds * rate; i++, at++) {
            samples[at] = hz
                ? 0.3 * Math.sin((2 * Math.PI * hz * i) / rate)
                : 0;
        }
    }

    return {
        sampleRate: rate,
        duration: total,
        getChannelData: () => samples,
    } as unknown as AudioBuffer;
}

describe('a tune heard as notes', () => {
    it('hears A4, a rest, then C5 and E4, each where it was', () => {
        const notes = notesIn(
            tones([
                { hz: 440, seconds: 0.5 },
                { hz: 0, seconds: 0.25 },
                { hz: 523.25, seconds: 0.5 },
                { hz: 329.63, seconds: 0.4 },
            ]),
        );

        expect(notes.map((n) => n.p)).toEqual([69, 72, 64]);
        expect(notes[0].start).toBeLessThan(0.1);
        expect(notes[1].start).toBeGreaterThan(0.7);
        expect(notes[1].start).toBeLessThan(0.85);
        expect(notes[2].end).toBeGreaterThan(1.5);
    });

    it('hears nothing in silence', () => {
        expect(notesIn(tones([{ hz: 0, seconds: 1 }]))).toEqual([]);
    });
});
