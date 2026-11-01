// The wiring a circuit is worked out on: the board's parts and nets as the
// netlist reads them (circuit/netlist.ts), and the pieces each part is
// worked out as, put on those nets -- rebuilt each round as it settles.
import { readCircuit } from '@/features/boards/circuit/netlist';
import type { PartRow, Reading } from '@/features/boards/circuit/netlist';
import type { Net } from '@/features/boards/circuit/parse';
import { symbolOf } from '@/features/boards/circuit/symbols';
import type { SymbolDef } from '@/features/boards/circuit/symbols';
import type { Item } from '@/features/boards/model/items';

/** A part as the netlist read it. */
export type Row = PartRow;

/** One of the pieces a part is worked out as: a resistor, a source, a switch. */
type Piece = { name: string; symbol: SymbolDef; value: string };

export type Wiring = {
    items: Item[];
    reading: Reading;
    nets: Net[];
    // The net each part's pin is on, by "U1.D9"
    where: Map<string, Net>;
    netOf: (part: string, pin: string) => Net;
    inner: (name: string) => Net;
    pieces: Piece[];
    add: (name: string, symbol: string, value: string, ends: Net[]) => void;
};

const drawn = (id: string): SymbolDef => symbolOf(id)!;

// What of a part is broken on the bench: "part", or an Arduino's pins
export const brokenOf = (part: { item: Item }) =>
    new Set(part.item.broken ?? []);
export const whole = (part: { item: Item }) => !brokenOf(part).has('part');

/** The circuit on these items, read, with nothing put on its nets yet. */
export const wiringOf = (items: Item[]): Wiring => {
    const reading = readCircuit(items);
    const nets: Net[] = reading.nets.map((net) => ({
        name: net.name,
        named: net.named,
        kind: net.kind,
        pins: [],
    }));
    const where = new Map<string, Net>();

    reading.nets.forEach((net, at) => {
        for (const pin of net.pins) {
            where.set(`${pin.part}.${pin.pin}`, nets[at]);
        }
    });

    // A pin joined to nothing is on a net of its own
    const netOf = (part: string, pin: string): Net => {
        const key = `${part}.${pin}`;
        let net = where.get(key);

        if (!net) {
            net = { name: key, named: false, kind: 'wire', pins: [] };
            nets.push(net);
            where.set(key, net);
        }

        return net;
    };

    const pieces: Piece[] = [];
    const add = (name: string, symbol: string, value: string, ends: Net[]) => {
        const piece = { name, symbol: drawn(symbol), value };
        pieces.push(piece);
        piece.symbol.pins.forEach((pin, at) =>
            ends[at]?.pins.push({ part: name, pin: pin.name }),
        );
    };

    // A net inside a part, between the pieces it is worked out as: made once,
    // and emptied with the rest each time it is built
    const insides = new Map<string, Net>();
    const inner = (name: string): Net => {
        let net = insides.get(name);

        if (!net) {
            net = { name, named: false, kind: 'wire', pins: [] };
            nets.push(net);
            insides.set(name, net);
        }

        return net;
    };

    return { items, reading, nets, where, netOf, inner, pieces, add };
};
