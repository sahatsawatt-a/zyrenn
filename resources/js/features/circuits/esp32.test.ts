import { describe, expect, it } from 'vitest';
import { symbolOf } from '@/features/boards/circuit/symbols';
import type { Item } from '@/features/boards/model/items';
import { builtAs, textOnBreadboard } from './fromDiagram';
import { runBench } from './simulate';
import { part, still, wire } from './testBench';
import { diagramText } from './toDiagram';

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

    it('reads a DHT22 on its 3V3, warned of while DATA has no pull-up', () => {
        const source = (pullUp: boolean) =>
            [
                'U1: esp32',
                'S1: dht22',
                ...(pullUp ? ['R1: 10k'] : []),
                'U1.3V3 -- S1.VCC',
                'S1.DATA -- U1.GPIO4',
                'S1.GND -- U1.GND',
                ...(pullUp ? ['S1.VCC -- R1 -- S1.DATA'] : []),
            ].join('\n');
        const bare = textOnBreadboard(source(false));
        const pulled = textOnBreadboard(source(true));

        if (bare.error !== undefined || pulled.error !== undefined) {
            throw new Error(bare.error ?? pulled.error);
        }

        // Built as the DHT22 on the breadboard, nothing left out
        expect(bare.left).toEqual([]);
        expect(
            bare.items.filter((item) => item.symbol === 'bb_dht22'),
        ).toHaveLength(1);

        const without = runBench(bare.items, still());
        expect(without.warnings).toEqual([
            "S1's DATA has nothing pulling it up: the sensor only pulls the line down, so it is never read.",
        ]);

        // Pulled up: DATA sits at 3.3 V, and its third leg alone is no slip
        const sensor = pulled.items.find((item) => item.symbol === 'bb_dht22')!;
        const bench = runBench(pulled.items, still());
        expect(bench.warnings).toEqual([]);
        expect(bench.pins[0]).toEqual(
            expect.objectContaining({ pin: 'GPIO4', volts: null }),
        );
        expect(bench.pins[0].level).toBeCloseTo(3.3, 1);
        expect(bench.parts.get(sensor.id)?.voltage).toBeCloseTo(3.3, 1);
        expect(bench.parts.get(sensor.id)?.current).toBeCloseTo(0.001, 4);
        expect(diagramText(pulled.items)).toMatch(/: dht22\b/);
    });

    /** Built from circuit text, nothing left out. */
    const fromText = (source: string) => {
        const built = textOnBreadboard(source);

        if (built.error !== undefined) {
            throw new Error(built.error);
        }

        expect(built.left).toEqual([]);

        return built.items;
    };
    const itemOf = (items: Item[], symbol: string) =>
        items.find((item) => item.symbol === symbol)!;

    it('reads a soil sensor on a pin that reads volts: about 2.8 V dry, 1.2 V in water', () => {
        const items = fromText(`U1: esp32
S1: soil
U1.3V3 -- S1.VCC
S1.GND -- U1.GND
S1.AOUT -- U1.GPIO34`);
        const sensor = itemOf(items, 'bb_soil');
        const at = (wet: number) => {
            const state = still();
            state.knobs.set(sensor.id, wet);

            return runBench(items, state);
        };

        expect(at(0).pins[0]).toEqual(
            expect.objectContaining({ pin: 'GPIO34', volts: null }),
        );
        expect(at(0).pins[0].level).toBeCloseTo(2.8, 1);
        expect(at(1).pins[0].level).toBeCloseTo(1.2, 1);
        expect(at(0.5).warnings).toEqual([]);
        expect(at(0.5).parts.get(sensor.id)?.current).toBeCloseTo(0.0049, 3);
        expect(diagramText(items)).toMatch(/: soil_moisture\b/);
    });

    it('switches a pump on its own battery through a relay: on while IN is LOW', () => {
        const items = fromText(`U1: esp32
K1: relay_module
M1: motor pump
B1: battery 6V
U1.VIN -- K1.VCC
K1.GND -- U1.GND
U1.GPIO26 -- K1.IN
B1.+ -- K1.COM
K1.NO -- M1.1
M1.2 -- B1.-`);
        const relay = itemOf(items, 'bb_relay');
        const pump = itemOf(items, 'bb_pump');
        const low = runBench(items, still([['U1.GPIO26', 0]]));
        const high = runBench(items, still([['U1.GPIO26', 3.3]]));
        const alone = runBench(items, still());

        expect(low.parts.get(relay.id)?.state).toBe('on');
        expect(low.parts.get(pump.id)?.speed).toBeGreaterThan(0.5);
        // Its coil's 70 mA from VIN, and a few mA from the pin
        expect(low.parts.get(relay.id)?.current).toBeGreaterThan(0.07);
        expect(low.pins[0].current).toBeLessThan(0.003);
        expect(low.warnings).toEqual([]);

        // 3.3 V HIGH is off, as is IN joined to nothing
        expect(high.parts.get(relay.id)?.state).toBe('off');
        expect(high.parts.get(pump.id)?.speed ?? 0).toBeCloseTo(0, 6);
        expect(alone.parts.get(relay.id)?.state).toBe('off');
        expect(diagramText(items)).toMatch(/: motor pump\b/);
        expect(diagramText(items)).toMatch(/: relay_module\b/);
    });

    it('says a 5 V relay on its 3V3 won’t pull in', () => {
        const items = fromText(`U1: esp32
K1: relay_module
U1.3V3 -- K1.VCC
K1.GND -- U1.GND
U1.GPIO26 -- K1.IN`);
        const bench = runBench(items, still([['U1.GPIO26', 0]]));

        expect(bench.parts.get(itemOf(items, 'bb_relay').id)?.state).toBe(
            'off',
        );
        expect(bench.warnings).toContainEqual(
            expect.stringMatching(
                /^K1 gets only 3\.3 V: it needs at least 4 V/,
            ),
        );
    });

    it('says an HC-SR04’s ECHO straight into a pin harms it, and not through a divider', () => {
        const wired = (divider: boolean) =>
            fromText(
                [
                    'U1: esp32',
                    'S1: hcsr04',
                    ...(divider ? ['R1: 1k', 'R2: 2k'] : []),
                    'U1.VIN -- S1.VCC',
                    'S1.GND -- U1.GND',
                    'U1.GPIO5 -- S1.TRIG',
                    divider
                        ? 'S1.ECHO -- R1 -- U1.GPIO18 -- R2 -- U1.GND'
                        : 'S1.ECHO -- U1.GPIO18',
                ].join('\n'),
            );
        const straight = runBench(wired(false), still());

        expect(straight.warnings).toContainEqual(
            expect.stringMatching(
                /^S1's ECHO answers at 5 V, straight into U1 pin GPIO18: a 3\.3 V board's pins take 3\.6 V at most/,
            ),
        );
        expect(straight.fixes.map((fix) => fix.fix)).toContainEqual(
            expect.stringMatching(
                /1 kΩ from S1's ECHO to pin GPIO18, and 2 kΩ/,
            ),
        );
        expect(runBench(wired(true), still()).warnings).toEqual([]);
    });

    it('reads a DHT22 module with its own pull-up, nothing to warn of', () => {
        const items = fromText(`U1: esp32
S1: dht22 module
U1.3V3 -- S1.VCC
S1.DATA -- U1.GPIO4
S1.GND -- U1.GND`);
        const bench = runBench(items, still());

        expect(itemOf(items, 'bb_dht22_module')).toBeDefined();
        expect(bench.warnings).toEqual([]);
        expect(bench.pins[0].level).toBeCloseTo(3.3, 1);
        expect(diagramText(items)).toMatch(/: dht22 module\b/);
    });

    it('gives a pot from its 3V3 to GND, and its pin reads the wiper’s share', () => {
        const board = esp();
        const pot = part('bb_pot', 800, 0, 'RV1\n10k');
        const items = [
            board,
            pot,
            wire(board, '3V3', pot, '1'),
            wire(pot, '2', board, 'GND'),
            wire(pot, 'w', board, 'GPIO35'),
        ];
        const state = still();
        state.knobs.set(pot.id, 0.25);
        const bench = runBench(items, state);

        // 3.3 V from end to end; turned a quarter, three quarters of it on
        // the wiper, and the pin -- an input, driving nothing -- reads that
        expect(bench.parts.get(pot.id)?.voltage).toBeCloseTo(3.3, 1);
        expect(bench.parts.get(pot.id)?.current).toBeCloseTo(3.3 / 10000, 5);
        expect(bench.parts.get(pot.id)?.wiper).toBeCloseTo(3.3 * 0.75, 1);
        expect(bench.pins).toEqual([
            expect.objectContaining({ pin: 'GPIO35', volts: null }),
        ]);
        expect(bench.pins[0].level).toBeCloseTo(3.3 * 0.75, 1);
        expect(bench.warnings).toEqual([]);
    });
});
