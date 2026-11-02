// A song's key and the chords that belong to it, as a chord strip offers
// them: the seven chords of a major or minor key, built on its notes in
// thirds, each named the usual way ("Am", "G", "Bdim") and by its number
// in the key ("vi"), voiced close around middle C. And the well-worn ways
// of going round them, written into bars.

export const KEYS = [
    'C',
    'C#',
    'D',
    'Eb',
    'E',
    'F',
    'F#',
    'G',
    'Ab',
    'A',
    'Bb',
    'B',
] as const;

export type Scale = 'major' | 'minor';

const STEPS: Record<Scale, number[]> = {
    major: [0, 2, 4, 5, 7, 9, 11],
    minor: [0, 2, 3, 5, 7, 8, 10],
};

const NUMERALS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];

export type Chord = {
    /** "Am", "G", "Bdim". */
    name: string;
    /** "vi", "V", "vii°". */
    numeral: string;
    /** Its notes, close around middle C, lowest first. */
    pitches: number[];
    /** The note it is built on, an octave below, for a bass. */
    root: number;
};

const NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

/** The seven chords of a key, I to vii. */
export function chordsOf(key: string, scale: Scale): Chord[] {
    const tonic = Math.max(0, NAMES.indexOf(key));
    const steps = STEPS[scale];

    return steps.map((_, degree) => {
        const at = (n: number) => {
            const index = degree + n;

            return steps[index % 7] + 12 * Math.floor(index / 7);
        };
        const third = at(2) - at(0);
        const fifth = at(4) - at(0);
        const quality =
            third === 4 ? 'major' : fifth === 6 ? 'diminished' : 'minor';
        const root = (tonic + steps[degree]) % 12;
        // Close around middle C: the root from G3 up
        const low = 55 + ((root - 7 + 12) % 12);

        return {
            name:
                NAMES[root] +
                (quality === 'minor'
                    ? 'm'
                    : quality === 'diminished'
                      ? 'dim'
                      : ''),
            numeral:
                quality === 'major'
                    ? NUMERALS[degree]
                    : NUMERALS[degree].toLowerCase() +
                      (quality === 'diminished' ? '°' : ''),
            pitches: [low, low + third, low + fifth],
            root: low - 12,
        };
    });
}

/** Ways round a key's chords, as degrees from 0 (I). */
export const PROGRESSIONS: { name: string; degrees: number[] }[] = [
    { name: 'I – V – vi – IV', degrees: [0, 4, 5, 3] },
    { name: 'vi – IV – I – V', degrees: [5, 3, 0, 4] },
    { name: 'I – IV – V – I', degrees: [0, 3, 4, 0] },
    { name: 'I – vi – IV – V', degrees: [0, 5, 3, 4] },
    { name: 'ii – V – I – I', degrees: [1, 4, 0, 0] },
    { name: 'I – IV – vi – V', degrees: [0, 3, 5, 4] },
];
