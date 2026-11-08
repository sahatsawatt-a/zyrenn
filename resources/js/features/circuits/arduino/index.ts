import { xsrfToken } from '@/lib/utils';
import * as arduino from '@/routes/arduino';
import type { Ranger } from './ranger';
import { HZ, Uno } from './uno';

// Arduino sketches on a board (#105): compiled on the server (docker/arduino,
// by ArduinoController), run here on an emulated Uno, near the speed of a
// real one. The breadboard's simulator gives it what its input pins see and
// draws what its output pins drive.

export type ArduinoIO = {
    // D0..D13 = 0..13, A0..A5 = 14..19 as digital; pulledUp while the chip's
    // own pull-up is on (INPUT_PULLUP)
    readDigital(pin: number, pulledUp: boolean): boolean;
    readAnalog(channel: number): number; // A0..A5, volts 0..5
    // HC-SR04s on its pins (ranger.ts), asked each 1 ms slice: keep the
    // same list while nothing changes
    rangers?: () => Ranger[];
};
export type ArduinoPins = {
    // 20 pins, as the chip drives them; on an input, whether its pull-up is on
    level: boolean[];
    output: boolean[]; // 20 pins, DDR set
    pwm: (number | null)[]; // duty 0..1 on 3,5,6,9,10,11 while analogWrite runs, else null
    // 20 pins, how much of the last 60 ms each was high (over whole periods
    // when it pulses), however the sketch made it: Servo, software PWM too
    duty: number[];
    // 20 pins, ms the last whole high pulse lasted, null when none ended in
    // those 60 ms (a servo reads it: 0.544 ms is 0°, 2.4 ms 180°)
    pulse: (number | null)[];
};
export type ArduinoRun = {
    stop(): void;
    pins(): ArduinoPins;
    onChange(cb: () => void): () => void; // fired (throttled to a frame) when pins change
    onSerial(cb: (text: string) => void): () => void;
};
export type { Ranger };
export type SketchErrors = { errors: { line: number; message: string }[] };

/**
 * The sketch made into its program, or what is wrong with it by line (0 when
 * of no line of it). Throws when the compiler can't be asked: not set up on
 * this machine, not running, busy, or the sketch too big.
 */
export async function compileSketch(
    source: string,
): Promise<{ hex: string } | SketchErrors> {
    const response = await fetch(arduino.compile.url(), {
        method: 'POST',
        headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            'X-XSRF-TOKEN': xsrfToken(),
        },
        body: JSON.stringify({ sketch: source }),
    });
    const said = await response.json().catch(() => null);

    if (!response.ok) {
        const invalid = said?.errors
            ? (Object.values(said.errors)[0] as string[])[0]
            : null;

        throw new Error(
            invalid ?? said?.message ?? 'The sketch couldn’t be compiled.',
        );
    }

    return said;
}

// The chip's time between looks at its inputs: 1 ms
const SLICE = HZ / 1000;
// The most it catches up after the page was busy, so it never races to
const MOST_BEHIND_MS = 50;
// The most of each turn it takes, so the page stays quick to answer
const MOST_MS_A_TURN = 12;

const now = () => performance.now();
const nextFrame = (fire: () => void) =>
    typeof requestAnimationFrame === 'function'
        ? requestAnimationFrame(fire)
        : setTimeout(fire, 16);

/**
 * The program run on an Uno at 16 MHz, in 1 ms slices paced to the clock on
 * the wall. It rests while the tab is hidden, and goes on from where it was
 * when the tab is back -- the time between never passed for it.
 */
export function runSketch(hex: string, io: ArduinoIO): ArduinoRun {
    const uno = new Uno(hex);
    const changed = new Set<() => void>();
    const heard = new Set<(text: string) => void>();
    const decoder = new TextDecoder();
    let said: number[] = [];

    uno.usart.onByteTransmit = (byte) => said.push(byte);

    let stopped = false;
    let turn: ReturnType<typeof setTimeout> | null = null;
    let last = now();
    let owed = 0;
    let shown = '';
    let framed = false;

    const look = () => {
        const pins = uno.pins();
        // A pin analogWrite runs flips all the time: its duty is what changes
        const seen = pins.output
            .map((out, pin) =>
                pins.pwm[pin] !== null
                    ? `p${pins.pwm[pin]!.toFixed(3)}`
                    : `${+out}${+pins.level[pin]}`,
            )
            .join();

        if (seen !== shown || uno.written) {
            shown = seen;
            uno.written = false;

            if (!framed && changed.size) {
                framed = true;
                nextFrame(() => {
                    framed = false;

                    if (!stopped) {
                        changed.forEach((cb) => cb());
                    }
                });
            }
        }

        if (said.length) {
            const text = decoder.decode(Uint8Array.from(said), {
                stream: true,
            });
            said = [];

            if (text) {
                heard.forEach((cb) => cb(text));
            }
        }
    };

    const step = () => {
        turn = null;

        if (stopped || hidden()) {
            return;
        }

        const started = now();
        owed += Math.min(started - last, MOST_BEHIND_MS) * (HZ / 1000);
        last = started;

        while (owed >= SLICE && now() - started < MOST_MS_A_TURN) {
            uno.run(SLICE, io);
            owed -= SLICE;
        }

        // Behind and not catching up (a slow machine): it runs slower, not later
        owed = Math.min(owed, SLICE);

        look();
        turn = setTimeout(step, 4);
    };

    const hidden = () =>
        typeof document !== 'undefined' &&
        document.visibilityState === 'hidden';
    const shownAgain = () => {
        if (!hidden() && !stopped && turn === null) {
            last = now();
            step();
        }
    };

    if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', shownAgain);
    }

    step();

    return {
        stop() {
            stopped = true;

            if (turn !== null) {
                clearTimeout(turn);
                turn = null;
            }

            if (typeof document !== 'undefined') {
                document.removeEventListener('visibilitychange', shownAgain);
            }

            changed.clear();
            heard.clear();
        },
        pins: () => uno.pins(),
        onChange(cb) {
            changed.add(cb);

            return () => changed.delete(cb);
        },
        onSerial(cb) {
            heard.add(cb);

            return () => heard.delete(cb);
        },
    };
}
