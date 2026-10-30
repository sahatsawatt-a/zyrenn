// A filament bulb: a coil of tungsten wire heated white by what flows
// through it. Its resistance grows as it heats -- cold, about a tenth of
// what it is lit (its record's `start`) -- so it draws a surge the moment it
// is switched on, and given fewer volts it draws more than its hot
// resistance says. Worked out by the rules of thumb small bulbs measure to:
//
// - its current goes as its volts to the power 0.55
// - its light as its volts to the power 3.4: at half its volts, a tenth
// - its life as its volts to the power −12: a fifth over, a ninth as long
//
// Its filament glows dull red, then orange, then a warm white as it heats.
import { choicesOf, PARTS } from './catalogue';

/** What a bulb is made for: its volts and amps lit, and its resistance so. */
export type BulbRating = { volts: number; amps: number; ohms: number };

// Over its volts by so many times: whiter and wearing out sooner; hot
// enough to burn out in hours; hot enough that its filament melts through
export const BULB_WARM = 1.1;
export const BULB_HOT = 1.3;
export const BULB_BLOWS = 1.6;
// Under its volts by so much its filament barely warms: too dim to see
export const BULB_DARK = 0.26;

const number = (found: RegExpExecArray | null, scale = 1) =>
    found ? Number(found[1].replace(',', '.')) * scale : null;

/** A bulb's rating from its value: "6V 0.1A", "2.5 V 300 mA", "12V 1.2W". */
export const bulbRating = (value: string): BulbRating => {
    const volts = number(/(\d+(?:[.,]\d+)?)\s*V\b/i.exec(value)) ?? 6;
    const amps =
        number(/(\d+(?:[.,]\d+)?)\s*mA\b/i.exec(value), 0.001) ??
        number(/(\d+(?:[.,]\d+)?)\s*A\b/i.exec(value)) ??
        (number(/(\d+(?:[.,]\d+)?)\s*W\b/i.exec(value)) ?? volts * 0.1) / volts;

    return { volts, amps, ohms: volts / amps };
};

/** How many times its hot resistance it is cold: its record's surge. */
const cold = () => PARTS.bb_bulb?.start ?? 10;

/** Its resistance with so many volts across it: hot at its rating, toward cold below. */
export const bulbOhms = (rating: BulbRating, volts: number): number =>
    Math.max(
        rating.ohms / cold(),
        rating.ohms * (Math.abs(volts) / rating.volts) ** 0.45,
    );

/** Its resistance as it is switched on, its filament still cold. */
export const coldOhms = (rating: BulbRating): number => rating.ohms / cold();

/** How brightly it glows against its rating: 1 at its volts, more over them. */
export const bulbGlow = (rating: BulbRating, volts: number): number =>
    (Math.abs(volts) / rating.volts) ** 3.4;

/** How long it lasts against its rated life, run at so many volts. */
export const bulbLife = (rating: BulbRating, volts: number): number =>
    (rating.volts / Math.max(Math.abs(volts), 1e-6)) ** 12;

/**
 * The bulb of those it comes in to light fully at so many volts: the one
 * made for the fewest that are not exceeded by more than a tenth -- none,
 * when every one would be far too dim or too hot.
 */
export const bulbFor = (volts: number): string | null => {
    const fits = (choicesOf(PARTS.bb_bulb ?? ({} as never)) ?? [])
        .map((value) => ({ value, rating: bulbRating(value) }))
        .sort((a, b) => a.rating.volts - b.rating.volts)
        .find(({ rating }) => volts <= rating.volts * BULB_WARM);

    return fits && volts >= fits.rating.volts * 0.6 ? fits.value : null;
};

/**
 * Its filament's colour as hot as it runs (its volts against its rating),
 * as `#rrggbb`: dark, dull red, orange, yellow, then a warm white --
 * whiter still over.
 */
export const filamentColour = (heat: number): string => {
    const stops: [number, [number, number, number]][] = [
        [0.15, [60, 20, 16]],
        [0.3, [190, 40, 20]],
        [0.5, [245, 110, 30]],
        [0.75, [255, 190, 70]],
        [1, [255, 236, 190]],
        [1.4, [255, 252, 245]],
    ];
    const hex = (rgb: number[]) =>
        `#${rgb.map((each) => Math.round(each).toString(16).padStart(2, '0')).join('')}`;
    const after = stops.findIndex(([at]) => heat < at);

    if (after === 0 || after === -1) {
        return hex(stops[after === 0 ? 0 : stops.length - 1][1]);
    }

    const [from, low] = stops[after - 1];
    const [to, high] = stops[after];
    const far = (heat - from) / (to - from);

    return hex(low.map((each, at) => each + (high[at] - each) * far));
};
