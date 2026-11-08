// Maths put in with a click (a note's MathPopover): templates whose empty
// boxes ({}) are filled in next, and symbols. A template goes in where the
// cursor is -- anything selected goes in its first box -- and the cursor
// waits in the first box still empty.

export type MathPiece = {
    // What it is called, for a button's label
    name: string;
    // The LaTeX put in; each {} a box to fill
    latex: string;
    // How its button shows it (LaTeX, drawn): the template with its boxes filled
    shown: string;
};

export const MATH_GROUPS: { name: string; pieces: MathPiece[] }[] = [
    {
        name: 'Shapes',
        pieces: [
            { name: 'Fraction', latex: '\\frac{}{}', shown: '\\frac{a}{b}' },
            { name: 'Square root', latex: '\\sqrt{}', shown: '\\sqrt{x}' },
            { name: 'Nth root', latex: '\\sqrt[{}]{}', shown: '\\sqrt[n]{x}' },
            { name: 'Power', latex: '^{}', shown: 'x^{2}' },
            { name: 'Index', latex: '_{}', shown: 'x_{i}' },
            { name: 'Sum', latex: '\\sum_{}^{}', shown: '\\sum_{i}^{n}' },
            { name: 'Integral', latex: '\\int_{}^{}', shown: '\\int_{a}^{b}' },
            { name: 'Limit', latex: '\\lim_{}', shown: '\\lim_{x \\to 0}' },
            {
                name: 'Brackets',
                latex: '\\left( {} \\right)',
                shown: '\\left( x \\right)',
            },
            { name: 'Vector', latex: '\\vec{}', shown: '\\vec{v}' },
        ],
    },
    {
        name: 'Greek',
        pieces: [
            'alpha',
            'beta',
            'gamma',
            'delta',
            'epsilon',
            'theta',
            'lambda',
            'mu',
            'pi',
            'rho',
            'sigma',
            'tau',
            'phi',
            'omega',
            'Delta',
            'Sigma',
            'Omega',
        ].map((letter) => ({
            name: letter,
            latex: `\\${letter}`,
            shown: `\\${letter}`,
        })),
    },
    {
        name: 'Signs',
        pieces: [
            ['Plus or minus', '\\pm'],
            ['Times', '\\times'],
            ['Divided by', '\\div'],
            ['Dot', '\\cdot'],
            ['Less or equal', '\\le'],
            ['Greater or equal', '\\ge'],
            ['Not equal', '\\ne'],
            ['About', '\\approx'],
            ['Infinity', '\\infty'],
            ['Tends to', '\\to'],
            ['Degrees', '^\\circ'],
            ['Partial', '\\partial'],
        ].map(([name, latex]) => ({ name, latex, shown: latex })),
    },
];

/**
 * `piece` put in `text` over what runs from `from` to `to`: what was there
 * goes in its first box, and the cursor waits in the first box still empty
 * -- or just after it. A symbol is followed by a space when a letter comes
 * next, so \pi x doesn't read as \pix.
 */
export function putIn(
    text: string,
    from: number,
    to: number,
    piece: string,
): { text: string; cursor: number } {
    const chosen = text.slice(from, to);
    let filled = piece;

    if (chosen && piece.includes('{}')) {
        filled = piece.replace('{}', `{${chosen}}`);
    }

    const after = text.slice(to);

    if (/\\[A-Za-z]+$/.test(filled) && /^[A-Za-z]/.test(after)) {
        filled += ' ';
    }

    const box = filled.indexOf('{}');
    const cursor = from + (box >= 0 ? box + 1 : filled.length);

    return { text: text.slice(0, from) + filled + after, cursor };
}
