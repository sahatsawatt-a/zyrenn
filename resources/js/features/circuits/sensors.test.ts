import { afterEach, describe, expect, it } from 'vitest';
import type { Item } from '@/features/boards/model/items';
import type { ArduinoIO } from './arduino';
import line from './arduino/fixtures/line.hex?raw';
import ranger from './arduino/fixtures/ranger.hex?raw';
import { HZ, Uno } from './arduino/uno';
import { runBench } from './simulate';
import type { Bench, BenchState } from './simulate';
import { part, still, wire } from './testBench';
import { actuatorsOf } from './twin';
import {
    clearWorld,
    irLine,
    ldrOhms,
    lightOfLux,
    rangersFor,
    rangersOn,
    setWorld,
    world,
    worldOf,
} from './world';

// Sensors fed from the world outside the circuit (#148): a twin's physics,
// here a test. The sketches are compiled from the .ino beside each in
// arduino/fixtures by docker/arduino.

const MS = HZ / 1000;
const PIN_NAMES = Array.from({ length: 20 }, (_, at) =>
    at < 14 ? `D${at}` : `A${at - 14}`,
);

/** Runs the Uno on to `ms` of its time, a millisecond at a time. */
const runTo = (uno: Uno, ms: number, io: ArduinoIO) => {
    while (uno.cpu.cycles < ms * MS) {
        uno.run(MS, io);
    }
};

/** What the sketch printed, a line at a time, as it prints. */
const heard = (uno: Uno) => {
    let said = '';
    uno.usart.onByteTransmit = (byte) => (said += String.fromCharCode(byte));

    return () => said.split('\r\n').slice(0, -1);
};

/** An input pin as the breadboard has it: HIGH past 2.5 V. */
const readFrom = (bench: () => Bench, board = 'U1'): ArduinoIO => ({
    readDigital: (pin) =>
        (bench().volts.get(`${board}.${PIN_NAMES[pin]}`) ?? 0) > 2.5,
    readAnalog: (channel) => bench().volts.get(`${board}.A${channel}`) ?? 0,
});

afterEach(() => clearWorld());

describe('an HC-SR04 on an emulated Uno', () => {
    const wired = (powered = true) => {
        const uno = part('bb_uno', 0, 0, 'U1\nArduino Uno');
        const sonar = part('bb_hcsr04', 800, 0, 'U2\nHC-SR04');

        return {
            sonar,
            items: [
                uno,
                sonar,
                ...(powered ? [wire(uno, '5V', sonar, 'VCC')] : []),
                wire(uno, 'GND1', sonar, 'GND'),
                wire(uno, 'D9', sonar, 'TRIG'),
                wire(uno, 'D10', sonar, 'ECHO'),
            ],
        };
    };

    it('answers pulseIn() with the distance set from outside, 58 µs a cm', () => {
        const { items, sonar } = wired();
        const bench = runBench(items, still([['U1.D9', 0]]));
        const rangers = rangersFor(
            rangersOn(items),
            'U1',
            () => bench,
            () => new Map(),
        );

        expect(rangers).toEqual([
            expect.objectContaining({ trig: 9, echo: 10 }),
        ]);

        const uno = new Uno(ranger);
        const lines = heard(uno);
        const io = { ...readFrom(() => bench), rangers: () => rangers };
        const last = () => Number(lines().at(-1));

        setWorld(sonar.id, { distance: 100 });
        runTo(uno, 40, io);
        expect(Math.abs(last() / 58 - 100)).toBeLessThan(1);

        setWorld(sonar.id, { distance: 25 });
        runTo(uno, 60, io);
        expect(Math.abs(last() / 58 - 25)).toBeLessThan(0.5);

        // Nothing within 4 m: ECHO falls after 38 ms, past the sketch's
        // 30 ms -- pulseIn() gives up, 0
        setWorld(sonar.id, { distance: 450 });
        runTo(uno, 160, io);
        expect(last()).toBe(0);

        // Let go: its slider's, in the middle -- 201 cm
        setWorld(sonar.id, { distance: undefined });
        runTo(uno, 220, io);
        expect(Math.abs(last() / 58 - 201)).toBeLessThan(2);
    }, 30_000);

    it('answers nothing without power', () => {
        const { items, sonar } = wired(false);
        const bench = runBench(items, still([['U1.D9', 0]]));
        const rangers = rangersFor(
            rangersOn(items),
            'U1',
            () => bench,
            () => new Map(),
        );
        const uno = new Uno(ranger);
        const lines = heard(uno);

        setWorld(sonar.id, { distance: 100 });
        runTo(uno, 120, { ...readFrom(() => bench), rangers: () => rangers });
        expect(lines().length).toBeGreaterThan(1);
        expect(lines().every((said) => said === '0')).toBe(true);
    }, 30_000);
});

describe('an IR line sensor module (TCRT5000)', () => {
    const uno = part('bb_uno', 0, 0, 'U1\nArduino Uno');
    const sensor = part('bb_ir_line', 800, 0, 'U2\nLine');
    const items: Item[] = [
        uno,
        sensor,
        wire(uno, '5V', sensor, 'VCC'),
        wire(uno, 'GND1', sensor, 'GND'),
        wire(sensor, 'DO', uno, 'D4'),
        wire(sensor, 'AO', uno, 'A1'),
    ];
    const state = (): BenchState => ({
        ...still([
            ['U1.D4', null],
            ['U1.A1', null],
        ]),
        world: world.value,
    });

    it('reads HIGH on DO over a dark line, LOW over a light floor; AO high and low', () => {
        const light = runBench(items, state());
        expect(light.ok).toBe(true);
        expect(light.volts.get('U1.D4')).toBeLessThan(0.5);
        expect(light.volts.get('U1.A1')).toBeLessThan(1);
        expect(light.warnings).toEqual([]);

        setWorld(sensor.id, { line: 1 });
        const dark = runBench(items, state());
        expect(dark.volts.get('U1.D4')).toBeGreaterThan(4.5);
        expect(dark.volts.get('U1.A1')).toBeGreaterThan(4);

        // Clicked on the board, nothing set from outside: over a line too
        clearWorld();
        const clicked = runBench(
            items.map((item) =>
                item.id === sensor.id ? { ...item, on: true } : item,
            ),
            state(),
        );
        expect(clicked.volts.get('U1.D4')).toBeGreaterThan(4.5);

        expect(irLine(0).high).toBe(false);
        expect(irLine(1).high).toBe(true);
    });

    it("is followed by a sketch's digitalRead() and analogRead()", () => {
        let bench = runBench(items, state());
        const io = readFrom(() => bench);
        const chip = new Uno(line);

        runTo(chip, 5, io);
        expect(chip.pins().level[13]).toBe(false);
        expect(chip.pins().level[12]).toBe(false);

        setWorld(sensor.id, { line: 1 });
        bench = runBench(items, state());
        runTo(chip, 10, io);
        expect(chip.pins().level[13]).toBe(true);
        expect(chip.pins().level[12]).toBe(true);

        setWorld(sensor.id, { line: 0 });
        bench = runBench(items, state());
        runTo(chip, 15, io);
        expect(chip.pins().level[13]).toBe(false);
    }, 30_000);
});

describe('the world set from outside', () => {
    it('works the breadboard out again only for what changes it', () => {
        const before = world.value;

        setWorld('a', { distance: 50 });
        setWorld('a', { distance: 60 });
        expect(world.value).toBe(before);
        expect(worldOf('a')).toEqual({ distance: 60 });

        setWorld('a', { light: 0.501 });
        const lit = world.value;
        expect(lit).not.toBe(before);
        setWorld('a', { light: 0.502 });
        expect(world.value).toBe(lit);

        setWorld('a', { light: undefined, distance: undefined });
        expect(worldOf('a')).toBeUndefined();
        expect(world.value.size).toBe(0);
    });

    it("drives a PIR's OUT and an LDR's light", () => {
        const uno = part('bb_uno', 0, 0, 'U1\nArduino Uno');
        const pir = part('bb_pir', 800, 0, 'U2\nPIR');
        const ldr = part('bb_ldr', 1000, 0, 'R1\nLDR');
        const fixed = part('bb_resistor', 1200, 0, 'R2\n10k');
        const items = [
            uno,
            pir,
            ldr,
            fixed,
            wire(uno, '5V', pir, 'VCC'),
            wire(uno, 'GND1', pir, 'GND'),
            wire(pir, 'OUT', uno, 'D2'),
            // The LDR above 10 kΩ to ground: more light, more volts on A0
            wire(uno, '5V', ldr, '1'),
            wire(ldr, '2', uno, 'A0'),
            wire(uno, 'A0', fixed, '1'),
            wire(fixed, '2', uno, 'GND2'),
        ];
        const at = (pin: string) =>
            runBench(items, {
                ...still([
                    ['U1.D2', null],
                    ['U1.A0', null],
                ]),
                world: world.value,
            }).volts.get(`U1.${pin}`) ?? 0;

        const as = { still: at('D2'), half: at('A0') };
        expect(as.still).toBeLessThan(0.5);

        setWorld(pir.id, { motion: 1 });
        setWorld(ldr.id, { light: 1 });
        expect(at('D2')).toBeGreaterThan(4.5);
        // 1 kΩ over 10 kΩ: about 4.5 V
        expect(at('A0')).toBeCloseTo(5 * (10_000 / 11_000), 1);

        setWorld(ldr.id, { light: 0 });
        expect(at('A0')).toBeLessThan(0.1);

        // Nothing set: the slider's middle, as before
        clearWorld();
        expect(at('A0')).toBeCloseTo(as.half, 6);
        expect(ldrOhms(0.5)).toBe(31_623);
        // A GL5528 at 10 lux is 15 kΩ on the curve
        expect(ldrOhms(lightOfLux(10))).toBeCloseTo(15_000, -2);
    });
});

describe("a circuit's actuators, for a twin", () => {
    it("are each servo's angle and each motor's signed speed", () => {
        const uno = part('bb_uno', 0, 0, 'U1\nArduino Uno');
        const servo = part('bb_servo', 800, 0, 'M1\nServo');
        const driver = part('bb_l298n', 0, 600, 'U2\nL298N');
        const motor = part('bb_motor', 400, 600, 'M2\nMotor');
        const battery = part('bb_battery_9v', 800, 600, 'B1\n9V');
        const items = [
            uno,
            servo,
            driver,
            motor,
            battery,
            wire(uno, '5V', servo, 'VCC'),
            wire(uno, 'GND1', servo, 'GND'),
            wire(uno, 'D9', servo, 'SIG'),
            wire(battery, '+', driver, '12V'),
            wire(battery, '-', driver, 'GND'),
            wire(driver, 'GND', uno, 'GND2'),
            wire(uno, 'D7', driver, 'IN1'),
            wire(uno, 'D8', driver, 'IN2'),
            wire(uno, 'D5', driver, 'ENA'),
            wire(driver, 'OUT1', motor, '1'),
            wire(driver, 'OUT2', motor, '2'),
        ];
        const run = (in1: number, in2: number) =>
            actuatorsOf(
                items,
                runBench(items, {
                    ...still([
                        ['U1.D7', in1],
                        ['U1.D8', in2],
                        ['U1.D5', 5],
                        ['U1.D9', 1.5 * 0.05 * 5],
                    ]),
                    pulses: new Map([['U1.D9', 1.472]]),
                }),
            );

        const ahead = run(5, 0);
        expect(ahead.get(servo.id)).toEqual({ kind: 'servo', angle: 90 });
        const forward = ahead.get(motor.id);
        expect(forward?.kind).toBe('motor');
        expect(forward?.kind === 'motor' && forward.speed).toBeGreaterThan(0.5);

        const back = run(0, 5).get(motor.id);
        expect(back?.kind === 'motor' && back.speed).toBeLessThan(-0.5);
        expect(run(0, 0).get(motor.id)).toEqual({ kind: 'motor', speed: 0 });
    });
});
