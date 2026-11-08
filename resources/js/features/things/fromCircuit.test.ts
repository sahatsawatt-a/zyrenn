import { describe, expect, it } from 'vitest';
import { textOnBreadboard } from '@/features/circuits/fromDiagram';
import { thingPartsOf } from './fromCircuit';

const built = (source: string) => {
    const answer = textOnBreadboard(source);

    if (answer.error !== undefined) throw new Error(answer.error);

    return answer.items;
};

describe('a thing’s parts read off a circuit', () => {
    it('reads the owner’s ESP32 bench: each part on its pins, by its kind', () => {
        const guess = thingPartsOf(
            built(`U1: esp32
RV1: pot 10k
S1: dht22 module
S2: soil
K1: relay_module
M1: servo
U1.3V3 -- RV1.1
RV1.2 -- U1.GND
RV1.w -- U1.GPIO35
U1.3V3 -- S1.VCC
S1.DATA -- U1.GPIO4
S1.GND -- U1.GND
U1.3V3 -- S2.VCC
S2.GND -- U1.GND
S2.AOUT -- U1.GPIO34
U1.VIN -- K1.VCC
K1.GND -- U1.GND
U1.GPIO26 -- K1.IN
U1.VIN -- M1.VCC
M1.GND -- U1.GND
M1.SIG -- U1.GPIO13`),
        );

        expect(guess.board).toBe('esp32');
        expect(guess.left).toEqual([]);
        expect(
            Object.fromEntries(
                guess.parts.map((part) => [
                    part.name,
                    [part.kind, part.pins, part.settings],
                ]),
            ),
        ).toEqual({
            knob: ['analog', { signal: 'GPIO35' }, {}],
            dht: ['dht22', { data: 'GPIO4' }, { module: true }],
            soil: ['soil', { signal: 'GPIO34' }, {}],
            relay: ['relay', { signal: 'GPIO26' }, { active: 'low' }],
            servo: ['servo', { signal: 'GPIO13' }, {}],
        });
    });

    it('follows one resistor: an LED’s, and an echo’s divider, which it says is divided', () => {
        const guess = thingPartsOf(
            built(`U1: esp32
S1: hcsr04
R1: 1k
R2: 2k
R3: 220
D1: led red
U1.VIN -- S1.VCC
S1.GND -- U1.GND
U1.GPIO5 -- S1.TRIG
S1.ECHO -- R1 -- U1.GPIO18 -- R2 -- U1.GND
U1.GPIO2 -- R3 -- D1.a
D1.k -- U1.GND`),
        );

        expect(guess.parts).toHaveLength(2);
        expect(guess.parts).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    name: 'distance',
                    pins: { trig: 'GPIO5', echo: 'GPIO18' },
                    settings: { echo_divided: true },
                }),
                expect.objectContaining({
                    name: 'led',
                    pins: { signal: 'GPIO2' },
                }),
            ]),
        );
    });

    it('names a second of a kind apart, and says what it can’t place', () => {
        const guess = thingPartsOf(
            built(`U1: arduino uno
M1: servo
M2: servo
R1: 220
U1.D9 -- M1.SIG
U1.D10 -- M2.SIG
U1.5V -- M1.VCC -- M2.VCC
M1.GND -- U1.GND -- M2.GND
R1.1 -- R1.2`),
        );

        expect(guess.board).toBe('uno');
        expect(
            guess.parts.map((part) => [part.name, part.pins.signal]),
        ).toEqual([
            ['servo', 'D9'],
            ['servo_2', 'D10'],
        ]);
        expect(
            thingPartsOf(built('R1: 220\nD1: led red\nR1 -- D1')).board,
        ).toBeNull();
    });
});
