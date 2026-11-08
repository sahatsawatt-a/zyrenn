import {
    ADCMuxInputType,
    AVRADC,
    AVRIOPort,
    AVRTimer,
    AVRUSART,
    CPU,
    PinState,
    adcConfig,
    avrInstruction,
    portBConfig,
    portCConfig,
    portDConfig,
    timer0Config,
    timer1Config,
    timer2Config,
    usart0Config,
} from 'avr8js';
import { loadHex } from './hex';
import { Rangers } from './ranger';
import type { Ranger } from './ranger';

// An Arduino Uno's ATmega328P, emulated by avr8js: the CPU, its three ports,
// three timers, the serial port and the ADC. It runs only when asked to, so
// a test can run it as fast as it likes; runSketch (index.ts) paces it to
// the clock on the wall.

export const HZ = 16_000_000;
export const PINS = 20;
// How far back a pin's duty and its last pulse are told from: three of a
// servo's 20 ms frames
export const WINDOW_MS = 60;
const WINDOW = (HZ / 1000) * WINDOW_MS;
// The pins analogWrite drives, and which timer's which output does it
const PWM: Record<number, [timer: 0 | 1 | 2, output: 'A' | 'B']> = {
    3: [2, 'B'],
    5: [0, 'B'],
    6: [0, 'A'],
    9: [1, 'A'],
    10: [1, 'B'],
    11: [2, 'A'],
};

// What avr8js keeps of a timer but marks private: read to tell a pin's duty
type TimerInside = {
    divider: number;
    timerMode: number;
    TOP: number;
    ocrA: number;
    ocrB: number;
    compA: number;
    compB: number;
};
// avr8js's TimerMode
const FAST_PWM = 3;
const NONE: Ranger[] = [];
const PHASE_CORRECT = 1;
const PHASE_FREQUENCY_CORRECT = 4;

export type UnoInputs = {
    readDigital(pin: number, pulledUp: boolean): boolean;
    readAnalog(channel: number): number;
    // HC-SR04s on its pins, answering a trigger in its own cycles
    // (ranger.ts): asked each slice, so the same list each time is cheapest
    rangers?: () => Ranger[];
};

export type UnoPins = {
    level: boolean[];
    output: boolean[];
    pwm: (number | null)[];
    duty: number[];
    pulse: (number | null)[];
};

// When a pin went high and low again, oldest first; those over before the
// window are dropped from the front, a few at a time
class Highs {
    rises: number[] = [];
    falls: number[] = [];
    head = 0;
    // When it went high and is still, or null when it is low
    rose: number | null = null;

    edge(high: boolean, at: number): void {
        if (high) {
            this.rose ??= at;

            return;
        }

        if (this.rose === null) {
            return;
        }

        this.rises.push(this.rose);
        this.falls.push(at);
        this.rose = null;
        this.drop(at);
    }

    drop(now: number): void {
        const { falls } = this;

        while (this.head < falls.length && falls[this.head] < now - WINDOW) {
            this.head++;
        }

        if (this.head > 512 && this.head * 2 > falls.length) {
            this.rises.splice(0, this.head);
            this.falls.splice(0, this.head);
            this.head = 0;
        }
    }

    /**
     * How much of the time it is high. Over whole periods when it went high
     * twice or more in the window, so a steady signal reads steady; else over
     * the window, or over the time since the start when that is shorter.
     */
    duty(now: number): number {
        this.drop(now);
        const { rises, falls, head } = this;
        const from = Math.max(0, now - WINDOW);
        const last = this.rose ?? rises.at(-1);
        let first = null;

        for (let n = head; n < rises.length; n++) {
            if (rises[n] >= from) {
                first = n;
                break;
            }
        }

        if (first !== null && last !== undefined && last > rises[first]) {
            let high = 0;
            let periods = 0;

            for (let n = first; n < rises.length && rises[n] < last; n++) {
                high += falls[n] - rises[n];
                periods++;
            }

            const span = last - rises[first];

            // Unless it stopped: then it is the window that tells
            if (now - last <= (2 * span) / periods) {
                return high / span;
            }
        }

        if (now <= from) {
            return this.rose !== null ? 1 : 0;
        }

        let high = this.rose !== null ? now - Math.max(this.rose, from) : 0;

        for (let n = head; n < rises.length; n++) {
            high += falls[n] - Math.max(rises[n], from);
        }

        return high / (now - from);
    }

    /** The last whole time it was high, in its clock's cycles, when that ended in the window. */
    pulse(now: number): number | null {
        this.drop(now);

        return this.head < this.falls.length
            ? this.falls.at(-1)! - this.rises.at(-1)!
            : null;
    }
}

export class Uno {
    readonly cpu: CPU;
    readonly ports: [AVRIOPort, AVRIOPort, AVRIOPort];
    readonly timers: [AVRTimer, AVRTimer, AVRTimer];
    readonly usart: AVRUSART;
    readonly adc: AVRADC;
    // Set by a write to a port, cleared by whoever looks
    written = true;

    private inputs: UnoInputs | null = null;
    private highs = Array.from({ length: PINS }, () => new Highs());
    // What each input pin was last given, so it is set only on a change
    private fed: (boolean | null)[] = Array(PINS).fill(null);
    // An input held by a part that times it in cycles (an HC-SR04's ECHO),
    // over what the breadboard gives it
    private held: (boolean | null)[] = Array(PINS).fill(null);
    private rangers: Rangers;

    constructor(hex: string) {
        this.cpu = new CPU(loadHex(hex));
        this.timers = [
            new AVRTimer(this.cpu, timer0Config),
            new AVRTimer(this.cpu, timer1Config),
            new AVRTimer(this.cpu, timer2Config),
        ];
        // D0-D7, D8-D13, A0-A5
        this.ports = [
            new AVRIOPort(this.cpu, portDConfig),
            new AVRIOPort(this.cpu, portBConfig),
            new AVRIOPort(this.cpu, portCConfig),
        ];
        this.usart = new AVRUSART(this.cpu, usart0Config, HZ);
        this.adc = new AVRADC(this.cpu, adcConfig);
        this.rangers = new Rangers(this.cpu, HZ / 1_000_000, (pin, high) => {
            this.held[pin] = high;
            this.feed(pin);
        });

        // Each pin's edges by the cycle they came on, timers' outputs and
        // pull-ups among them, so pulses made in software are measured too
        this.ports.forEach((port, p) => {
            const first = [0, 8, 14][p];

            port.addListener((value, was) => {
                this.written = true;
                const flipped = value ^ was;

                for (let bit = 0; flipped >> bit && first + bit < PINS; bit++) {
                    if (flipped & (1 << bit)) {
                        const high = Boolean(value & (1 << bit));

                        this.highs[first + bit].edge(high, this.cpu.cycles);
                        this.rangers.edge(first + bit, high);
                        // A pull-up turned on or off is read at once, as on
                        // the chip: not at the next slice, after a loop()
                        // has already read the pin it was set on
                        this.feed(first + bit);
                    }
                }
            });
        });

        // A conversion asks for its channel's volts when it starts, not before
        const convert = this.adc.onADCRead;
        this.adc.onADCRead = (input) => {
            if (
                input.type === ADCMuxInputType.SingleEnded &&
                input.channel < 6 &&
                this.inputs
            ) {
                const volts = this.inputs.readAnalog(input.channel);
                this.adc.channelValues[input.channel] = Number.isFinite(volts)
                    ? Math.min(5, Math.max(0, volts))
                    : 0;
            }

            convert(input);
        };
    }

    /** Runs the chip for `cycles` of its clock, first giving each input pin its level. */
    run(cycles: number, inputs: UnoInputs): void {
        this.inputs = inputs;
        this.rangers.set(inputs.rangers?.() ?? NONE);

        for (let pin = 0; pin < PINS; pin++) {
            this.feed(pin);
        }

        const { cpu } = this;
        const end = cpu.cycles + cycles;

        while (cpu.cycles < end) {
            avrInstruction(cpu);
            cpu.tick();
        }
    }

    /**
     * Each pin as the chip drives it, which are outputs, the duty of those
     * analogWrite runs, and how much of the last 60 ms each was high and for
     * how long (ms) it last was -- however the sketch made it, a Servo's
     * pulses among them.
     */
    pins(): UnoPins {
        const level: boolean[] = [];
        const output: boolean[] = [];
        const pwm: (number | null)[] = [];
        const duty: number[] = [];
        const pulse: (number | null)[] = [];
        const now = this.cpu.cycles;

        for (let pin = 0; pin < PINS; pin++) {
            const [port, bit] = this.at(pin);
            const state = port.pinState(bit);
            const out = this.driven(port, bit);

            // An input's level is its pull-up: high when it is on
            level.push(
                state === PinState.High || state === PinState.InputPullUp,
            );
            output.push(out);
            pwm.push(out && pin in PWM ? this.duty(...PWM[pin]) : null);

            const highs = this.highs[pin];
            const cycles = highs.pulse(now);
            duty.push(highs.duty(now));
            pulse.push(cycles === null ? null : cycles / (HZ / 1000));
        }

        return { level, output, pwm, duty, pulse };
    }

    /** An input pin given the level it reads, if it has changed. */
    private feed(pin: number): void {
        const [port, bit] = this.at(pin);

        if (!this.inputs || this.driven(port, bit)) {
            this.fed[pin] = null;

            return;
        }

        const level =
            this.held[pin] ??
            Boolean(
                this.inputs.readDigital(
                    pin,
                    port.pinState(bit) === PinState.InputPullUp,
                ),
            );

        if (this.fed[pin] !== level) {
            this.fed[pin] = level;
            port.setPin(bit, level);
        }
    }

    private at(pin: number): [AVRIOPort, number] {
        return pin < 8
            ? [this.ports[0], pin]
            : pin < 14
              ? [this.ports[1], pin - 8]
              : [this.ports[2], pin - 14];
    }

    private driven(port: AVRIOPort, bit: number): boolean {
        return Boolean(this.cpu.data[port.portConfig.DDR] & (1 << bit));
    }

    private duty(timer: 0 | 1 | 2, output: 'A' | 'B'): number | null {
        const t = this.timers[timer] as unknown as TimerInside;
        const com = output === 'A' ? t.compA : t.compB;
        const ocr = output === 'A' ? t.ocrA : t.ocrB;
        const top = t.TOP;

        // Stopped, or the pin not given to the timer (2 is the usual, 3 inverted)
        if (!t.divider || (com !== 2 && com !== 3) || top <= 0) {
            return null;
        }

        let duty: number;

        if (t.timerMode === FAST_PWM) {
            duty = Math.min(ocr + 1, top + 1) / (top + 1);
        } else if (
            t.timerMode === PHASE_CORRECT ||
            t.timerMode === PHASE_FREQUENCY_CORRECT
        ) {
            duty = Math.min(ocr, top) / top;
        } else {
            return null;
        }

        return com === 3 ? 1 - duty : duty;
    }
}
