import { describe, expect, it } from 'vitest';
import { makeItem } from '@/features/boards/model/items';
import type { Item } from '@/features/boards/model/items';
import { benchAfter, runBench } from './simulate';
import type { BenchState, PinDrive } from './simulate';

const part = (symbol: string, x = 0, y = 0, text = ''): Item => ({
    ...makeItem('symbol', x, y, { symbol }),
    text,
});

const wire = (from: Item, fromPin: string, to: Item, toPin: string): Item => ({
    ...makeItem('arrow', 0, 0),
    from: { item: from.id, pin: fromPin, side: null, x: 0, y: 0 },
    to: { item: to.id, pin: toPin, side: null, x: 0, y: 0 },
});

const still = (
    pins: [string, PinDrive][] = [],
    pressed: string[] = [],
): BenchState => ({
    pins: new Map(pins),
    pressed: new Set(pressed),
    knobs: new Map<string, number>(),
});

describe('the bench, over time', () => {
    // 10 kΩ and 100 µF: a time constant of one second
    const battery = part('bb_battery_2aa', -300, 0, 'BT1\n3V');
    const resistor = part('bb_resistor', 800, 0, 'R1\n10k');
    const capacitor = part('bb_capacitor_electrolytic', 1000, 0, 'C1\n100u');
    const items = [
        battery,
        resistor,
        capacitor,
        wire(battery, '+', resistor, '1'),
        wire(resistor, '2', capacitor, '+'),
        wire(capacitor, '-', battery, '-'),
    ];
    const charge = (seconds: number) =>
        benchAfter(items, still(), seconds).parts.get(capacitor.id)!.voltage;

    it('charges a capacitor through its resistor as 1 − e^(−t/RC)', () => {
        // 3 V × (1 − e⁻¹) is 1.9 V after one time constant
        expect(charge(1)).toBeCloseTo(3 * (1 - Math.exp(-1)), 1);
        expect(charge(0.1)).toBeLessThan(0.4);
        expect(charge(5)).toBeGreaterThan(2.95);
        // Worked out as it stands, it is charged and passes nothing
        expect(
            runBench(items, still()).parts.get(capacitor.id)!.voltage,
        ).toBeCloseTo(3, 2);
    });

    it('says whether it is still charging, for the page to step it again', () => {
        const first = runBench(items, {
            ...still(),
            charges: new Map(),
            step: 1 / 60,
        });

        expect(first.settling).toBe(true);
        expect(first.charges?.get(capacitor.id)).toBeGreaterThan(0);

        const settled = benchAfter(items, still(), 30);
        expect(settled.settling).toBe(false);
    });

    it('fades an LED out behind a capacitor once its button is let go', () => {
        const button = part('bb_button', 600, 400, 'S1');
        const store = part('bb_capacitor_electrolytic', 800, 400, 'C1\n1000u');
        const r = part('bb_resistor', 1000, 400, 'R1\n220');
        const led = part('bb_led', 1200, 400, 'D1\nred');
        const circuit = [
            battery,
            button,
            store,
            r,
            led,
            wire(battery, '+', button, '1'),
            wire(button, '2', store, '+'),
            wire(store, '-', battery, '-'),
            wire(button, '2', r, '1'),
            wire(r, '2', led, 'a'),
            wire(led, 'k', battery, '-'),
        ];
        // Held down a while, then let go: it glows on what is stored
        const held = benchAfter(circuit, still([], [button.id]), 2);
        let charges = held.charges!;
        const glows: number[] = [];

        for (let at = 0; at < 20; at++) {
            const now = runBench(circuit, { ...still(), charges, step: 0.05 });
            glows.push(now.parts.get(led.id)?.glow ?? 0);
            charges = now.charges!;
        }

        expect(held.parts.get(led.id)?.glow).toBeGreaterThan(0.1);
        expect(glows[0]).toBeGreaterThan(0.05);
        expect(glows[19]).toBeLessThan(glows[0] / 2);
        expect(
            glows.every((glow, at) => at === 0 || glow <= glows[at - 1] + 1e-9),
        ).toBe(true);
    });
});

describe('the bench, under load', () => {
    it('sags a battery across its own resistance, and says how long it lasts', () => {
        const battery = part('bb_battery_9v', -300, 0, 'BT1\n9V');
        const resistor = part('bb_resistor', 800, 0, 'R1\n100 1W');
        const bench = runBench(
            [
                battery,
                resistor,
                wire(battery, '+', resistor, '1'),
                wire(resistor, '2', battery, '-'),
            ],
            still(),
        );
        const reading = bench.parts.get(battery.id)!;

        // 9 V across 100 Ω and its own 1.7: 88 mA, and 8.85 V left
        expect(reading.current).toBeCloseTo(9 / 101.7, 4);
        expect(reading.voltage).toBeCloseTo((9 * 100) / 101.7, 2);
        // 550 mAh at 88 mA: about six hours
        expect(reading.lasts).toBeCloseTo(0.55 / (9 / 101.7), 1);
    });

    it('says what a motor starting does to the transistor that switches it', () => {
        const uno = part('bb_uno', 0, 0, 'U1\nArduino Uno');
        const r1 = part('bb_resistor', 800, 0, 'R1\n220');
        const q1 = part('bb_npn', 1000, 0, 'Q1\n2N2222');
        const motor = part('bb_motor', 1200, 0, 'M1\n15');
        const diode = part('bb_diode', 1200, 200, 'D1\n1N4001');
        const battery = part('bb_battery_4aa', 1400, 0, 'BT1\n6V');
        const items = [
            uno,
            r1,
            q1,
            motor,
            diode,
            battery,
            wire(uno, 'D9', r1, '1'),
            wire(r1, '2', q1, 'b'),
            wire(q1, 'e', uno, 'GND1'),
            wire(battery, '-', uno, 'GND2'),
            wire(battery, '+', motor, '1'),
            wire(motor, '2', q1, 'c'),
            wire(diode, 'k', motor, '1'),
            wire(diode, 'a', motor, '2'),
        ];
        const bench = runBench(items, still([['U1.D9', 5]]));

        // Turning, 6 V over 15 Ω is 0.4 A: within its 0.6 A. Starting, 5 times
        // as much, as much as its base lets through: past its 0.8 A
        expect(bench.parts.get(motor.id)?.speed).toBeGreaterThan(1);
        expect(bench.warnings).toEqual([
            expect.stringMatching(
                /^As M1 starts, for a moment Q1 carries 1\.\d+ A: more than the 800 mA it is made to survive/,
            ),
        ]);
        expect(bench.parts.get(q1.id)?.trouble).toEqual([
            { level: 'caution', tag: expect.stringMatching(/A at start$/) },
        ]);
        expect(bench.fixes[0].fix).toMatch(/TIP120/);

        // With a TIP120 it takes the surge
        const strong = items.map((item) =>
            item.id === q1.id ? { ...item, symbol: 'bb_tip120' } : item,
        );
        expect(runBench(strong, still([['U1.D9', 5]])).warnings).toEqual([]);
    });
});

describe("the Arduino's limits", () => {
    it('holds the 3V3 pin to the 50 mA its regulator gives', () => {
        const uno = part('bb_uno', 0, 0, 'U1\nArduino Uno');
        const resistor = part('bb_resistor', 800, 0, 'R1\n27');
        const led = part('bb_led', 1000, 0, 'D1\nred');
        const bench = runBench(
            [
                uno,
                resistor,
                led,
                wire(uno, '3V3', resistor, '1'),
                wire(resistor, '2', led, 'a'),
                wire(led, 'k', uno, 'GND1'),
            ],
            still(),
        );

        expect(bench.warnings).toContainEqual(
            expect.stringMatching(
                /^U1's 3V3 pin is asked for 5\d mA: it gives about 50 mA\.$/,
            ),
        );
        expect(bench.parts.get(uno.id)?.trouble).toContainEqual(
            expect.objectContaining({ level: 'caution', pin: '3V3' }),
        );
    });

    it('adds up what all its pins give, against the 200 mA the chip passes', () => {
        const uno = part('bb_uno', 0, 0, 'U1\nArduino Uno');
        const pins = ['D2', 'D3', 'D4', 'D5', 'D6', 'D7'];
        const items: Item[] = [uno];

        pins.forEach((pin, at) => {
            const resistor = part(
                'bb_resistor',
                800,
                at * 200,
                `R${at + 1}\n150`,
            );
            const led = part('bb_led', 1000, at * 200, `D${at + 1}\nred`);
            items.push(
                resistor,
                led,
                wire(uno, pin, resistor, '1'),
                wire(resistor, '2', led, 'a'),
                wire(led, 'k', uno, 'GND1'),
            );
        });

        // Each (5 − 1.8) / 175 is 18 mA: fine for a pin, 110 mA in all
        const bench = runBench(
            items,
            still(pins.map((pin) => [`U1.${pin}`, 5])),
        );
        expect(bench.warnings).toEqual([
            expect.stringMatching(/^U1's pins give 1\d\d mA together/),
        ]);
        expect(bench.parts.get(uno.id)?.trouble).toEqual([
            { level: 'caution', tag: expect.stringMatching(/mA in all$/) },
        ]);
    });

    it('says an input between LOW and HIGH may read either, a digital one only', () => {
        const uno = part('bb_uno', 0, 0, 'U1\nArduino Uno');
        const top = part('bb_resistor', 800, 0, 'R1\n10k');
        const bottom = part('bb_resistor', 800, 200, 'R2\n10k');
        const divided = (pin: string) => [
            uno,
            top,
            bottom,
            wire(uno, '5V', top, '1'),
            wire(top, '2', bottom, '1'),
            wire(bottom, '2', uno, 'GND1'),
            wire(top, '2', uno, pin),
        ];

        const digital = runBench(divided('D2'), still([['U1.D2', null]]));
        expect(digital.warnings).toEqual([
            'U1 pin D2 is at 2.5 V: an input reads HIGH from 3 V and LOW below 1.5 V, and in between may read either.',
        ]);
        expect(digital.fixes[0].fix).toMatch(/analogRead/);

        // An A pin may be read by analogRead: 2.5 V is a reading
        expect(
            runBench(divided('A0'), still([['U1.A0', null]])).warnings,
        ).toEqual([]);
    });
});
