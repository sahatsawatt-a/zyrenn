// How to fix what the bench finds wrong with a circuit: worked out from the
// circuit as it is and each part's record -- the volts an LED drops, the
// values a resistor comes in, what a battery gives -- so it says "make R1
// 330 Ω" rather than only "it would burn out". A fix that is a change to
// the board carries that change as the edits it is, item by item: the
// bench's "Fix it" makes them, and MCP hands them on for an agent to make.
import {
    pinsOf,
    symbolOf,
    withWords,
    wordsOf,
    writtenValue,
} from '@/features/boards/circuit/symbols';
import type { Item } from '@/features/boards/model/items';
import { PARTS, amountOf, choicesOf, familyOf } from './catalogue';
import { readAmount, shortOf, writtenOf } from './markings';

/** One item of the board changed: its id, and what changes of it. */
export type Edit = { item: string; patch: Partial<Item> };

/** A change that fixes something: what it does, and the edits it is. */
export type Change = {
    // In a line, for its button: "Make R1 330 Ω"
    label: string;
    edits: Edit[];
};

/** What is wrong, and how to put it right -- in words, and as a change when it is one. */
export type Fix = {
    // The part it is about, by item id, and its name
    item: string;
    name: string;
    // The warning it answers, word for word
    problem: string;
    fix: string;
    change?: Change;
};

/** The smallest value a part comes in that is at least so much. */
export const valueAtLeast = (id: string, amount: number): number | null => {
    const values = (choicesOf(PARTS[id] ?? ({} as never)) ?? [])
        .map(readAmount)
        .filter((each): each is number => each !== null)
        .sort((a, b) => a - b);

    return values.find((each) => each >= amount * 0.999) ?? null;
};

/** A part's value changed: its words say the new one. */
export const withValue = (item: Item, value: string): Partial<Item> => {
    const symbol = symbolOf(item.symbol);

    return {
        text: withWords(
            wordsOf(item).name,
            symbol ? writtenValue(symbol, value) : value,
        ),
    };
};

/** A part made another of its family -- a battery of another kind -- with that one's value. */
export const asOther = (item: Item, id: string): Partial<Item> | null => {
    const next = symbolOf(id);

    return next
        ? {
              symbol: id,
              width: next.width,
              height: next.height,
              text: withWords(
                  wordsOf(item).name,
                  writtenValue(next, next.value ?? ''),
              ),
          }
        : null;
};

/**
 * A part of two legs turned round where it stands: half a turn, and moved so
 * each leg is in the hole the other was in -- an LED put in the right way.
 */
export const turnedRound = (item: Item): Partial<Item> | null => {
    const before = pinsOf(item);

    if (before.length !== 2) {
        return null;
    }

    const rotation = ((item.rotation ?? 0) + 180) % 360;
    const after = pinsOf({ ...item, rotation });

    // Its first leg goes where its second was
    const dx = before[1].x - after[0].x;
    const dy = before[1].y - after[0].y;

    return { rotation, x: item.x + dx, y: item.y + dy };
};

/**
 * A part of two legs wired in, turned round by its wires: each wire to one
 * leg moved to the other, as a part on a schematic is turned round -- its
 * wires go by leg, so turning the part itself would turn them with it.
 */
export const swappedWires = (items: Item[], part: Item): Edit[] => {
    const legs = pinsOf(part).map((pin) => pin.name);

    if (legs.length !== 2) {
        return [];
    }

    const other = (pin: string | null | undefined) =>
        pin === legs[0] ? legs[1] : pin === legs[1] ? legs[0] : null;

    return items.flatMap((item) => {
        const patch: Partial<Item> = {};

        for (const end of ['from', 'to'] as const) {
            const at = item[end];
            const to = at?.item === part.id ? other(at.pin) : null;

            if (at && to) {
                patch[end] = { ...at, pin: to };
            }
        }

        return Object.keys(patch).length ? [{ item: item.id, patch }] : [];
    });
};

/** A part turned a quarter round about its first leg: its legs then in two columns. */
export const quarterTurned = (item: Item): Partial<Item> | null => {
    const before = pinsOf(item);

    if (!before.length) {
        return null;
    }

    const rotation = ((item.rotation ?? 0) + 90) % 360;
    const after = pinsOf({ ...item, rotation });

    return {
        rotation,
        x: item.x + before[0].x - after[0].x,
        y: item.y + before[0].y - after[0].y,
    };
};

/** The others of a battery's family, by how many volts each gives, fewest first. */
export const batteriesBy = (id: string) =>
    familyOf(id)
        .map((each) => ({
            id: each.id,
            type: each.type,
            volts: amountOf(PARTS[each.id]?.value) ?? 0,
            amps: amountOf(PARTS[each.id]?.limits?.current) ?? 0,
        }))
        .sort((a, b) => a.volts - b.volts || b.amps - a.amps);

/** So much of a unit, as people write it: 0.33 kΩ as "330 Ω". */
export const said = (amount: number, unit: string) => writtenOf(amount, unit);

/** A value as a part's value is written: 330 as "330", 4700 as "4.7k". */
export const short = (amount: number) => shortOf(amount);

/** Resistors' wattages, smallest first: what one may be made a bigger one of. */
export const WATTS: [number, string][] = [
    [0.25, '1/4W'],
    [0.5, '1/2W'],
    [1, '1W'],
    [2, '2W'],
    [5, '5W'],
];
