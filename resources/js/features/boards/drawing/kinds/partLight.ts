// How a part on a breadboard looks lit (SymbolShape, PartRun): the shapes
// of an LED's epoxy and a bulb's glass as their pictures draw them, and the
// colours each glows in for how much flows.
import { filamentColour } from '@/features/circuits/bulbs';
import { ledColour } from '@/features/circuits/parts';

// An LED's epoxy as its picture draws it (parts.ts), on a 60 by 60 box: its
// dome on its body, then its rim -- and the chip the light comes from
export const LED_EPOXY =
    'M10.5,42 L10.5,22 A19.5,19.5 0 0 1 49.5,22 L49.5,42 Z M7,42 L50,42 L50,48 L7,48 Z';
export const LED_CHIP = { x: 36.5, y: 22 };

/** A colour \`#rrggbb\` mixed toward another, so far (0 to 1). */
export const mixed = (from: string, to: string, far: number) => {
    const [a, b] = [from, to].map((hex) =>
        [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)),
    );

    return `#${a
        .map((each, at) =>
            Math.round(each + (b[at] - each) * far)
                .toString(16)
                .padStart(2, '0'),
        )
        .join('')}`;
};
/** A colour \`#rrggbb\` let through so much (0 to 1). */
export const faint = (hex: string, alpha: number) =>
    `rgba(${[1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)).join(',')},${alpha})`;

// A bulb's glass and the coil of its filament as its picture draws them
// (resources/parts/bb_bulb), on a 60 by 80 box
export const BULB_GLASS = 'M24,41 L24,36.8 A16,16 0 1 1 36,36.8 L36,41 Z';
export const BULB_COIL = [
    25, 24.5, 26, 22.8, 27, 26, 28, 22.8, 29, 26, 30, 22.8, 31, 26, 32, 22.8,
    33, 26, 34, 22.8, 35, 24.5,
];
export const BULB_FILAMENT = { x: 30, y: 24.4 };

// Lit, an LED is its colour through and through: washed to white at its
// chip, brightest again under the top of its dome where the lens gathers the
// light, and casting a pool of its colour on the board round it. Given how
// much flows through it and the colour it is said to be; null while dark
export const ledLightOf = (glow: number, value: string) => {
    if (glow <= 0.01) {
        return null;
    }

    const body = ledColour(value);
    // A white LED's light is white: its body's near-white would barely
    // wash out the board round it
    const pale =
        [1, 3, 5].reduce(
            (all, at) => all + parseInt(body.slice(at, at + 2), 16),
            0,
        ) >
        3 * 225;
    const colour = pale ? '#ffffff' : body;

    return {
        // How bright it looks: an eye sees an LED's light about as the square
        // root of its current, so a tenth of a milliamp is dim and fading is seen
        seen: Math.sqrt(glow),
        colour,
        white: mixed(colour, '#ffffff', 0.9),
        pale: mixed(colour, '#ffffff', 0.55),
        deep: mixed(colour, '#000000', 0.12),
    };
};

// Lit, a bulb's filament is as hot as the volts across it make it -- dull
// red, orange, then a warm white (bulbs.ts) -- lighting its glass from inside
// and casting a warm pool round it; an eye sees its light about as the
// square root of it, a little more over its volts. Given how much flows
// through it; null while dark
export const bulbLightOf = (glow: number) => {
    if (glow <= 0.002) {
        return null;
    }

    const heat = glow ** (1 / 3.4);
    const colour = filamentColour(heat);

    return {
        seen: Math.min(1.25, Math.sqrt(glow)),
        colour,
        white: mixed(colour, '#ffffff', 0.7),
        // What it casts: a filament's light is warm however hot it runs --
        // amber from a dull one, a warm yellow from one lit -- and white
        // would not show on a white bench
        warm: mixed('#ff9a2e', '#ffd36b', Math.min(1, heat)),
    };
};
