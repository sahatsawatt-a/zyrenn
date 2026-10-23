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

// An Arduino Uno's ATmega328P, emulated by avr8js: the CPU, its three ports,
// three timers, the serial port and the ADC. It runs only when asked to, so
// a test can run it as fast as it likes; runSketch (index.ts) paces it to
// the clock on the wall.

export const HZ = 16_000_000;
export const PINS = 20;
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
const PHASE_CORRECT = 1;
const PHASE_FREQUENCY_CORRECT = 4;

export type UnoInputs = {
    readDigital(pin: number): boolean;
    readAnalog(channel: number): number;
};

export type UnoPins = {
    level: boolean[];
    output: boolean[];
    pwm: (number | null)[];
};

export class Uno {
    readonly cpu: CPU;
    readonly ports: [AVRIOPort, AVRIOPort, AVRIOPort];
    readonly timers: [AVRTimer, AVRTimer, AVRTimer];
    readonly usart: AVRUSART;
    readonly adc: AVRADC;
    // Set by a write to a port, cleared by whoever looks
    written = true;

    private inputs: UnoInputs | null = null;
    // What each input pin was last given, so it is set only on a change
    private fed: (boolean | null)[] = Array(PINS).fill(null);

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

        for (const port of this.ports) {
            port.addListener(() => (this.written = true));
        }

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

        for (let pin = 0; pin < PINS; pin++) {
            const [port, bit] = this.at(pin);

            if (this.driven(port, bit)) {
                this.fed[pin] = null;
                continue;
            }

            const level = Boolean(inputs.readDigital(pin));

            if (this.fed[pin] !== level) {
                this.fed[pin] = level;
                port.setPin(bit, level);
            }
        }

        const { cpu } = this;
        const end = cpu.cycles + cycles;

        while (cpu.cycles < end) {
            avrInstruction(cpu);
            cpu.tick();
        }
    }

    /** Each pin as the chip drives it, which are outputs, and the duty of those analogWrite runs. */
    pins(): UnoPins {
        const level: boolean[] = [];
        const output: boolean[] = [];
        const pwm: (number | null)[] = [];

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
        }

        return { level, output, pwm };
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
