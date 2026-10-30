import { describe, expect, it } from 'vitest';
import { makeItem } from '@/features/boards/model/items';
import type { Item } from '@/features/boards/model/items';
import type { Change } from './fixes';
import { runBench } from './simulate';
import type { Bench, PinDrive } from './simulate';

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

/** The board with what the bench broke kept on each part, as the page keeps it. */
const broke = (items: Item[], bench: Bench): Item[] =>
    items.map((item) => {
        const what = (bench.breaks ?? [])
            .filter((one) => one.item === item.id)
            .map((one) => one.what);

        return what.length ? { ...item, broken: what } : item;
    });

/** The board with fixes' changes made, one after another, as "Fix it" makes them. */
const fixed = (items: Item[], changes: (Change | undefined)[]): Item[] =>
    changes.reduce<Item[]>(
        (now, change) =>
            now.map((item) => {
                const edit = change?.edits.find(
                    (each) => each.item === item.id,
                );

                return edit ? { ...item, ...edit.patch } : item;
            }),
        items,
    );

describe('parts that break', () => {
    it('burns an LED out past its peak: dark, said so, with what broke it first', () => {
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
        const first = runBench(items, still());

        expect(first.breaks).toEqual([
            { item: led.id, name: 'D1', what: 'part' },
        ]);

        // Kept broken: nothing flows, and it says so
        const burnt = broke(items, first);
        const bench = runBench(burnt, still());

        expect(bench.parts.get(led.id)?.current).toBe(0);
        expect(bench.parts.get(led.id)?.glow ?? 0).toBe(0);
        expect(bench.parts.get(led.id)?.trouble).toEqual([
            { level: 'danger', tag: 'Burnt out' },
        ]);
        expect(bench.warnings[0]).toMatch(/^D1 has burnt out/);
        // Nothing breaks again while it is broken
        expect(bench.breaks).toBeUndefined();

        // What broke it put right first, then a new one: lit, and fine
        const said = bench.fixes.filter(
            (fix) => fix.problem === bench.warnings[0],
        );
        expect(said.map((fix) => fix.change?.label)).toEqual([
            'Make R1 560 Ω',
            'Replace D1',
        ]);
        const mended = fixed(
            burnt,
            said.map((fix) => fix.change),
        );
        const after = runBench(mended, still());
        expect(after.warnings).toEqual([]);
        expect(after.breaks).toBeUndefined();
        expect(after.parts.get(led.id)?.glow).toBeGreaterThan(0.5);

        // Replaced with the cause left: the new one goes too
        expect(
            runBench(fixed(burnt, [said[1].change]), still()).breaks,
        ).toEqual([{ item: led.id, name: 'D1', what: 'part' }]);
    });

    it('kills a pin asked for far too much, and the LED on it', () => {
        const uno = part('bb_uno', 0, 0, 'U1\nArduino Uno');
        const resistor = part('bb_resistor', 800, 0, 'R1\n10');
        const led = part('bb_led', 1000, 0, 'D1\nred');
        const items = [
            uno,
            resistor,
            led,
            wire(uno, 'D9', resistor, '1'),
            wire(resistor, '2', led, 'a'),
            wire(led, 'k', uno, 'GND1'),
        ];
        const first = runBench(items, still([['U1.D9', 5]]));

        expect(first.breaks).toEqual(
            expect.arrayContaining([
                { item: led.id, name: 'D1', what: 'part' },
                { item: uno.id, name: 'U1', what: 'D9' },
            ]),
        );

        const bench = runBench(broke(items, first), still([['U1.D9', 5]]));
        expect(bench.warnings).toEqual(
            expect.arrayContaining([
                expect.stringMatching(/^D1 has burnt out/),
                expect.stringMatching(/^U1 pin D9 is dead/),
            ]),
        );
        expect(bench.parts.get(uno.id)?.trouble).toContainEqual({
            level: 'danger',
            tag: 'Dead',
            pin: 'D9',
        });
        // A dead pin drives nothing
        expect(bench.pins).toEqual([]);

        const replace = bench.fixes
            .filter((fix) => fix.problem.startsWith('U1 pin D9'))
            .map((fix) => fix.change?.label);
        expect(replace).toEqual(['Make R1 220 Ω', 'Replace U1']);
    });

    it('fails a transistor shorted: what it switches stays on', () => {
        const uno = part('bb_uno', 0, 0, 'U1\nArduino Uno');
        const r1 = part('bb_resistor', 800, 0, 'R1\n1k');
        const q1 = {
            ...part('bb_npn', 1000, 0, 'Q1\n2N2222'),
            broken: ['part'],
        };
        const motor = part('bb_motor', 1200, 0, 'M1\n15');
        const battery = part('bb_battery_4aa', 1400, 0, 'BT1\n6V');
        const bench = runBench(
            [
                uno,
                r1,
                q1,
                motor,
                battery,
                wire(uno, 'D9', r1, '1'),
                wire(r1, '2', q1, 'b'),
                wire(q1, 'e', uno, 'GND1'),
                wire(battery, '-', uno, 'GND2'),
                wire(battery, '+', motor, '1'),
                wire(motor, '2', q1, 'c'),
            ],
            still([['U1.D9', 0]]),
        );

        expect(bench.parts.get(motor.id)?.speed).toBeGreaterThan(1);
        expect(bench.warnings[0]).toMatch(/^Q1 has failed shorted/);
    });

    it('burns a resistor at four times what it is rated for, not before', () => {
        const battery = part('bb_battery_9v', -300, 0, 'BT1\n9V');
        const circuit = (value: string) => {
            const resistor = part('bb_resistor', 800, 0, `R1\n${value}`);

            return runBench(
                [
                    battery,
                    resistor,
                    wire(battery, '+', resistor, '1'),
                    wire(resistor, '2', battery, '-'),
                ],
                still(),
            );
        };

        // 100 Ω: 783 mW, hot past its 1/4 W, but short of 1 W
        expect(circuit('100').breaks).toBeUndefined();
        // 47 Ω: 1.6 W, burnt
        expect(circuit('47').breaks).toEqual([
            expect.objectContaining({ name: 'R1', what: 'part' }),
        ]);
        // A 2 W one takes it
        expect(circuit('47 2W').breaks).toBeUndefined();
    });

    it("bursts an electrolytic put in backwards, and a motor's start breaks nothing", () => {
        const battery = part('bb_battery_9v', -300, 0, 'BT1\n9V');
        const capacitor = part('bb_capacitor_electrolytic', 800, 0, 'C1\n100u');
        const bench = runBench(
            [
                battery,
                capacitor,
                wire(battery, '-', capacitor, '+'),
                wire(capacitor, '-', battery, '+'),
            ],
            still(),
        );
        expect(bench.breaks).toEqual([
            expect.objectContaining({ name: 'C1', what: 'part' }),
        ]);

        const uno = part('bb_uno', 0, 0, 'U1\nArduino Uno');
        const r1 = part('bb_resistor', 800, 0, 'R1\n220');
        const q1 = part('bb_npn', 1000, 0, 'Q1\n2N2222');
        const motor = part('bb_motor', 1200, 0, 'M1\n15');
        const diode = part('bb_diode', 1200, 200, 'D1\n1N4001');
        const pack = part('bb_battery_4aa', 1400, 0, 'BT1\n6V');
        const surge = runBench(
            [
                uno,
                r1,
                q1,
                motor,
                diode,
                pack,
                wire(uno, 'D9', r1, '1'),
                wire(r1, '2', q1, 'b'),
                wire(q1, 'e', uno, 'GND1'),
                wire(pack, '-', uno, 'GND2'),
                wire(pack, '+', motor, '1'),
                wire(motor, '2', q1, 'c'),
                wire(diode, 'k', motor, '1'),
                wire(diode, 'a', motor, '2'),
            ],
            still([['U1.D9', 5]]),
        );
        expect(surge.warnings[0]).toMatch(/^As M1 starts/);
        expect(surge.breaks).toBeUndefined();
    });
});
