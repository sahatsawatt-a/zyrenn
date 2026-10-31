import { describe, expect, it } from 'vitest';
import { symbolOf } from '@/features/boards/circuit/symbols';
import { makeItem } from '@/features/boards/model/items';
import type { Item } from '@/features/boards/model/items';
import { builtAs } from './fromDiagram';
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

const still = (pins: [string, PinDrive][] = [], pressed: string[] = []) => ({
    pins: new Map(pins),
    pressed: new Set(pressed),
    knobs: new Map<string, number>(),
});

const esp = () => part('bb_esp32', 0, 0, 'U1\nESP32 DevKit');

/** An LED and its resistor from a pin to ground. */
const led = (board: Item, pin: string, ohms: string) => {
    const resistor = part('bb_resistor', 800, 0, `R1\n${ohms}`);
    const light = part('bb_led', 1000, 0, 'D1\nred');

    return {
        light,
        items: [
            board,
            resistor,
            light,
            wire(board, pin, resistor, '1'),
            wire(resistor, '2', light, 'a'),
            wire(light, 'k', board, 'GND'),
        ],
    };
};

describe('an ESP32 on the bench', () => {
    it('drives its pins at 3.3 V, and a share of that is PWM', () => {
        const board = esp();
        const { light, items } = led(board, 'GPIO4', '220');
        const high = runBench(items, still([['U1.GPIO4', 3.3]]));

        // (3.3 − 1.8) / (220 + 20): about 6 mA, nothing to say
        expect(high.parts.get(light.id)?.current).toBeCloseTo(1.5 / 240, 3);
        expect(high.warnings).toEqual([]);
        expect(high.pins).toEqual([
            expect.objectContaining({ pin: 'GPIO4', volts: 3.3 }),
        ]);

        // 1.65 V is half the time on, not a pin at 1.65 V
        const half = runBench(items, still([['U1.GPIO4', 1.65]]));
        expect(half.parts.get(light.id)?.glow).toBeCloseTo(
            (high.parts.get(light.id)?.glow ?? 0) / 2,
            2,
        );
    });

    it('says a 5 V signal on a pin harms it, with the two resistors to bring it down', () => {
        const board = esp();
        const r1 = part('bb_resistor', 800, 0, 'R1\n1k');
        const bench = runBench(
            [
                board,
                r1,
                wire(board, 'VIN', r1, '1'),
                wire(r1, '2', board, 'GPIO4'),
            ],
            still(),
        );

        expect(bench.warnings).toEqual([
            expect.stringMatching(
                /^U1 pin GPIO4 has 5 V on it: a 3\.3 V board's pins take 3\.6 V at most/,
            ),
        ]);
        expect(bench.parts.get(board.id)?.trouble).toContainEqual({
            level: 'danger',
            pin: 'GPIO4',
            tag: '5 V!',
        });
        expect(bench.fixes[0].fix).toMatch(
            /10 kΩ from what drives it to pin GPIO4, and 22 kΩ from pin GPIO4 to GND -- about 3\.44 V/,
        );
    });

    it('can’t drive a pin that only reads, which has no pull-up either', () => {
        const board = esp();
        const { light, items } = led(board, 'GPIO34', '220');
        const set = runBench(items, still([['U1.GPIO34', 3.3]]));

        expect(set.parts.get(light.id)?.current ?? 0).toBeLessThan(1e-6);
        expect(set.warnings).toEqual([
            "U1 pin GPIO34 only reads: it can't drive anything, so what is on it gets nothing.",
        ]);

        const button = part('bb_button', 800, 400, 'S1');
        const pulled = runBench(
            [
                board,
                button,
                wire(board, 'GPIO35', button, '1'),
                wire(button, '2', board, 'GND'),
            ],
            still([['U1.GPIO35', 'pullup']]),
        );
        expect(pulled.parts.get(board.id)?.trouble).toEqual(
            expect.arrayContaining([
                { level: 'caution', pin: 'GPIO35', tag: 'No pull-up' },
            ]),
        );
    });

    it('won’t start with GPIO12 held HIGH', () => {
        const board = esp();
        const r1 = part('bb_resistor', 800, 0, 'R1\n10k');
        const bench = runBench(
            [
                board,
                r1,
                wire(board, '3V3', r1, '1'),
                wire(r1, '2', board, 'GPIO12'),
            ],
            still(),
        );

        expect(bench.warnings).toEqual([
            expect.stringMatching(
                /^U1 pin GPIO12 is held HIGH: .* it won't boot/,
            ),
        ]);
    });

    it('reads HIGH from 2.5 V and LOW below 0.8 V, and numbers a pin as a sketch does', () => {
        const board = esp();
        const top = part('bb_resistor', 800, 0, 'R1\n10k');
        const bottom = part('bb_resistor', 800, 200, 'R2\n10k');
        const middle = runBench(
            [
                board,
                top,
                bottom,
                wire(board, '3V3', top, '1'),
                wire(top, '2', bottom, '1'),
                wire(bottom, '2', board, 'GND'),
                wire(top, '2', board, 'GPIO5'),
            ],
            still(),
        );
        expect(middle.warnings).toEqual([
            'U1 pin GPIO5 is at 1.65 V: an input reads HIGH from 2.5 V and LOW below 800 mV, and in between may read either.',
        ]);

        const button = part('bb_button', 800, 400, 'S1');
        const floating = runBench(
            [
                board,
                button,
                wire(board, 'GPIO4', button, '1'),
                wire(button, '2', board, 'GND'),
            ],
            still(),
        );
        expect(floating.fixes[0].fix).toMatch(
            /^In the sketch, pinMode\(4, INPUT_PULLUP\)/,
        );
    });

    it('holds a pin to 40 mA, and its 3V3 rail to what its regulator gives', () => {
        const board = esp();
        const { items } = led(board, 'GPIO4', '10');
        const bench = runBench(items, still([['U1.GPIO4', 3.3]]));

        expect(bench.breaks).toContainEqual({
            item: board.id,
            name: 'U1',
            what: 'GPIO4',
        });
        expect(bench.warnings).toContainEqual(
            expect.stringMatching(
                /a pin gives 20 mA safely and 40 mA at the most/,
            ),
        );

        const load = part('bb_resistor', 800, 0, 'R1\n10 5W');
        const rail = runBench(
            [
                board,
                load,
                wire(board, '3V3', load, '1'),
                wire(load, '2', board, 'GND'),
            ],
            still(),
        );
        expect(rail.warnings).toEqual([
            expect.stringMatching(
                /^U1's 3V3 pin is asked for 32\d mA: its regulator gives about 1 A/,
            ),
        ]);
    });

    it('is the breadboard part a drawn ESP32 is built as', () => {
        expect(builtAs(symbolOf('esp32')!, '')).toBe('bb_esp32');
    });
});
