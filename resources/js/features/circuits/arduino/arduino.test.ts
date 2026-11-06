import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadHex } from './hex';
import { runSketch } from './index';
import type { ArduinoIO } from './index';
import blink from './fixtures/blink.hex?raw';
import inputs from './fixtures/inputs.hex?raw';
import pullup from './fixtures/pullup.hex?raw';
import pwm from './fixtures/pwm.hex?raw';
import servo from './fixtures/servo.hex?raw';
import { HZ, Uno } from './uno';

// The fixtures are compiled from the .ino beside each by docker/arduino;
// compile one again after changing its sketch.
const PROGRAMS = { blink, inputs, pullup, pwm, servo };
const program = (name: keyof typeof PROGRAMS) => PROGRAMS[name];

const MS = HZ / 1000;
const nothing: ArduinoIO = { readDigital: () => false, readAnalog: () => 0 };

/** Runs the Uno to `ms` of its time, a millisecond at a time. */
const runTo = (uno: Uno, ms: number, io: ArduinoIO = nothing) => {
    while (uno.cpu.cycles < ms * MS) {
        uno.run(MS, io);
    }
};

describe('an Arduino sketch on an emulated Uno', () => {
    it('blinks pin 13 a second on and a second off', () => {
        const uno = new Uno(program('blink'));
        const seen: [ms: number, on: boolean][] = [];

        // Looked at every 10 ms of its time, to two changes
        for (let ms = 10; ms <= 2100; ms += 10) {
            runTo(uno, ms);
            const on = uno.pins().level[13];

            if (seen.at(-1)?.[1] !== on) {
                seen.push([ms, on]);
            }
        }

        expect(uno.pins().output[13]).toBe(true);
        expect(seen.map(([, on]) => on)).toEqual([true, false, true]);
        seen.slice(1).forEach(([ms], n) =>
            expect(Math.abs(ms - (n + 1) * 1000)).toBeLessThanOrEqual(10),
        );
        // Two seconds of a 16 MHz chip, emulated: a busy machine needs longer
        // than the default five
    }, 30_000);

    it('reads a pin and an analog input through what it is given', () => {
        const uno = new Uno(program('inputs'));
        const given = { button: false, volts: 1 };
        const io: ArduinoIO = {
            readDigital: (pin) => (pin === 2 ? given.button : false),
            readAnalog: (channel) => (channel === 0 ? given.volts : 0),
        };
        let said = '';
        uno.usart.onByteTransmit = (byte) =>
            (said += String.fromCharCode(byte));

        runTo(uno, 20, io);
        expect(said).toBe('ready\r\n');
        // Pin 2 is an input with its pull-up on
        expect(uno.pins().output[2]).toBe(false);
        expect(uno.pins().level[2]).toBe(true);
        expect(uno.pins().level[13]).toBe(false);
        expect(uno.pins().level[12]).toBe(false);

        given.button = true;
        given.volts = 3.5;
        runTo(uno, 25, io);
        expect(uno.pins().level[13]).toBe(true);
        expect(uno.pins().level[12]).toBe(true);

        given.button = false;
        runTo(uno, 30, io);
        expect(uno.pins().level[13]).toBe(false);
        expect(uno.pins().level[12]).toBe(true);
    });

    it('reads a pull-up the moment it is turned on, not a slice later', () => {
        const uno = new Uno(program('pullup'));
        // An open button: the pin reads whatever its pull-up gives it
        const io: ArduinoIO = {
            readDigital: (_pin, pulledUp) => pulledUp,
            readAnalog: () => 0,
        };
        let said = '';
        uno.usart.onByteTransmit = (byte) =>
            (said += String.fromCharCode(byte));

        runTo(uno, 20, io);
        expect(said).toBe('high\r\n');
    });

    it('tells the duty analogWrite gives a pin on each timer', () => {
        const uno = new Uno(program('pwm'));
        runTo(uno, 10);
        const { pwm, output } = uno.pins();

        // analogWrite(9, 128): timer 1, phase correct
        expect(output[9]).toBe(true);
        expect(pwm[9]).toBeCloseTo(128 / 255, 3);
        // analogWrite(6, 200): timer 0, fast PWM; analogWrite(3, 64): timer 2
        expect(pwm[6]).toBeCloseTo(201 / 256, 3);
        expect(pwm[3]).toBeCloseTo(64 / 255, 3);
        // Pins analogWrite doesn't run, and those it can't
        expect(pwm[10]).toBeNull();
        expect(pwm[13]).toBeNull();
    });

    it('measures how much a pin is high the way a timer drives it', () => {
        const uno = new Uno(program('pwm'));
        runTo(uno, 100);
        const { pwm, duty, pulse } = uno.pins();

        // avr8js ends a fast PWM pulse a timer tick before the chip does (200
        // of 256 for 201), so pin 6 agrees to within that
        for (const pin of [9, 6, 3]) {
            expect(Math.abs(duty[pin] - pwm[pin]!)).toBeLessThanOrEqual(
                1 / 256,
            );
        }

        // Timer 0 at 16 MHz / 64 / 256: a period of 1.024 ms
        expect(pulse[6]).toBeCloseTo((200 / 256) * 1.024, 3);
        expect(duty[10]).toBe(0);
        expect(pulse[10]).toBeNull();
    });

    it('measures the pulses a Servo makes in software', () => {
        const uno = new Uno(program('servo'));
        runTo(uno, 300);
        let pins = uno.pins();

        // write(90): 544 + 90/180 of (2400 - 544) µs, every 20 ms
        expect(pins.pwm[9]).toBeNull();
        expect(pins.pulse[9]).toBeCloseTo(1.472, 2);
        expect(pins.duty[9]).toBeCloseTo(1.472 / 20, 2);
        // A pin left low and one left high
        expect([pins.duty[5], pins.pulse[5]]).toEqual([0, null]);
        expect([pins.duty[13], pins.pulse[13]]).toEqual([1, null]);

        runTo(uno, 700);
        pins = uno.pins();
        // write(0)
        expect(pins.pulse[9]).toBeCloseTo(0.544, 2);
        expect(pins.duty[9]).toBeCloseTo(0.544 / 20, 2);
    });

    it('refuses a program that is not one', () => {
        expect(() => loadHex('void setup() {}')).toThrow(/not Intel HEX/);
        expect(() => loadHex(':0400000001020304F0')).toThrow(/damaged/);
        expect(() => loadHex(program('blink').split('\n')[0])).toThrow(
            /ends too soon/,
        );
    });
});

describe('runSketch', () => {
    afterEach(() => vi.useRealTimers());

    it('runs by the clock on the wall, says when pins change, and stops', () => {
        vi.useFakeTimers({
            toFake: ['setTimeout', 'clearTimeout', 'performance'],
        });
        let button = false;
        const run = runSketch(program('inputs'), {
            readDigital: (pin) => pin === 2 && button,
            readAnalog: () => 0,
        });
        const changes = vi.fn();
        run.onChange(changes);

        vi.advanceTimersByTime(30);
        expect(run.pins().level[13]).toBe(false);
        expect(changes).toHaveBeenCalled();

        changes.mockClear();
        button = true;
        vi.advanceTimersByTime(30);
        expect(run.pins().level[13]).toBe(true);
        expect(changes).toHaveBeenCalled();

        run.stop();
        changes.mockClear();
        button = false;
        vi.advanceTimersByTime(30);
        expect(run.pins().level[13]).toBe(true);
        expect(changes).not.toHaveBeenCalled();
    });

    it('hands on what the sketch prints', () => {
        vi.useFakeTimers({
            toFake: ['setTimeout', 'clearTimeout', 'performance'],
        });
        const run = runSketch(program('inputs'), nothing);
        let said = '';
        run.onSerial((text) => (said += text));

        vi.advanceTimersByTime(50);
        expect(said).toBe('ready\r\n');
        run.stop();
    });
});
