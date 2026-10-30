import { describe, expect, it } from 'vitest';
import { makeItem } from '@/features/boards/model/items';
import type { Item } from '@/features/boards/model/items';
import { bulbFor, bulbRating, filamentColour } from './bulbs';
import { ratingsOf } from './catalogue';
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

/** A bulb of this value straight across a battery of this kind. */
const across = (battery: string, value: string) => {
    const volts = {
        bb_battery_2aa: '3V',
        bb_battery_4aa: '6V',
        bb_battery_9v: '9V',
    }[battery];
    const cell = part(battery, -300, 0, `BT1\n${volts}`);
    const bulb = part('bb_bulb', 800, 0, `LP1\n${value}`);
    const items = [
        cell,
        bulb,
        wire(cell, '+', bulb, '1'),
        wire(bulb, '2', cell, '-'),
    ];

    return { bulb, items, bench: runBench(items, still()) };
};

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

const labels = (bench: Bench, problem: string) =>
    bench.fixes
        .filter((fix) => fix.problem === problem)
        .map((fix) => fix.change?.label ?? fix.fix);

describe('a filament bulb', () => {
    it('reads its rating from its value, however it is written', () => {
        expect(bulbRating('6V 0.1A')).toEqual({
            volts: 6,
            amps: 0.1,
            ohms: 60,
        });
        expect(bulbRating('2.5 V 300 mA').ohms).toBeCloseTo(8.33, 2);
        expect(bulbRating('12V 1.2W').amps).toBeCloseTo(0.1, 5);
        expect(bulbFor(9)).toBe('12V 0.1A');
        expect(bulbFor(3)).toBe('3.5V 0.3A');
        // Too few volts for any of them
        expect(bulbFor(0.5)).toBeNull();
        // Each kind rated as itself, however its value is written
        expect(ratingsOf('bb_bulb', '12v 0.1a')[0].value).toMatch(/^12 V/);
        expect(ratingsOf('bb_bulb', '2.5V 0.3A')[1].value).toMatch(/^8\.3 Ω/);
    });

    it('lights fully at its own volts, and draws more than its hot resistance says on fewer', () => {
        const full = across('bb_battery_4aa', '6V 0.1A');
        const lit = full.bench.parts.get(full.bulb.id)!;

        // 6 V less what sags across the pack's 0.6 Ω
        expect(lit.voltage).toBeCloseTo(5.94, 1);
        expect(lit.current).toBeCloseTo(0.099, 2);
        expect(lit.glow).toBeGreaterThan(0.95);
        expect(full.bench.warnings).toEqual([]);

        // On 3 V, its filament cooler: 68 mA, not the 50 its 60 Ω lit says,
        // and about a tenth as bright
        const half = across('bb_battery_2aa', '6V 0.1A');
        const dim = half.bench.parts.get(half.bulb.id)!;

        expect(dim.current).toBeGreaterThan(0.065);
        expect(dim.current).toBeLessThan(0.07);
        expect(dim.glow).toBeGreaterThan(0.08);
        expect(dim.glow).toBeLessThan(0.11);
        expect(half.bench.warnings).toEqual([]);
    });

    it('says one over its volts wears out, with a bulb made for them', () => {
        const { bulb, items, bench } = across('bb_battery_9v', '6V 0.1A');

        expect(bench.warnings).toEqual([
            expect.stringMatching(
                /^LP1 has 8\.\d+ V across it: far more than the 6 V it is made for\. It glows white-hot and soon burns out/,
            ),
        ]);
        expect(bench.parts.get(bulb.id)?.trouble).toEqual([
            { level: 'danger', tag: expect.stringMatching(/V!$/) },
        ]);
        // Not blown: soon, not at once
        expect(bench.breaks).toBeUndefined();
        expect(labels(bench, bench.warnings[0])).toEqual([
            'Make LP1 a 12V 0.1A bulb',
            'Or keep it, with a 33 Ω 1/2 W resistor in line with it: that takes the 2.79 V over what it is made for.',
        ]);
        // Said as dim as it is there: not "fully"
        expect(bench.fixes[0].fix).toMatch(
            /glows at about 35% of its full light/,
        );

        const after = runBench(
            fixed(
                items,
                bench.fixes.map((fix) => fix.change),
            ),
            still(),
        );
        expect(after.warnings).toEqual([]);
        expect(after.parts.get(bulb.id)?.glow).toBeGreaterThan(0.3);
    });

    it('makes the resistor in line with it bigger, as hot as that runs', () => {
        const battery = part('bb_battery_9v', -300, 0, 'BT1\n9V');
        const resistor = part('bb_resistor', 600, 0, 'R1\n10');
        const bulb = part('bb_bulb', 800, 0, 'LP1\n6V 0.1A');
        const items = [
            battery,
            resistor,
            bulb,
            wire(battery, '+', resistor, '1'),
            wire(resistor, '2', bulb, '1'),
            wire(bulb, '2', battery, '-'),
        ];
        const bench = runBench(items, still());

        expect(bench.warnings[0]).toMatch(
            /^LP1 has 7\.\d+ V across it: more than the 6 V/,
        );
        expect(bench.parts.get(bulb.id)?.trouble?.[0].level).toBe('caution');

        const said = bench.fixes.filter(
            (fix) => fix.problem === bench.warnings[0],
        );
        expect(said.map((fix) => fix.change?.label)).toEqual([
            'Make R1 27 Ω 1/2 W',
            'Make LP1 a 12V 0.1A bulb',
        ]);

        const after = runBench(fixed(items, [said[0].change]), still());
        expect(after.warnings).toEqual([]);
        expect(after.parts.get(bulb.id)?.glow).toBeGreaterThan(0.9);
    });

    it('blows far over its volts and stays dark, with what blew it put right first', () => {
        const { bulb, items, bench } = across('bb_battery_9v', '2.5V 0.3A');

        expect(bench.breaks).toEqual([
            { item: bulb.id, name: 'LP1', what: 'part' },
        ]);
        expect(bench.warnings[0]).toMatch(
            /^LP1 would blow: 8\.\d+ V across it/,
        );

        const blown = items.map((item) =>
            item.id === bulb.id ? { ...item, broken: ['part'] } : item,
        );
        const dark = runBench(blown, still());

        expect(dark.parts.get(bulb.id)?.current).toBe(0);
        expect(dark.parts.get(bulb.id)?.glow ?? 0).toBe(0);
        expect(dark.parts.get(bulb.id)?.trouble).toEqual([
            { level: 'danger', tag: 'Blown' },
        ]);
        expect(dark.warnings[0]).toMatch(/^LP1 has blown/);
        expect(labels(dark, dark.warnings[0])).toEqual([
            'Make LP1 a 12V 0.1A bulb',
            expect.stringMatching(/^Or keep it, with a 22 Ω 5 W resistor/),
            'Replace LP1',
        ]);

        const mended = runBench(
            fixed(
                blown,
                dark.fixes
                    .filter((fix) => fix.problem === dark.warnings[0])
                    .map((fix) => fix.change),
            ),
            still(),
        );
        expect(mended.warnings).toEqual([]);
        expect(mended.breaks).toBeUndefined();
        expect(mended.parts.get(bulb.id)?.glow).toBeGreaterThan(0.3);
    });

    it('says one barely warm is too dim to see, with a bulb made for fewer volts', () => {
        const { bulb, bench } = across('bb_battery_2aa', '12V 0.1A');

        expect(bench.parts.get(bulb.id)?.trouble).toEqual([
            { level: 'caution', tag: 'Too dim' },
        ]);
        expect(labels(bench, bench.warnings[0])).toEqual([
            'Make LP1 a 3.5V 0.3A bulb',
        ]);
    });

    it('surges cold as it comes on: what that does to the transistor switching it', () => {
        const uno = part('bb_uno', 0, 0, 'U1\nArduino Uno');
        const r1 = part('bb_resistor', 800, 0, 'R1\n220');
        const q1 = part('bb_npn', 1000, 0, 'Q1\n2N2222');
        const bulb = part('bb_bulb', 1200, 0, 'LP1\n3.5V 0.3A');
        const battery = part('bb_battery_2aa', 1400, 0, 'BT1\n3V');
        const items = [
            uno,
            r1,
            q1,
            bulb,
            battery,
            wire(uno, 'D9', r1, '1'),
            wire(r1, '2', q1, 'b'),
            wire(q1, 'e', uno, 'GND1'),
            wire(battery, '-', uno, 'GND2'),
            wire(battery, '+', bulb, '1'),
            wire(bulb, '2', q1, 'c'),
        ];
        const bench = runBench(items, still([['U1.D9', 5]]));

        // Lit, it draws under 0.3 A: within Q1's 0.6. Cold, five times that
        expect(bench.parts.get(bulb.id)?.current).toBeLessThan(0.3);
        expect(bench.warnings).toEqual([
            expect.stringMatching(
                /^As LP1 comes on, for a moment Q1 carries 1\.\d+ A: more than the 800 mA it is made to survive\. A bulb, cold, draws about ten times/,
            ),
        ]);
        expect(bench.breaks).toBeUndefined();
    });

    it('is driven through a transistor, not from a pin', () => {
        const uno = part('bb_uno', 0, 0, 'U1\nArduino Uno');
        const bulb = part('bb_bulb', 800, 0, 'LP1\n6V 0.1A');
        const bench = runBench(
            [
                uno,
                bulb,
                wire(uno, 'D9', bulb, '1'),
                wire(bulb, '2', uno, 'GND1'),
            ],
            still([['U1.D9', 5]]),
        );

        expect(bench.fixes.map((fix) => fix.fix)).toContainEqual(
            expect.stringMatching(/^Drive LP1 through a transistor/),
        );
    });

    it('glows dull red cool, and a warm white at its volts', () => {
        expect(filamentColour(0.3)).toBe('#be2814');
        expect(filamentColour(1)).toBe('#ffecbe');
        expect(filamentColour(2)).toBe('#fffcf5');
    });
});
