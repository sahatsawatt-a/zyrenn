import { describe, expect, it } from 'vitest';
import { makeItem } from '@/features/boards/model/items';
import type { Item } from '@/features/boards/model/items';
import type { Change } from './fixes';
import { turnedRound } from './fixes';
import { runBench } from './simulate';
import type { PinDrive } from './simulate';

const part = (symbol: string, x = 0, y = 0, text = ''): Item => ({
    ...makeItem('symbol', x, y, { symbol }),
    text,
});

const wire = (from: Item, fromPin: string, to: Item, toPin: string): Item => ({
    ...makeItem('arrow', 0, 0),
    from: { item: from.id, pin: fromPin, side: null, x: 0, y: 0 },
    to: { item: to.id, pin: toPin, side: null, x: 0, y: 0 },
});

const still = (pins: [string, PinDrive][] = []) => ({
    pins: new Map(pins),
    pressed: new Set<string>(),
    knobs: new Map<string, number>(),
});

/** The board with a fix's change made, as "Fix it" makes it. */
const fixed = (items: Item[], change: Change | undefined): Item[] => {
    expect(change).toBeDefined();

    return items.map((item) => {
        const edit = change!.edits.find((each) => each.item === item.id);

        return edit ? { ...item, ...edit.patch } : item;
    });
};

describe('what the bench says to do about it', () => {
    it('works out the resistor an LED needs, and makes it', () => {
        const battery = part('bb_battery_9v', -300, 0, 'BT1\n9V');
        const resistor = part('bb_resistor', 800, 0, 'R1\n100');
        const led = part('bb_led', 1000, 0, 'D1\nred');
        const items = [
            battery,
            resistor,
            led,
            wire(battery, '+', resistor, '1'),
            wire(resistor, '2', led, 'a'),
            wire(led, 'k', battery, '-'),
        ];
        const bench = runBench(items, still());

        // (9 - 1.8) / 15 mA is 480 Ω: the next one made is 560
        expect(bench.fixes).toEqual([
            expect.objectContaining({
                name: 'D1',
                problem: expect.stringMatching(/D1 would burn out/),
                fix: expect.stringMatching(/Make R1 560 Ω in place of 100/),
                change: {
                    label: 'Make R1 560 Ω',
                    edits: [
                        { item: resistor.id, patch: { text: 'R1\n560 Ω' } },
                    ],
                },
            }),
        ]);
        // R1 runs hot as it is, but not once it is 560 Ω: no "make it 1 W"
        expect(bench.warnings.join(' ')).toMatch(/R1 turns 501 mW to heat/);

        const after = runBench(fixed(items, bench.fixes[0].change), still());
        expect(after.warnings).toEqual([]);
        expect(after.parts.get(led.id)?.glow).toBeGreaterThan(0.3);
    });

    it('says so of an LED on a pin too, though the pin overloaded resets the board', () => {
        const uno = part('bb_uno', 0, 0, 'U1\nArduino Uno');
        const resistor = part('bb_resistor', 800, 0, 'R1\n22');
        const led = part('bb_led', 1000, 0, 'D1\nred');
        const items = [
            uno,
            resistor,
            led,
            wire(uno, 'D9', resistor, '1'),
            wire(resistor, '2', led, 'a'),
            wire(led, 'k', uno, 'GND1'),
        ];
        const bench = runBench(items, still([['U1.D9', 5]]));

        // (5 - 1.8) / 15 mA is 213 Ω: 220, for the pin's warning and the LED's
        expect(bench.fixes.map((fix) => fix.change?.label)).toEqual([
            'Make R1 220 Ω',
            'Make R1 220 Ω',
        ]);
        expect(
            bench.fixes.every((fix) => bench.warnings.includes(fix.problem)),
        ).toBe(true);
        expect(
            runBench(fixed(items, bench.fixes[0].change), still([['U1.D9', 5]]))
                .warnings,
        ).toEqual([]);
    });

    it('turns a backwards LED round by its wires when it is wired in', () => {
        const battery = part('bb_battery_2aa', -300, 0, 'BT1\n3V');
        const resistor = part('bb_resistor', 800, 0, 'R1\n220');
        const led = part('bb_led', 1000, 0, 'D1\nred');
        const items = [
            battery,
            resistor,
            led,
            wire(battery, '+', resistor, '1'),
            wire(resistor, '2', led, 'k'),
            wire(led, 'a', battery, '-'),
        ];
        const bench = runBench(items, still());
        const fix = bench.fixes.find((each) => each.name === 'D1');

        // Turning the part would turn its wires with it: they move instead
        expect(fix?.change?.edits.map((edit) => edit.item).sort()).toEqual(
            [items[4].id, items[5].id].sort(),
        );
        const after = runBench(fixed(items, fix?.change), still());
        expect(after.warnings).toEqual([]);
        expect(after.parts.get(led.id)?.glow).toBeGreaterThan(0.1);
    });

    it('turns a backwards LED round where it stands in the breadboard', () => {
        const board = part('bb_half', 0, 0, 'Breadboard (half)');
        const resistor = part('bb_resistor', 120, 80, 'R1\n220');
        const led = part('bb_led', 180, 60, 'D1\nred');
        const backwards = { ...led, ...turnedRound(led) };
        const battery = part('bb_battery_2aa', -300, 0, 'BT1\n3V');
        const items = [
            board,
            resistor,
            backwards,
            battery,
            wire(battery, '+', board, 'e5'),
            wire(battery, '-', board, 'e10'),
        ];
        const bench = runBench(items, still());
        const fix = bench.fixes.find((each) => each.name === 'D1');

        expect(fix?.change?.edits).toEqual([
            { item: led.id, patch: expect.objectContaining({ rotation: 0 }) },
        ]);
        const after = runBench(fixed(items, fix?.change), still());
        expect(after.warnings).toEqual([]);
        expect(after.parts.get(led.id)?.glow).toBeGreaterThan(0.3);
    });

    it('turns a part standing in one strip across two', () => {
        const board = part('bb_half', 0, 0, 'Breadboard (half)');
        const battery = part('bb_battery_2aa', -300, 0, 'BT1\n3V');
        // Stood up along column 5, a5 to c5: both legs in its one strip
        const resistor = {
            ...part('bb_resistor', 120, 100, 'R1\n220'),
            rotation: 90,
        };
        const items = [board, battery, resistor];
        const bench = runBench(items, still());

        expect(bench.warnings).toContain(
            'R1 is shorted: both its pins are on one net.',
        );
        expect(bench.fixes).toEqual([
            expect.objectContaining({
                name: 'R1',
                fix: expect.stringMatching(/Turn R1 a quarter round/),
            }),
        ]);
        expect(
            runBench(fixed(items, bench.fixes[0].change), still()).warnings,
        ).not.toContain('R1 is shorted: both its pins are on one net.');
    });

    it('says a button in one strip is always on, and turns it across', () => {
        const board = part('bb_half', 0, 0, 'Breadboard (half)');
        // Its legs 1 and 2 in a5 and c5: one strip
        const button = part('bb_button', 120, 100, 'S1');
        const items = [board, button];
        const bench = runBench(items, still());

        expect(bench.warnings).toEqual([
            expect.stringMatching(/S1 is always on/),
        ]);
        const after = runBench(fixed(items, bench.fixes[0].change), still());
        expect(after.warnings.join(' ')).not.toMatch(/always on/);

        // Across the trench, e5 and f5, it is as it should be
        expect(
            runBench([board, part('bb_button', 120, 180, 'S1')], still())
                .warnings,
        ).toEqual([]);
    });

    it('says an input with only a button on it floats, and how to hold it', () => {
        const uno = part('bb_uno', 0, 0, 'U1\nArduino Uno');
        const button = part('bb_button', 800, 0, 'S1');
        const items = [
            uno,
            button,
            wire(uno, 'D2', button, '1'),
            wire(button, '2', uno, 'GND1'),
        ];

        const input = runBench(items, still([['U1.D2', null]]));
        expect(input.warnings).toEqual([
            expect.stringMatching(/U1 pin D2 floats while the button is up/),
        ]);
        expect(input.fixes[0].fix).toMatch(/pinMode\(2, INPUT_PULLUP\)/);
        expect(input.parts.get(uno.id)?.trouble).toContainEqual({
            level: 'caution',
            pin: 'D2',
            tag: 'Floating',
        });

        // Pulled up inside, or held down by a resistor: nothing to say
        expect(runBench(items, still([['U1.D2', 'pullup']])).warnings).toEqual(
            [],
        );
        const resistor = part('bb_resistor', 800, 200, 'R1\n10k');
        expect(
            runBench(
                [
                    ...items,
                    resistor,
                    wire(uno, 'D2', resistor, '1'),
                    wire(resistor, '2', uno, 'GND2'),
                ],
                still([['U1.D2', null]]),
            ).warnings,
        ).toEqual([]);
    });

    it('says a servo on too few volts, and gives it a battery that runs it', () => {
        const battery = part('bb_battery_2aa', -300, 0, 'BT1\n3V');
        const servo = part('bb_servo', 800, 0, 'M1');
        const uno = part('bb_uno', 0, 400, 'U1\nArduino Uno');
        const items = [
            battery,
            servo,
            uno,
            wire(battery, '+', servo, 'VCC'),
            wire(battery, '-', servo, 'GND'),
            wire(battery, '-', uno, 'GND1'),
            wire(uno, 'D9', servo, 'SIG'),
        ];
        const bench = runBench(items, still([['U1.D9', 0]]));

        expect(bench.warnings).toContain(
            'M1 gets only 3 V: it needs at least 4.8 V to run.',
        );
        const fix = bench.fixes.find((each) => each.name === 'M1');
        expect(fix?.change).toEqual({
            label: 'Make BT1 a 4 × AA, 6 V',
            edits: [
                {
                    item: battery.id,
                    patch: expect.objectContaining({
                        symbol: 'bb_battery_4aa',
                    }),
                },
            ],
        });
        expect(
            runBench(fixed(items, fix?.change), still([['U1.D9', 0]])).warnings,
        ).toEqual([]);
    });
});
