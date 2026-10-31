import { describe, expect, it } from 'vitest';
import { makeItem } from '@/features/boards/model/items';
import type { Item } from '@/features/boards/model/items';
import { markedOf, toleranceOf } from './catalogue';
import type { Change } from './fixes';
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

const fixed = (items: Item[], change?: Change): Item[] =>
    items.map((item) => {
        const edit = change?.edits.find((each) => each.item === item.id);

        return edit ? { ...item, ...edit.patch } : item;
    });

describe("resistors' tolerance", () => {
    it('is ±5% unless the value says how near, and a close one has five bands', () => {
        expect(toleranceOf('bb_resistor', '220')).toBe(0.05);
        expect(toleranceOf('bb_resistor', '220 1%')).toBe(0.01);
        expect(toleranceOf('bb_led', 'red')).toBeNull();
        expect(markedOf('bb_resistor', '4.7k')?.said).toBe(
            '4.7 kΩ: yellow 4, violet 7, red ×100, gold ±5%',
        );
        expect(markedOf('bb_resistor', '4.7k 1%')?.said).toBe(
            '4.7 kΩ: yellow 4, violet 7, black 0, brown ×10, brown ±1%',
        );
        // Its wattage written after doesn't hide its value
        expect(markedOf('bb_resistor', '220 1W')?.said).toMatch(
            /^220 Ω: red 2/,
        );
    });

    it('gives each reading the spread its resistors could make of it', () => {
        const battery = part('bb_battery_9v', -300, 0, 'BT1\n9V');
        const resistor = part('bb_resistor', 800, 0, 'R1\n1k');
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
        const reading = bench.parts.get(led.id)!;
        const [low, high] = reading.spread!.current;

        // About ±5% of its current, round what it is as written
        expect(low).toBeLessThan(reading.current);
        expect(high).toBeGreaterThan(reading.current);
        expect((high - low) / reading.current).toBeGreaterThan(0.08);
        expect((high - low) / reading.current).toBeLessThan(0.12);
        expect(bench.warnings).toEqual([]);

        // Close ones, a fifth of that
        const close = runBench(
            items.map((item) =>
                item.id === resistor.id ? { ...item, text: 'R1\n1k 1%' } : item,
            ),
            still(),
        ).parts.get(led.id)!.spread!.current;
        expect((close[1] - close[0]) / reading.current).toBeLessThan(0.025);
    });

    it('says an input that may read either way at the edge of its resistors, and the close one that keeps it clear', () => {
        const uno = part('bb_uno', 0, 0, 'U1\nArduino Uno');
        const top = part('bb_resistor', 800, 0, 'R1\n10k');
        const bottom = part('bb_resistor', 800, 200, 'R2\n3.9k');
        const items = [
            uno,
            top,
            bottom,
            wire(uno, '5V', top, '1'),
            wire(top, '2', bottom, '1'),
            wire(bottom, '2', uno, 'GND1'),
            wire(top, '2', uno, 'D2'),
        ];
        // 5 × 3.9 / 13.9 is 1.4 V, a LOW: but R1 5% under and R2 5% over, past 1.5 V
        const bench = runBench(items, still([['U1.D2', null]]));

        expect(bench.warnings).toEqual([
            expect.stringMatching(
                /^If R\d is 5% (over|under) its .* and R\d is 5% (over|under) .*, as a ±5% resistor may be: U1 pin D2 is at 1\.5\d* V: an input reads HIGH from 3 V/,
            ),
        ]);
        expect(bench.parts.get(uno.id)?.trouble).toEqual([
            {
                level: 'caution',
                pin: 'D2',
                tag: expect.stringMatching(/^±5%: 1\.5\d* V$/),
            },
        ]);

        const close = bench.fixes.find((fix) =>
            fix.change?.label.endsWith('a 1% one'),
        );
        expect(close?.change?.label).toMatch(/^Make R\d a 1% one$/);
        const after = runBench(
            fixed(items, close?.change),
            still([['U1.D2', null]]),
        );
        expect(after.warnings).toEqual([]);
    });

    it('says a pin only past its rating as written, but damaged at an edge', () => {
        const uno = part('bb_uno', 0, 0, 'U1\nArduino Uno');
        const resistor = part('bb_resistor', 800, 0, 'R1\n104');
        const items = [
            uno,
            resistor,
            wire(uno, 'D9', resistor, '1'),
            wire(resistor, '2', uno, 'GND1'),
        ];
        // 5 / 129 is 39 mA, under the most a pin gives: 5% under, more
        const bench = runBench(items, still([['U1.D9', 5]]));

        expect(bench.warnings).toEqual([
            'U1 pin D9 gives 39 mA, more than the 20 mA a pin should give for long.',
            expect.stringMatching(
                /^If R1 is 5% under its 104 Ω \(98\.8 Ω\), as a ±5% resistor may be: U1 pin D9 is asked for 40 mA/,
            ),
        ]);
        // Nothing breaks from what only might be
        expect(bench.breaks).toBeUndefined();
    });
});
