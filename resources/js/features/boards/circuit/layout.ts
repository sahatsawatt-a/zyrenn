// A circuit laid out the way one is drawn by hand: the source stood on the
// left, parts in series running to the right along a line, anything that goes
// to ground hanging down from it, and the way back along the bottom.
//
// What comes out is board items -- symbols, the wires between their pins and
// the dots where wires meet -- so the same circuit can be put on a board to be
// worked on, or drawn in a note (svg.ts), and reads the same in both.
//
// The parts are put down first (layoutParts.ts), then wired (layoutWires.ts).
import type { Item } from '@/features/boards/model/items';
import { placeParts } from './layoutParts';
import { wireParts } from './layoutWires';
import type { Circuit } from './parse';

/** The circuit as items: its parts where they belong, wired up. */
export const layOut = (
    circuit: Circuit,
    // What will be written under each part besides its own words, by the
    // part's name: room is left for it
    notes: Map<string, string> = new Map(),
): Item[] => {
    const laidOut = placeParts(circuit, notes);
    const { wires, extras } = wireParts(circuit, laidOut);

    return [
        ...[...laidOut.placed.values()].map((each) => each.item),
        ...wires,
        ...extras,
    ];
};
