import { describe, expect, it } from 'vitest';
import {
    attachmentsOf,
    connectorHops,
    hopsOnTop,
    jumperLook,
} from '@/features/boards/model/connectors';
import { makeItem } from '@/features/boards/model/items';
import type { Item } from '@/features/boards/model/items';
import { connectorRoutes } from '@/features/boards/model/routing';
import { readCircuit } from '@/features/boards/circuit/netlist';
import { bandsOf, BAND_COLOURS, GOLD, ohmsOf } from './bands';

const part = (symbol: string, x = 0, y = 0, text = ''): Item => ({
    ...makeItem('symbol', x, y, { symbol }),
    text,
});

const wire = (from: Item, fromPin: string, to: Item, toPin: string): Item => ({
    ...makeItem('arrow', 0, 0),
    from: { item: from.id, pin: fromPin, side: null, x: 0, y: 0 },
    to: { item: to.id, pin: toPin, side: null, x: 0, y: 0 },
});

/** A circuit's nets as sorted lists of "part.pin". */
const joined = (nets: { pins: { part: string; pin: string }[] }[]) =>
    nets
        .map((net) =>
            net.pins
                .map((pin) => `${pin.part}.${pin.pin}`)
                .sort()
                .join(' '),
        )
        .sort();

// Hole a5 of a half breadboard at 0, 0 is at 120, 100; each column is 20
// along, each row 20 down, f to j below the trench from 220
describe('a circuit built on a breadboard', () => {
    it('joins legs put on the holes of one strip, and wires from a battery', () => {
        const board = part('bb_half', 0, 0, 'Breadboard (half)');
        // From a5 to a9
        const resistor = part('bb_resistor', 120, 80, 'R1\n220');
        // Anode on b9, cathode on b10
        const led = part('bb_led', 180, 60, 'D1\nred');
        const battery = part('bb_battery_2aa', -300, 0, 'BT1\n3V');

        const reading = readCircuit([
            board,
            resistor,
            led,
            battery,
            wire(battery, '+', board, 'e5'),
            wire(battery, '-', board, 'e10'),
        ]);

        expect(joined(reading.nets)).toEqual(
            ['BT1.+ R1.1', 'D1.a R1.2', 'BT1.- D1.k'].sort(),
        );
        expect(reading.problems).toEqual([]);
        // The breadboard is the wiring, not a part
        expect(reading.parts.map((each) => each.name).sort()).toEqual([
            'BT1',
            'D1',
            'R1',
        ]);
    });

    it('keeps the two halves apart across the trench, and joins a rail end to end', () => {
        const board = part('bb_half', 0, 0, 'Breadboard (half)');
        // A resistor stood across the trench, e5 down to f5, isn't shorted...
        const across = part('bb_resistor', 120, 180, 'R1\n1k');
        across.rotation = 90;
        // ...one lying in one strip is
        const shorted = part('bb_resistor', 0, 0, 'R2\n1k');

        const reading = readCircuit([
            board,
            { ...across, x: 140, y: 180 },
            { ...shorted, x: 400, y: 80 },
            wire(shorted, '1', board, 'tp1'),
            wire(shorted, '2', board, 'tp29'),
        ]);

        expect(reading.problems).not.toContain(
            'R1 is shorted: both its pins are on one net.',
        );
        expect(reading.problems).toContain(
            'R2 is shorted: both its pins are on one net.',
        );
    });

    it("joins an Uno's grounds inside it", () => {
        const board = part('bb_uno', 0, 0, 'U1\nArduino Uno');
        const resistor = part('bb_resistor', 800, 0, 'R1\n220');

        const reading = readCircuit([
            board,
            resistor,
            wire(board, 'D9', resistor, '1'),
            wire(resistor, '2', board, 'GND3'),
        ]);
        const ground = reading.nets.find((net) =>
            net.pins.some((pin) => pin.part === 'R1' && pin.pin === '2'),
        );

        expect(ground?.pins.map((pin) => pin.pin).sort()).toEqual(
            ['2', 'GND1', 'GND2', 'GND3'].sort(),
        );
        expect(reading.problems).toEqual([]);
    });
});

// A jumper laid the way one drawn on a board is
const jumper = (
    from: Item,
    fromPin: string,
    to: Item,
    toPin: string,
): Item => ({
    ...wire(from, fromPin, to, toPin),
    ...jumperLook([], new Map()),
});

const routed = (items: Item[]) =>
    connectorRoutes(
        items,
        new Map(items.map((item) => [item.id, item])),
        attachmentsOf(items),
    );

describe('jumpers on a breadboard', () => {
    it('go round a hole another jumper is plugged into', () => {
        const board = part('bb_half', 0, 0, 'Breadboard (half)');
        // Plugged into b8, at 180, 120
        const plugged = jumper(board, 'tp20', board, 'b8');
        // Along row b, from b3 to b14 -- straight on would run over b8
        const along = jumper(board, 'b3', board, 'b14');
        const points = routed([board, plugged, along]).get(along.id)!.points;
        const runs = points
            .slice(0, -2)
            .flatMap((_, at) =>
                at % 2
                    ? []
                    : [
                          [
                              points[at],
                              points[at + 1],
                              points[at + 2],
                              points[at + 3],
                          ],
                      ],
            );

        expect(points.length).toBeGreaterThan(4);

        // No run of it passes nearer b8's middle than half a pitch
        for (const [x1, y1, x2, y2] of runs) {
            const near =
                x1 === x2
                    ? Math.abs(x1 - 180) < 10 &&
                      Math.min(y1, y2) < 130 &&
                      Math.max(y1, y2) > 110
                    : Math.abs(y1 - 120) < 10 &&
                      Math.min(x1, x2) < 190 &&
                      Math.max(x1, x2) > 170;

            expect(near).toBe(false);
        }
    });

    it('hop over one another where they cross', () => {
        const board = part('bb_half', 0, 0, 'Breadboard (half)');
        // Along row c at y 140, and down column 10 at x 220 from the + rail
        // to d10 -- a pitch past the crossing, as close as jumpers come
        const across = jumper(board, 'c3', board, 'c14');
        const down = jumper(board, 'tp10', board, 'd10');
        const items = [board, across, down];
        const routes = routed(items);
        const hops = connectorHops(
            items,
            (item) => routes.get(item.id)?.points ?? [],
        );

        // The one lying across hops the one standing up
        expect(hops.has(down.id)).toBe(false);
        expect(
            [...(hops.get(across.id)?.values() ?? [])]
                .flat()
                .some((at) => Math.abs(at.x - 220) < 13),
        ).toBe(true);

        // ...and is drawn over it, though it was laid first
        expect(hopsOnTop(items, hops).map((item) => item.id)).toEqual([
            board.id,
            down.id,
            across.id,
        ]);
    });
});

describe("a resistor's bands", () => {
    it('read its value as a real one is read', () => {
        expect(ohmsOf('220')).toBe(220);
        expect(ohmsOf('4k7')).toBe(4700);
        expect(ohmsOf('10 kΩ')).toBe(10000);
        expect(bandsOf(220)).toEqual([
            BAND_COLOURS[2],
            BAND_COLOURS[2],
            BAND_COLOURS[1],
            GOLD,
        ]);
        expect(bandsOf(10000)).toEqual([
            BAND_COLOURS[1],
            BAND_COLOURS[0],
            BAND_COLOURS[3],
            GOLD,
        ]);
        expect(bandsOf(4.7)).toEqual([
            BAND_COLOURS[4],
            BAND_COLOURS[7],
            GOLD,
            GOLD,
        ]);
    });
});

// The server knows these parts by the same list (App\Support\Board\Symbols),
// kept beside them as parts.json: what each is called, its size and its pins.
// WRITE_PARTS=1 writes it out again after a part is changed
describe('the list the server reads', () => {
    it('is the parts as they are drawn here', async () => {
        const { BREADBOARD_PARTS } = await import('./parts');
        const listed = BREADBOARD_PARTS.map(({ art: _art, ...each }) => each);
        const env = (
            globalThis as { process?: { env: Record<string, string> } }
        ).process?.env;

        if (env?.WRITE_PARTS) {
            // Node's own, which the app's types don't know: only ever run here
            const fs = (await import(/* @vite-ignore */ `node:${'fs'}`)) as {
                writeFileSync: (path: URL, text: string) => void;
            };
            fs.writeFileSync(
                new URL('./parts.json', import.meta.url),
                `${JSON.stringify(listed, null, 1)}\n`,
            );
        }

        const { default: saved } = await import('./parts.json');

        expect(saved).toEqual(JSON.parse(JSON.stringify(listed)));
    });
});

describe('a breadboard, run', () => {
    const still = (pins: [string, number | null][] = []) => ({
        pins: new Map(pins),
        pressed: new Set<string>(),
        knobs: new Map<string, number>(),
    });

    it('lights an LED from a battery, through its resistor', async () => {
        const { runBench } = await import('./simulate');
        const board = part('bb_half', 0, 0, 'Breadboard (half)');
        const resistor = part('bb_resistor', 120, 80, 'R1\n220');
        const led = part('bb_led', 180, 60, 'D1\nred');
        const battery = part('bb_battery_2aa', -300, 0, 'BT1\n3V');
        const bench = runBench(
            [
                board,
                resistor,
                led,
                battery,
                wire(battery, '+', board, 'e5'),
                wire(battery, '-', board, 'e10'),
            ],
            still(),
        );

        expect(bench.ok).toBe(true);
        // (3 - 1.8) / 220 is about 5.5 mA
        expect(bench.parts.get(led.id)?.current).toBeCloseTo(0.00545, 4);
        expect(bench.parts.get(led.id)?.glow).toBeGreaterThan(0.3);
        expect(bench.warnings).toEqual([]);
    });

    it('lights an LED from a pin set HIGH, and not while it is LOW', async () => {
        const { runBench } = await import('./simulate');
        const uno = part('bb_uno', 0, 0, 'U1\nArduino Uno');
        const resistor = part('bb_resistor', 800, 0, 'R1\n220');
        const led = part('bb_led', 1000, 0, 'D1\nred');
        const items = [
            uno,
            resistor,
            led,
            wire(uno, 'D9', resistor, '1'),
            wire(resistor, '2', led, 'a'),
            wire(led, 'k', uno, 'GND1'),
        ];

        const high = runBench(items, still([['U1.D9', 5]]));
        // (5 - 1.8) / (220 + 25) is about 13 mA
        expect(high.parts.get(led.id)?.current).toBeCloseTo(0.0131, 3);
        expect(high.pins).toEqual([
            expect.objectContaining({ pin: 'D9', volts: 5 }),
        ]);
        expect(high.warnings).toEqual([]);

        const low = runBench(items, still([['U1.D9', 0]]));
        expect(low.parts.get(led.id)?.glow ?? 0).toBe(0);
    });

    it('warns of a motor straight on a pin', async () => {
        const { runBench } = await import('./simulate');
        const uno = part('bb_uno', 0, 0, 'U1\nArduino Uno');
        const motor = part('bb_motor', 800, 0, 'M1\n15');
        const bench = runBench(
            [
                uno,
                motor,
                wire(uno, 'D9', motor, '1'),
                wire(motor, '2', uno, 'GND1'),
            ],
            still([['U1.D9', 5]]),
        );

        expect(bench.warnings.join(' ')).toContain(
            'U1 pin D9 is asked for 125 mA',
        );
        // ...and marked on the Uno's D9 itself, for the board to show there,
        // with the board resetting -- so the motor, as on a real one, stands
        expect(bench.parts.get(uno.id)?.trouble).toEqual([
            { level: 'danger', pin: 'D9', tag: '125 mA!' },
            { level: 'danger', pin: 'RESET', tag: 'Resetting' },
        ]);
        expect(bench.parts.get(motor.id)?.speed ?? 0).toBe(0);
    });

    it('turns a motor through a TIP120, the pin asked for only a little', async () => {
        const { runBench } = await import('./simulate');
        const uno = part('bb_uno', 0, 0, 'U1\nArduino Uno');
        const r1 = part('bb_resistor', 800, 0, 'R1\n1k');
        const q1 = part('bb_tip120', 1000, 0, 'Q1\nTIP120');
        const motor = part('bb_motor', 1200, 0, 'M1\n15');
        const battery = part('bb_battery_4aa', 1400, 0, 'BT1\n6V');
        const items = [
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
        ];

        const on = runBench(items, still([['U1.D9', 5]]));
        expect(on.ok).toBe(true);
        expect(on.parts.get(q1.id)?.state).toBe('on');
        expect(on.parts.get(motor.id)?.speed).toBeGreaterThan(1.5);
        // (5 - 1.4) / 1025 is about 3.5 mA from the pin
        expect(on.pins[0].current).toBeCloseTo(0.0035, 3);
        expect(on.warnings).toEqual([]);

        const off = runBench(items, still([['U1.D9', 0]]));
        expect(off.parts.get(q1.id)?.state).toBe('off');
        expect(Math.abs(off.parts.get(motor.id)?.speed ?? 0)).toBeLessThan(
            0.01,
        );

        // analogWrite: the pin switched on a share of the time, and the
        // motor as fast as that share of full speed -- not full speed from a
        // quarter of 5 V, as a transistor would take a steady 1.25 V
        const full = on.parts.get(motor.id)!.speed!;
        const quarter = runBench(items, still([['U1.D9', 5 * (64 / 255)]]));
        const most = runBench(items, still([['U1.D9', 5 * (192 / 255)]]));

        expect(quarter.parts.get(motor.id)?.speed).toBeCloseTo(full / 4, 1);
        expect(most.parts.get(motor.id)?.speed).toBeCloseTo((full * 3) / 4, 1);
    });

    it('says of a leg one row off that it is joined to nothing', async () => {
        const { runBench } = await import('./simulate');
        const board = part('bb_half', 0, 0, 'Breadboard (half)');
        // From a5 to a9, as before; but the LED's anode in column 12, not 9
        const resistor = part('bb_resistor', 120, 80, 'R1\n220');
        const led = part('bb_led', 240, 60, 'D1\nred');
        const battery = part('bb_battery_2aa', -300, 0, 'BT1\n3V');
        const items = [
            board,
            resistor,
            led,
            battery,
            wire(battery, '+', board, 'e5'),
            wire(battery, '-', board, 'e13'),
        ];
        const bench = runBench(items, still([]));

        expect(bench.parts.get(led.id)?.trouble).toEqual([
            { level: 'caution', pin: 'a', tag: 'Joined to nothing' },
        ]);
        expect(bench.warnings.join(' ')).toContain(
            "D1's leg a is joined to nothing",
        );
        expect(bench.parts.get(led.id)?.glow ?? 0).toBe(0);

        // Put right -- the LED in the resistor's column, its cathode's
        // column wired back -- and nothing is said
        const right = runBench(
            [
                board,
                resistor,
                { ...led, x: 180 },
                battery,
                wire(battery, '+', board, 'e5'),
                wire(battery, '-', board, 'e10'),
            ],
            still([]),
        );

        expect(right.warnings.join(' ')).not.toContain('joined to nothing');
    });
});
