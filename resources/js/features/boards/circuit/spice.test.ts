import { describe, expect, it } from 'vitest';
import { spiceNetlist } from './spice';
import { symbolOf } from './symbols';
import type { Reading } from './netlist';

const part = (name: string, id: string, value = '') =>
    ({ name, value, symbol: symbolOf(id)! }) as Reading['parts'][number];

const net = (
    name: string,
    kind: 'ground' | 'power' | 'wire',
    pins: [string, string][],
    isNamed = false,
) => ({
    name,
    kind,
    named: isNamed,
    pins: pins.map(([owner, pin]) => ({ part: owner, pin })),
});

describe('spiceNetlist', () => {
    const led: Reading = {
        parts: [
            part('V1', 'vsource', '9V'),
            part('R1', 'resistor', '330'),
            part('D1', 'led', 'red'),
        ],
        terminals: [],
        problems: [],
        nets: [
            net(
                'GND',
                'ground',
                [
                    ['V1', '-'],
                    ['D1', 'k'],
                ],
                true,
            ),
            net(
                'Vcc',
                'power',
                [
                    ['V1', '+'],
                    ['R1', '1'],
                ],
                true,
            ),
            net('n3', 'wire', [
                ['R1', '2'],
                ['D1', 'a'],
            ]),
        ],
    };

    it('writes what SPICE has a plain line for, ground as 0, a source + first', () => {
        const text = spiceNetlist(led, 'LED and resistor');

        expect(text).toContain('* LED and resistor');
        expect(text).toContain('V1 Vcc 0 DC 9');
        expect(text).toContain('R1 Vcc N1 330');
        expect(text).toContain('D1 N1 0 LEDMOD');
        expect(text).toContain('.model LEDMOD D(');
        expect(text.trimEnd().endsWith('.end')).toBe(true);
    });

    it('puts a transistor’s pins in SPICE’s order, collector first', () => {
        const text = spiceNetlist({
            parts: [part('Q1', 'npn', '2N2222')],
            terminals: [],
            problems: [],
            nets: [
                net('b', 'wire', [['Q1', 'b']], true),
                net('c', 'wire', [['Q1', 'c']], true),
                net('e', 'ground', [['Q1', 'e']]),
            ],
        });

        expect(text).toContain('Q1 c b 0 NPNMOD');
        expect(text).toContain('.model NPNMOD NPN');
    });

    it('names what it leaves out rather than guessing', () => {
        const text = spiceNetlist({
            parts: [part('U1', 'opamp', 'LM358'), part('R9', 'resistor')],
            terminals: [],
            problems: [],
            nets: [],
        });

        expect(text).toMatch(/Left out.*U1 \(opamp LM358\).*R9 \(resistor\)/);
        expect(text).not.toMatch(/^R9 /m);
    });

    it('gives a net a safe name, and a pin on nothing one of its own', () => {
        const text = spiceNetlist({
            parts: [part('R1', 'resistor', '1k')],
            terminals: [],
            problems: [],
            nets: [net('my net', 'wire', [['R1', '1']], true)],
        });

        expect(text).toContain('R1 my_net NC_R1_2 1000');
    });

    it('reads a part on a breadboard by what it behaves as, its pins by name', () => {
        const text = spiceNetlist({
            parts: [
                part('V1', 'bb_battery_9v', '9 V'),
                part('R1', 'bb_resistor', '330 Ω'),
                part('Q1', 'bb_npn', 'BC547'),
            ],
            terminals: [],
            problems: [],
            nets: [
                net(
                    'Vcc',
                    'power',
                    [
                        ['V1', '+'],
                        ['R1', '1'],
                    ],
                    true,
                ),
                net('gnd', 'ground', [
                    ['V1', '-'],
                    ['Q1', 'e'],
                ]),
                net(
                    'c',
                    'wire',
                    [
                        ['R1', '2'],
                        ['Q1', 'c'],
                    ],
                    true,
                ),
                net('b', 'wire', [['Q1', 'b']], true),
            ],
        });

        expect(text).toContain('V1 Vcc 0 DC 9');
        expect(text).toContain('R1 Vcc c 330');
        expect(text).toContain('Q1 c b 0 NPNMOD');
    });
});
