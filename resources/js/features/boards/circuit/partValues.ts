// A circuit's numbers as a reader sets them: each part that has one -- a
// battery's volts, a resistor's ohms -- read from the text, stepped up or
// down through the values parts come in, and written back into its own
// line with the rest of the line kept.
import { parseCircuit } from './parse';
import { quantity, written } from './solve';
import { findSymbol } from './symbols';

export type PartValue = {
    name: string;
    // What it is: "Battery", "Resistor"
    label: string;
    unit: string;
    value: number;
};

/** The parts of a circuit whose value is a number, in the text's order. */
export const partValues = (source: string): PartValue[] => {
    const read = parseCircuit(source);

    if (!read.ok) {
        return [];
    }

    return read.circuit.parts.flatMap((part) => {
        const { unit, label, real, module } = part.symbol;
        const value = quantity(part.value);

        return unit && !real && !module && value !== null && value > 0
            ? [{ name: part.name, label, unit, value }]
            : [];
    });
};

// The values resistors, capacitors and coils come in, a decade over
const E12 = [1, 1.2, 1.5, 1.8, 2.2, 2.7, 3.3, 3.9, 4.7, 5.6, 6.8, 8.2];
// Batteries and supplies a project is built from
const VOLTS = [1.5, 3, 3.3, 4.5, 5, 6, 9, 12, 15, 18, 24];
// The decades worth offering, by unit: 1 Ω to 1 MΩ, 1 pF to 1 mF...
const DECADES: Record<string, [number, number]> = {
    Ω: [0, 6],
    F: [-12, -3],
    H: [-6, 0],
    A: [-6, 1],
    Hz: [0, 8],
};

/**
 * The values a part of this unit is set to, smallest first: those it comes
 * in, and `value` among them when it is none of them.
 */
export const valueSteps = (unit: string, value?: number): number[] => {
    const [from, to] = DECADES[unit] ?? [-3, 3];
    const steps =
        unit === 'V'
            ? VOLTS
            : Array.from({ length: to - from }, (_, decade) =>
                  E12.map((each) =>
                      Number((each * 10 ** (from + decade)).toPrecision(3)),
                  ),
              )
                  .flat()
                  .concat(10 ** to);

    return value === undefined ||
        steps.some((each) => Math.abs(each - value) <= value * 1e-4)
        ? steps
        : [...steps, value].sort((a, b) => a - b);
};

/** The next value up or down from `value`, among those its kind comes in. */
export const steppedValue = (
    value: number,
    unit: string,
    by: 1 | -1,
): number => {
    const steps = valueSteps(unit);
    const next =
        by > 0
            ? steps.find((each) => each > value * 1.0001)
            : steps.findLast((each) => each < value * 0.9999);

    return next ?? value;
};

/**
 * A value as a reader types it: "4.7k", "330", "9V", or with its letter
 * for the point, as on a part, "4k7" or "4R7".
 */
export const typedValue = (typed: string): number | null => {
    const split = typed.trim().match(/^(\d+)([pnuµmkMGR])(\d+)/);

    return split
        ? quantity(`${split[1]}.${split[3]}${split[2] === 'R' ? '' : split[2]}`)
        : quantity(typed);
};

/** A value as it is written in the text and on the drawing: "4.7 kΩ". */
export const valueText = (value: number, unit: string) => written(value, unit);

/**
 * The text with one part's value changed: its line keeps its name, what it
 * is, which way it runs and any note after it.
 */
export const withValue = (
    source: string,
    name: string,
    value: number,
    unit: string,
): string =>
    source
        .split('\n')
        .map((line) => {
            const found = line.match(
                /^(\s*)([A-Za-z_][A-Za-z0-9_]*)(\s*:\s*)([^%]*?)(\s*%%.*)?$/,
            );

            if (!found || found[2].toLowerCase() !== name.toLowerCase()) {
                return line;
            }

            const [, indent, own, colon, body, note = ''] = found;
            const words = body.split(/\s+/).filter(Boolean);
            const turn = words.at(-1)?.startsWith('@') ? words.pop() : '';
            const what = words.length && findSymbol(words[0]) ? words[0] : '';

            return `${indent}${own}${colon}${[what, valueText(value, unit), turn].filter(Boolean).join(' ')}${note}`;
        })
        .join('\n');
