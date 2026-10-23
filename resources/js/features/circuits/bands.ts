// A resistor's value as the coloured bands round its body: two figures and
// how many noughts follow, then its tolerance -- 220 Ω is red, red, brown,
// gold -- so the part on the board can be read the way a real one is.

export const BAND_COLOURS = [
    '#111111', // black 0
    '#8b4513', // brown 1
    '#dc2626', // red 2
    '#f97316', // orange 3
    '#facc15', // yellow 4
    '#16a34a', // green 5
    '#2563eb', // blue 6
    '#7c3aed', // violet 7
    '#9ca3af', // grey 8
    '#f8fafc', // white 9
];

export const GOLD = '#c8a74a';
export const SILVER = '#c0c0c0';

const SCALE: Record<string, number> = {
    '': 1,
    k: 1e3,
    K: 1e3,
    M: 1e6,
    m: 1e-3,
};

/** Ohms from what is written: "220", "4.7k", "4k7", "10 kΩ", "1M". */
export const ohmsOf = (value: string): number | null => {
    const typed = value.replace(/\s|Ω|ohms?/gi, '');
    const split = /^(\d+)([kKMR])(\d+)$/.exec(typed);

    if (split) {
        return (
            Number(`${split[1]}.${split[3]}`) *
            (split[2] === 'R' ? 1 : SCALE[split[2]])
        );
    }

    const plain = /^(\d+(?:\.\d+)?)([kKMm]?)$/.exec(typed);

    return plain ? Number(plain[1]) * SCALE[plain[2]] : null;
};

/** The four bands of a resistor of so many ohms; brown, black, black for nothing readable. */
export const bandsOf = (ohms: number | null): string[] => {
    if (ohms === null || !(ohms > 0)) {
        return [BAND_COLOURS[1], BAND_COLOURS[0], BAND_COLOURS[0], GOLD];
    }

    // Two significant figures, and the power of ten after them
    let power = Math.floor(Math.log10(ohms)) - 1;
    let figures = Math.round(ohms / 10 ** power);

    if (figures >= 100) {
        figures = Math.round(figures / 10);
        power += 1;
    }

    const first = Math.floor(figures / 10);
    const second = figures % 10;
    const multiplier =
        power === -1
            ? GOLD
            : power === -2
              ? SILVER
              : BAND_COLOURS[Math.min(9, Math.max(0, power))];

    return [BAND_COLOURS[first], BAND_COLOURS[second], multiplier, GOLD];
};
