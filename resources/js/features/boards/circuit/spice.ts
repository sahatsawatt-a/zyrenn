// The circuit as a SPICE netlist, to check it in LTspice or ngspice. What SPICE
// has a plain line for is written; a transistor or a chip needs a model only
// its maker can give, so it goes in by its pins with a word to supply one, and
// what has no meaning to SPICE is named in a comment rather than guessed at.
import type { Reading } from './netlist';
import { quantity } from './solve';

type Written = { line: string; models?: string[] };

const ZERO = '0';

/** A net's name as SPICE takes it: no spaces, and ground is always 0. */
const nodeNames = (reading: Reading) => {
    const names = new Map<string, string>();
    const taken = new Set<string>([ZERO]);
    let numbered = 0;

    for (const net of reading.nets) {
        let name = ZERO;

        if (net.kind !== 'ground') {
            const wanted = net.named
                ? net.name.replace(/[^A-Za-z0-9_]/g, '_')
                : '';

            name = wanted && !taken.has(wanted) ? wanted : `N${++numbered}`;
            taken.add(name);
        }

        for (const pin of net.pins) {
            names.set(`${pin.part}.${pin.pin}`, name);
        }
    }

    return names;
};

// SPICE reads a name's first letter as its kind
const named = (letter: string, name: string) =>
    name.toUpperCase().startsWith(letter) ? name : `${letter}${name}`;

const asNumber = (value: string) => {
    const number = quantity(value);

    return number === null ? null : String(Number(number.toPrecision(6)));
};

export const spiceNetlist = (reading: Reading, title = 'Circuit'): string => {
    const nodes = nodeNames(reading);
    const models = new Set<string>();
    const lines: string[] = [];
    const left: string[] = [];

    for (const part of reading.parts) {
        const node = (pin: string) =>
            nodes.get(`${part.name}.${pin}`) ?? `NC_${part.name}_${pin}`;
        const pins = part.symbol.pins.map((pin) => node(pin.name));
        // A part on a breadboard says what it behaves as; a drawn symbol is it
        const kind = part.symbol.sim ?? part.symbol.id;
        const number = asNumber(part.value);
        let written: Written | null = null;

        switch (kind) {
            case 'resistor':
            case 'resistor_us':
                if (number) {
                    written = {
                        line: `${named('R', part.name)} ${pins[0]} ${pins[1]} ${number}`,
                    };
                }
                break;
            case 'capacitor':
            case 'capacitor_polarized':
                if (number) {
                    written = {
                        line: `${named('C', part.name)} ${pins[0]} ${pins[1]} ${number}`,
                    };
                }
                break;
            case 'inductor':
                if (number) {
                    written = {
                        line: `${named('L', part.name)} ${pins[0]} ${pins[1]} ${number}`,
                    };
                }
                break;
            // SPICE wants + first
            case 'vsource':
            case 'battery':
                if (number) {
                    written = {
                        line: `${named('V', part.name)} ${node('+')} ${node('-')} DC ${number}`,
                    };
                }
                break;
            case 'isource':
                if (number) {
                    written = {
                        line: `${named('I', part.name)} ${node('-')} ${node('+')} DC ${number}`,
                    };
                }
                break;
            case 'diode':
            case 'zener':
                written = {
                    line: `${named('D', part.name)} ${node('a')} ${node('k')} DMOD`,
                    models: ['.model DMOD D'],
                };
                break;
            case 'led':
                // About 2 V forward: red, roughly. Swap in a datasheet's own
                written = {
                    line: `${named('D', part.name)} ${node('a')} ${node('k')} LEDMOD`,
                    models: ['.model LEDMOD D(IS=1e-20 N=1.8 RS=5)'],
                };
                break;
            // Collector, base, emitter, in SPICE's order
            case 'npn':
            case 'pnp': {
                const model = kind.toUpperCase();

                written = {
                    line: `${named('Q', part.name)} ${node('c')} ${node('b')} ${node('e')} ${model}MOD`,
                    models: [`.model ${model}MOD ${model}`],
                };
                break;
            }
            default:
                break;
        }

        if (written) {
            lines.push(written.line);
            written.models?.forEach((model) => models.add(model));
        } else {
            left.push(
                `${part.name} (${kind}${part.value ? ` ${part.value}` : ''})`,
            );
        }
    }

    return [
        `* ${title.replace(/\s+/g, ' ').trim()}`,
        ...(left.length
            ? [
                  `* Left out, as SPICE needs more than the drawing says: ${left.join(', ')}`,
              ]
            : []),
        ...lines,
        ...models,
        '.op',
        '.end',
        '',
    ].join('\n');
};
