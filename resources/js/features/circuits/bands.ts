// A resistor's value as the coloured bands round its body: two figures and
// how many noughts follow, then its tolerance -- 220 Ω is red, red, brown,
// gold -- so the part on the board can be read the way a real one is. The
// bands are the app's one way of marking a value (markings.ts): here as the
// paint a drawing and a 3D model take.
import { PAINT, bandsFor, readAmount } from './markings';

/** Ohms from what is written: "220", "4.7k", "4k7", "10 kΩ", "1M". */
export const ohmsOf = (value: string): number | null => readAmount(value);

/**
 * The bands of a resistor of so many ohms, as paint: four (±5%), or five
 * for a close one (±1%); brown, black, black for nothing readable.
 */
export const bandsOf = (ohms: number | null, count: 4 | 5 = 4): string[] =>
    bandsFor(ohms ?? 0, count).map((colour) => PAINT[colour]);
