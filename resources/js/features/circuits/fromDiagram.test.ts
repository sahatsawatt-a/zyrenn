import { describe, expect, it } from 'vitest';
import { layOut } from '@/features/boards/circuit/layout';
import { readCircuit } from '@/features/boards/circuit/netlist';
import { parseCircuit } from '@/features/boards/circuit/parse';
import { pinsOf, symbolOf } from '@/features/boards/circuit/symbols';
import { attachmentsOf } from '@/features/boards/model/connectors';
import { isConnector } from '@/features/boards/model/items';
import type { Item } from '@/features/boards/model/items';
import { connectorRoutes } from '@/features/boards/model/routing';
import { drawingOnBreadboard, textOnBreadboard } from './fromDiagram';
import { runBench } from './simulate';
import { diagramText } from './toDiagram';

/** Built from text; the test fails here when it could not be. */
const built = (source: string) => {
    const answer = textOnBreadboard(source);

    if (answer.error !== undefined) {
        throw new Error(answer.error);
    }

    return answer;
};

/**
 * Whether the breadboard joins the same pins as the diagram: every net's
 * pins on one net of the breadboard's, and no two nets on the same one. An
 * Uno's GND is its GND3 there.
 */
const sameCircuit = (source: string, items: Item[]) => {
    const parsed = parseCircuit(source);

    if (!parsed.ok) {
        throw new Error(parsed.error);
    }

    const reading = readCircuit(items);
    const netOf = new Map<string, number>();

    reading.nets.forEach((net, at) =>
        net.pins.forEach((pin) => netOf.set(`${pin.part}.${pin.pin}`, at)),
    );

    const found = parsed.circuit.nets.map((net) => [
        ...new Set(
            net.pins.map((pin) =>
                netOf.get(
                    `${pin.part}.${pin.pin === 'GND' ? 'GND3' : pin.pin}`,
                ),
            ),
        ),
    ]);

    return {
        // Each net is one net on the breadboard...
        whole: found.every((ids) => ids.length === 1 && ids[0] !== undefined),
        // ...and none of them is another's
        apart: new Set(found.map((ids) => ids[0])).size === found.length,
        found,
    };
};

/** A circuit's nets as sorted lists of "part.pin", names aside. */
const joins = (source: string) => {
    const parsed = parseCircuit(source);

    if (!parsed.ok) {
        throw new Error(parsed.error);
    }

    return parsed.circuit.nets
        .map((net) =>
            net.pins
                .map((pin) => `${pin.part}.${pin.pin}`)
                .sort()
                .join(' '),
        )
        .filter((net) => net.includes(' '))
        .sort();
};

const BLINK = `U1: arduino uno
R1: 220
D1: led red
U1.D9 -- R1 -- D1 -- U1.GND`;

describe('a diagram built on a breadboard', () => {
    it('lights an LED from a battery, as drawn', () => {
        const source = `V1: battery 9V
R1: 330
D1: led red
V1.+ -- R1 -- D1 -- V1.-`;
        const { items, left } = built(source);

        expect(left).toEqual([]);
        expect(sameCircuit(source, items)).toMatchObject({
            whole: true,
            apart: true,
        });
        // A 9 V battery, and the LED lit through the resistor
        expect(items.map((item) => item.symbol)).toContain('bb_battery_9v');

        const bench = runBench(items, {
            pins: new Map(),
            pressed: new Set(),
            knobs: new Map(),
        });

        expect(bench.ok).toBe(true);
        expect(bench.parts.get('d1')?.glow ?? 0).toBeGreaterThan(0.5);
        expect(bench.warnings).toEqual([]);
    });

    it('takes a battery called by its code, CR2032, as a coin cell: 3 V, not 2032', () => {
        const source = `V1: battery CR2032
R1: 100
D1: led red
V1.+ -- R1 -- D1 -- V1.-`;
        const { items, left } = built(source);

        expect(left).toEqual([]);
        expect(items.map((item) => item.symbol)).toContain('bb_battery_cr2032');

        const bench = runBench(items, {
            pins: new Map(),
            pressed: new Set(),
            knobs: new Map(),
        });

        expect(bench.ok).toBe(true);
        expect(bench.parts.get('d1')?.glow ?? 0).toBeGreaterThan(0.2);
    });

    it('holds each part to what its record says it is rated for', () => {
        const still = {
            pins: new Map(),
            pressed: new Set<string>(),
            knobs: new Map(),
        };
        // A quarter-watt resistor straight across 9 V: 783 mW, hot (9 V sags
        // across the battery's own 1.7 Ω)
        const hot = runBench(
            built(`V1: battery 9V
R1: 100
V1.+ -- R1 -- V1.-`).items,
            still,
        );
        // A coin cell asked for 26 mA (its own 15 Ω in line): past the most it
        // gives at all
        const drained = runBench(
            built(`V1: battery CR2032
R1: 100
V1.+ -- R1 -- V1.-`).items,
            still,
        );

        expect(hot.warnings).toContain(
            'R1 turns 783 mW to heat: more than the 250 mW it is rated for, so it runs hot. A part rated for more, or less current through it, keeps it cool.',
        );
        expect(hot.parts.get('r1')?.trouble?.[0].level).toBe('caution');
        expect(drained.warnings).toContain(
            'V1 is asked for 26.1 mA: more than the 15 mA it is made to give at all. Its voltage sags and it runs flat soon.',
        );
        expect(drained.parts.get('v1')?.trouble?.[0].level).toBe('danger');

        // A resistor said to be a 1 W one is held to that
        const big = runBench(
            built(`V1: battery 9V
R1: 100 1W
V1.+ -- R1 -- V1.-`).items,
            still,
        );

        expect(big.warnings).toEqual([]);

        // A blue LED takes about 3 V before it lets any through: a 3 V coin
        // cell lights none, and that is said rather than a loop left open
        const blue = runBench(
            built(`V1: battery CR2032
R1: 100
D1: led blue
V1.+ -- R1 -- D1 -- V1.-`).items,
            still,
        );

        expect(blue.warnings).toEqual([
            'Nothing flows from V1: its 3 V is no more than D1, a blue LED, takes (about 3 V) before it lets any through. Give it a battery of more volts.',
        ]);
    });

    it('builds capacitors as they look, and says an electrolytic put in backwards', () => {
        const still = {
            pins: new Map(),
            pressed: new Set<string>(),
            knobs: new Map(),
        };
        const right = built(`V1: battery 9V
C1: 100nF
C2: capacitor_polarized 100uF
V1.+ -- C1 -- V1.-
V1.+ -- C2.+
C2.- -- V1.-`);
        const wrong = built(`V1: battery 9V
C2: capacitor_polarized 100uF
V1.- -- C2.+
C2.- -- V1.+`);

        expect(right.left).toEqual([]);
        expect(right.items.map((item) => item.symbol)).toEqual(
            expect.arrayContaining([
                'bb_capacitor_ceramic',
                'bb_capacitor_electrolytic',
            ]),
        );
        expect(runBench(right.items, still).warnings).toEqual([]);
        expect(runBench(wrong.items, still).warnings).toEqual([
            expect.stringContaining('C2 is in backwards'),
        ]);
    });

    it('shares a strip between legs that are joined, as a person would', () => {
        const { items } = built(BLINK);
        const wires = items.filter((item) => item.kind === 'arrow');

        expect(sameCircuit(BLINK, items)).toMatchObject({
            whole: true,
            apart: true,
        });
        // R1 to D1 needs no wire: the LED's anode is in the resistor's strip.
        // D9 to R1, and D1 to ground along the rail
        expect(wires.length).toBeLessThanOrEqual(3);
    });

    it('wires an Uno pin, its ground rail and a button', () => {
        const source = `U1: arduino uno
S1: button
R1: 220
D1: led
U1.D2 -- S1 -- gnd
U1.D9 -- R1 -- D1 -- gnd
U1.GND -- gnd`;
        const { items } = built(source);

        expect(sameCircuit(source, items)).toMatchObject({
            whole: true,
            apart: true,
        });

        // The ground runs along the top's - rail
        const rails = items
            .filter((item) => item.kind === 'arrow')
            .flatMap((item) => [item.from?.pin, item.to?.pin])
            .filter((pin) => /^tn\d+$/.test(pin ?? ''));

        expect(rails.length).toBeGreaterThanOrEqual(2);
    });

    it('takes a full breadboard for more than a half one holds', () => {
        const lines = ['U1: arduino uno'];

        for (let i = 1; i <= 8; i++) {
            lines.push(
                `R${i}: 220`,
                `D${i}: led`,
                `U1.D${i + 1} -- R${i} -- D${i} -- gnd`,
            );
        }

        lines.push('U1.GND -- gnd');

        const source = lines.join('\n');
        const { items } = built(source);

        expect(sameCircuit(source, items)).toMatchObject({
            whole: true,
            apart: true,
        });
    });

    it('says which parts have nothing to stand for them', () => {
        const { left } = built(`V1: battery 9V
R1: 1k
I1: isource 10mA
V1.+ -- R1 -- I1 -- V1.-`);

        expect(left).toEqual(['I1']);
    });

    it('builds a circuit drawn on a board, as it is drawn there', () => {
        const parsed = parseCircuit(BLINK);

        if (!parsed.ok) {
            throw new Error(parsed.error);
        }

        // The schematic a board draws of it: symbols and wires
        const drawing = drawingOnBreadboard(layOut(parsed.circuit));

        expect(drawing?.left).toEqual([]);
        expect(sameCircuit(BLINK, drawing!.items)).toMatchObject({
            whole: true,
            apart: true,
        });
    });

    it('lays a breadboard circuit out again, joined as it was', () => {
        const once = built(BLINK).items;
        const again = drawingOnBreadboard(once);

        expect(again?.left).toEqual([]);
        expect(sameCircuit(BLINK, again!.items)).toMatchObject({
            whole: true,
            apart: true,
        });
    });
});

describe('a breadboard read back as a diagram', () => {
    it.each([
        [
            'an LED from a battery',
            'V1: battery 9V\nR1: 330\nD1: led red\nV1 -- R1 -- D1 -- V1',
        ],
        ['a blink on an Uno', BLINK],
        [
            'a motor switched by a TIP120, with a button',
            'U1: arduino uno\nS1: button\nR1: 1k\nQ1: npn TIP120\nM1: motor\nD1: diode 1N4001\nB1: battery 6V\nU1.D2 -- S1 -- gnd\nU1.D9 -- R1 -- Q1.b\nQ1.c -- M1.2\nM1.1 -- B1.+\nD1.a -- Q1.c\nD1.k -- B1.+\nQ1.e -- gnd\nB1.- -- gnd\nU1.GND -- gnd',
        ],
    ])(
        'joins the same pins as the diagram it was built from: %s',
        (_, source) => {
            const back = diagramText(built(source).items);

            expect(joins(back)).toEqual(joins(source));
            // ...each part as its symbol again, not as it looks
            expect(back).not.toMatch(/bb_/);
        },
    );
});

describe('a sensor and its pull-up on an ESP32', () => {
    const SENSORS = `U1: esp32
RV1: pot 10k
M1: servo
S1: dht22
R1: 10k
U1.3V3 -- RV1.1
RV1.2 -- U1.GND
RV1.w -- U1.GPIO35
U1.VIN -- M1.VCC
M1.GND -- U1.GND
M1.SIG -- U1.GPIO13
U1.3V3 -- S1.VCC
S1.DATA -- U1.GPIO4
S1.GND -- U1.GND
S1.VCC -- R1 -- S1.DATA`;

    it('puts the pull-up beside the sensor, a leg in its DATA strip, the board joined as drawn', () => {
        const { items } = built(SENSORS);
        const leg = (id: string, pin: string) =>
            pinsOf(items.find((item) => item.id === id)!).find(
                (each) => each.name === pin,
            )!;
        const legs = ['1', '2'].map((pin) => leg('r1', pin).x);

        expect(legs).toContain(leg('s1', 'DATA').x);
        // (its second GND is its first, joined inside the board)
        expect(
            joins(diagramText(items)).map((net) => net.replace(' U1.GND2', '')),
        ).toEqual(joins(SENSORS));
    });

    it('wires each strip to a rail hole near it, the board’s own wires at the near end', () => {
        const { items } = built(SENSORS);
        const board = items.find((item) => item.id === 'bb')!;
        const column = (pin: string) => Number(pin.slice(2) || pin.slice(1));
        const strip = /^[a-j]\d+$/;
        const rail = /^[tb][pn]\d+$/;

        for (const wire of items.filter((item) => item.kind === 'arrow')) {
            const ends = [wire.from!, wire.to!];

            if (ends.every((end) => end.item === board.id)) {
                const [hole, onRail] = [
                    ends.find((end) => strip.test(end.pin!)),
                    ends.find((end) => rail.test(end.pin!)),
                ];

                if (hole && onRail) {
                    expect(
                        Math.abs(
                            Number(hole.pin!.slice(1)) - column(onRail.pin!),
                        ),
                    ).toBeLessThanOrEqual(3);
                }
            } else if (ends.some((end) => end.item === 'u1')) {
                const into = ends.find((end) => end.item === board.id)?.pin;

                if (into && rail.test(into)) {
                    expect(column(into)).toBeLessThanOrEqual(2);
                }
            }
        }
    });
});

describe('a slide switch', () => {
    const SWITCHED = `V1: battery 9V
S1: switch
R1: 470
D1: led red
V1.+ -- S1 -- R1 -- D1 -- V1.-`;

    it('lights the LED only slid over, as the diagram is built on a breadboard', () => {
        const { items } = built(SWITCHED);
        const slider = items.find((item) => item.symbol === 'bb_switch')!;
        const glow = (on: boolean) =>
            runBench(
                items.map((item) =>
                    item.id === slider.id ? { ...item, on } : item,
                ),
                { pins: new Map(), pressed: new Set(), knobs: new Map() },
            ).parts.get('d1')?.glow ?? 0;

        expect(glow(false)).toBe(0);
        expect(glow(true)).toBeGreaterThan(0.5);
    });

    it("comes back as the diagram's switch", () => {
        const back = diagramText(built(SWITCHED).items);

        expect(back).toMatch(/S1: switch/);
        expect(parseCircuit(back).ok).toBe(true);
    });
});

describe('a supply drawn as a symbol', () => {
    it("is an Uno's 5V when there is an Uno, and said when there is nothing to give it", () => {
        const withUno = built(`U1: arduino uno
R1: 220
D1: led red
5V -- R1 -- D1 -- gnd
U1.GND -- gnd`);
        const bench = runBench(withUno.items, {
            pins: new Map(),
            pressed: new Set(),
            knobs: new Map(),
        });

        expect(withUno.unpowered).toEqual([]);
        expect(bench.parts.get('d1')?.glow ?? 0).toBeGreaterThan(0.5);

        const alone = built(`R1: 220
D1: led red
5V -- R1 -- D1 -- gnd`);

        expect(alone.unpowered).toEqual(['5V']);
    });
});

describe('a motor driver', () => {
    const DRIVEN = `U1: arduino uno
U2: l298n
M1: motor
B1: battery 6V
U1.D5 -- U2.IN1
U1.D6 -- U2.IN2
U1.D9 -- U2.ENA
U2.OUT1 -- M1.1
U2.OUT2 -- M1.2
B1.+ -- U2.12V
B1.- -- gnd
U2.GND -- gnd
U1.GND -- gnd`;

    it('turns its motor either way as IN1 and IN2 say, as fast as ENA lets it', () => {
        const { items, left } = built(DRIVEN);
        const run = (pins: [string, number][]) => {
            const bench = runBench(items, {
                pins: new Map(pins),
                pressed: new Set(),
                knobs: new Map(),
            });

            return {
                speed: bench.parts.get('m1')?.speed ?? 0,
                mode: bench.parts.get('u2')?.mode,
                warnings: bench.warnings,
            };
        };
        const forward = run([
            ['U1.D5', 5],
            ['U1.D6', 0],
            ['U1.D9', 5],
        ]);
        const backward = run([
            ['U1.D5', 0],
            ['U1.D6', 5],
            ['U1.D9', 5],
        ]);
        const stopped = run([
            ['U1.D5', 5],
            ['U1.D6', 0],
            ['U1.D9', 0],
        ]);
        const half = run([
            ['U1.D5', 5],
            ['U1.D6', 0],
            ['U1.D9', 2.5],
        ]);

        expect(left).toEqual([]);
        expect(forward).toMatchObject({ mode: 'forward', warnings: [] });
        expect(forward.speed).toBeGreaterThan(1);
        expect(backward.mode).toBe('backward');
        expect(backward.speed).toBeCloseTo(-forward.speed, 2);
        expect(stopped.mode).toBe('coasting');
        expect(Math.abs(stopped.speed)).toBeLessThan(0.01);
        expect(half.speed).toBeCloseTo(forward.speed / 2, 1);
    });

    it("comes back as the diagram's driver", () => {
        const back = diagramText(built(DRIVEN).items);

        expect(back).toMatch(/U2: l298n/);
        expect(parseCircuit(back).ok).toBe(true);
    });
});

describe('sensors and a servo on the bench', () => {
    const run = (
        items: Item[],
        extra: {
            pulses?: Map<string, number>;
            knobs?: Map<string, number>;
        } = {},
    ) =>
        runBench(items, {
            pins: new Map(),
            pressed: new Set(),
            knobs: extra.knobs ?? new Map(),
            pulses: extra.pulses,
        });

    it("turns a servo's arm to the angle its pulses say", () => {
        const { items } = built(`U1: arduino uno
M1: servo
U1.D9 -- M1.SIG
U1.5V -- M1.VCC
U1.GND -- M1.GND`);
        const angle = (pulse: number) =>
            run(items, { pulses: new Map([['U1.D9', pulse]]) }).parts.get('m1')
                ?.angle;

        expect(angle(1.47)).toBeCloseTo(90, -1);
        expect(angle(0.544)).toBe(0);
    });

    it("gives a motion sensor's OUT high to the pin it is wired to, while it sees motion", () => {
        const { items } = built(`U1: arduino uno
S1: pir
U1.5V -- S1.VCC
S1.OUT -- U1.D2
U1.GND -- S1.GND`);
        const reads = (on: boolean) =>
            run(
                items.map((item) =>
                    item.id === 's1' ? { ...item, on } : item,
                ),
            ).volts.get('U1.D2') ?? 0;

        expect(reads(false)).toBeLessThan(0.5);
        expect(reads(true)).toBeGreaterThan(4.5);
    });

    it('reads more on A0 the more light falls on a light sensor', () => {
        const { items } = built(`U1: arduino uno
R1: ldr
R2: 10k
U1.5V -- R1 -- U1.A0 -- R2 -- gnd
U1.GND -- gnd`);
        const a0 = (light: number) =>
            run(items, { knobs: new Map([['r1', light]]) }).volts.get(
                'U1.A0',
            ) ?? 0;

        expect(a0(0)).toBeLessThan(0.2);
        expect(a0(1)).toBeGreaterThan(4);
    });
});

/**
 * The wires drawn across a part they don't end on, as "wire/part": each
 * run of a wire's route against the part's box, a little inside its edge.
 */
const overParts = (items: Item[]) => {
    const byId = new Map(items.map((item) => [item.id, item]));
    const routes = connectorRoutes(items, byId, attachmentsOf(items));
    const parts = items.filter(
        (item) =>
            symbolOf(item.symbol)?.real &&
            symbolOf(item.symbol)?.role !== 'breadboard',
    );

    return items.filter(isConnector).flatMap((wire) => {
        const points = routes.get(wire.id)?.points ?? [];

        return parts
            .filter(
                (part) =>
                    part.id !== wire.from?.item &&
                    part.id !== wire.to?.item &&
                    points.slice(0, -2).some((_, at) => {
                        if (at % 2) {
                            return false;
                        }

                        const [x1, y1, x2, y2] = points.slice(at, at + 4);

                        return (
                            Math.min(x1, x2) < part.x + part.width - 3 &&
                            Math.max(x1, x2) > part.x + 3 &&
                            Math.min(y1, y2) < part.y + part.height - 3 &&
                            Math.max(y1, y2) > part.y + 3
                        );
                    }),
            )
            .map((part) => `${wire.id}/${part.id}`);
    });
};

describe('wires on a breadboard built from a diagram', () => {
    it.each([
        [
            'a motor turned both ways by four switches',
            `B1: battery 6V
S1: switch
S2: switch
S3: switch
S4: switch
M1: motor
B1.+ -- S1 -- left -- S2 -- gnd
B1.+ -- S3 -- right -- S4 -- gnd
left -- M1 -- right
B1.- -- gnd`,
        ],
        [
            'a traffic light',
            `U1: arduino uno
R1: 220
R2: 220
R3: 220
D1: led red
D2: led yellow
D3: led green
U1.D13 -- R1 -- D1 -- gnd
U1.D12 -- R2 -- D2 -- gnd
U1.D11 -- R3 -- D3 -- gnd
U1.GND -- gnd`,
        ],
        [
            'a button and an LED on one ground',
            `U1: arduino uno
S1: button
R1: 220
D1: led red
U1.D2 -- S1 -- gnd
U1.D13 -- R1 -- D1 -- gnd
U1.GND -- gnd`,
        ],
        [
            'a knob read by A0',
            `U1: arduino uno
P1: pot 10k
R1: 220
D1: led green
U1.5V -- P1.2
P1.w -- U1.A0
P1.1 -- gnd
U1.D9 -- R1 -- D1 -- gnd
U1.GND -- gnd`,
        ],
        [
            'a night light',
            `U1: arduino uno
S1: pir
R1: ldr
R2: 10k
R3: 220
D1: led yellow
U1.5V -- S1.VCC
S1.OUT -- U1.D2
S1.GND -- gnd
U1.5V -- R1 -- U1.A0 -- R2 -- gnd
U1.D13 -- R3 -- D1 -- gnd
U1.GND -- gnd`,
        ],
        [
            'a motor started by a button',
            `U1: arduino uno
S1: button
R1: 1k
Q1: npn TIP120
M1: motor
D1: diode 1N4001
B1: battery 6V
U1.D2 -- S1 -- gnd
U1.D9 -- R1 -- Q1.b
Q1.c -- M1.2
M1.1 -- B1.+
D1.a -- Q1.c
D1.k -- B1.+
Q1.e -- gnd
B1.- -- gnd
U1.GND -- gnd`,
        ],
    ])('go round the parts, not over them: %s', (_, source) => {
        const { items } = built(source);

        expect(overParts(items)).toEqual([]);
    });
});
