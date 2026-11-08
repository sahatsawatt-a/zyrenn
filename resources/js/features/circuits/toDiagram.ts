// A breadboard read back as a circuit diagram: each part as its symbol -- a
// resistor's zigzag rather than its bands -- and what joins them as wires,
// the holes, strips and rails they share being only how they were joined.
// The other way from fromDiagram.ts; written as a note's circuit text, which
// a board lays out (circuit/layout.ts) and a note draws.
import { circuitText, readCircuit } from '@/features/boards/circuit/netlist';
import type { Reading } from '@/features/boards/circuit/netlist';
import { symbolOf } from '@/features/boards/circuit/symbols';
import type { SymbolDef } from '@/features/boards/circuit/symbols';
import type { Item } from '@/features/boards/model/items';
import { bulbRating } from './bulbs';
import { shortOf } from './markings';

type Back = { symbol: string; pin: (pin: string) => string | null };

const same = (pin: string) => pin;

/** The diagram's symbol for a breadboard part, and its pins there. */
const symbolFor = (part: SymbolDef): Back | null => {
    switch (part.id) {
        case 'bb_resistor':
            return { symbol: 'resistor', pin: same };
        case 'bb_led':
            return { symbol: 'led', pin: same };
        case 'bb_diode':
            return { symbol: 'diode', pin: same };
        case 'bb_pot':
            return { symbol: 'potentiometer', pin: same };
        case 'bb_capacitor_ceramic':
            return { symbol: 'capacitor', pin: same };
        case 'bb_capacitor_electrolytic':
            return { symbol: 'capacitor_polarized', pin: same };
        case 'bb_motor':
        case 'bb_pump':
            return { symbol: 'motor', pin: same };
        case 'bb_soil':
            return { symbol: 'soil_moisture', pin: same };
        case 'bb_relay':
            return { symbol: 'relay_module', pin: same };
        case 'bb_bulb':
            return { symbol: 'lamp', pin: same };
        case 'bb_ac':
            return { symbol: 'ac', pin: same };
        case 'bb_inductor':
            return { symbol: 'inductor', pin: same };
        case 'bb_l298n':
            return { symbol: 'l298n', pin: same };
        case 'bb_servo':
            return { symbol: 'servo', pin: same };
        case 'bb_pir':
            return { symbol: 'pir', pin: same };
        case 'bb_ldr':
            return { symbol: 'ldr', pin: same };
        case 'bb_hcsr04':
            return { symbol: 'hcsr04', pin: same };
        // Its third leg is joined to nothing, and the symbol hasn't one
        case 'bb_dht22':
        case 'bb_dht22_module':
            return {
                symbol: 'dht22',
                pin: (pin) => (pin === 'NC' ? null : pin),
            };
        case 'bb_ir_line':
            return { symbol: 'ir_line', pin: same };
        // Its middle leg and the right one, which it joins slid over; the
        // left one is the way off
        case 'bb_switch':
            return {
                symbol: 'switch',
                pin: (pin) => (pin === 'c' ? '1' : pin === '2' ? '2' : null),
            };
        case 'bb_npn':
        case 'bb_tip120':
            return { symbol: 'npn', pin: same };
        // A button's legs on one side are joined inside it: one pin of two
        case 'bb_button':
            return { symbol: 'button', pin: (pin) => pin.replace(/b$/, '') };
        case 'bb_esp32':
            return { symbol: 'esp32', pin: same };
        case 'bb_uno': {
            const module = symbolOf('arduino_uno')!;

            return {
                symbol: 'arduino_uno',
                pin: (pin) => {
                    const named = /^GND\d$/.test(pin) ? 'GND' : pin;

                    return module.pins.some((each) => each.name === named)
                        ? named
                        : null;
                },
            };
        }
        default:
            return part.id.startsWith('bb_battery')
                ? { symbol: 'battery', pin: same }
                : null;
    }
};

/** Read off a breadboard: its parts as symbols, the nets between their pins. */
export const diagramOf = (items: Item[]): Reading => {
    const reading = readCircuit(items);
    const backs = new Map(
        reading.parts.map((part) => [part.name, symbolFor(part.symbol)]),
    );

    const isBattery = (name: string) =>
        reading.parts.some(
            (part) =>
                part.name === name && part.symbol.id.startsWith('bb_battery'),
        );

    return {
        ...reading,
        parts: reading.parts.flatMap((part) => {
            const back = backs.get(part.name);

            if (!back) {
                // Not a breadboard part: as it is already
                return part.symbol.real ? [] : [part];
            }

            return [
                {
                    ...part,
                    symbol: symbolOf(back.symbol)!,
                    // The TIP120 says so; an Uno is its symbol, not a value;
                    // a bulb is worked out there as its ohms lit
                    value:
                        part.symbol.id === 'bb_tip120'
                            ? 'TIP120'
                            : part.symbol.id === 'bb_dht22_module'
                              ? 'module'
                              : part.symbol.id === 'bb_pump'
                                ? 'pump'
                                : ['arduino_uno', 'esp32'].includes(back.symbol)
                                  ? ''
                                  : part.symbol.id === 'bb_bulb'
                                    ? shortOf(bulbRating(part.value).ohms)
                                    : part.value,
                },
            ];
        }),
        nets: reading.nets
            .map((net) => {
                const seen = new Set<string>();

                return {
                    ...net,
                    pins: net.pins.flatMap((pin) => {
                        const back = backs.get(pin.part);
                        const named = back ? back.pin(pin.pin) : pin.pin;
                        const key = `${pin.part}.${named}`;

                        if (named === null || seen.has(key)) {
                            return [];
                        }

                        seen.add(key);

                        return [{ part: pin.part, pin: named }];
                    }),
                };
            })
            // A net only one pin is left on joins nothing
            .filter((net) => net.pins.length > 1 || net.kind !== 'wire')
            // A battery's minus and an Uno's GND are ground: drawn as its
            // symbol, not as labels named after whatever is on it
            .map((net) =>
                net.pins.some(
                    ({ part, pin }) =>
                        (pin === '-' && isBattery(part)) || pin === 'GND',
                )
                    ? {
                          ...net,
                          name: 'gnd',
                          kind: 'ground' as const,
                          named: true,
                      }
                    : net,
            ),
    };
};

/** A breadboard as a note's circuit text. */
export const diagramText = (items: Item[]): string =>
    circuitText(diagramOf(items));
