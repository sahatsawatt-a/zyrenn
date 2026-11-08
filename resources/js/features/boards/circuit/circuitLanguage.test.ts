import { CompletionContext } from '@codemirror/autocomplete';
import { StringStream } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import {
    circuitCompletions,
    circuitTokens,
    partsWritten,
    problemLine,
} from './circuitLanguage';

/** What is offered with the cursor at the end of `text`. */
const offered = (text: string, explicit = false) => {
    const state = EditorState.create({ doc: text });
    const result = circuitCompletions(
        new CompletionContext(state, text.length, explicit),
    );

    return result?.options.map((option) => option.label) ?? [];
};

describe('circuit text', () => {
    it('offers what a part can be after its name', () => {
        const kinds = offered('D1: ');

        expect(kinds).toContain('led');
        expect(kinds).toContain('resistor');
        expect(kinds).toContain('chip');
    });

    it('offers a part’s own pins after its name and a dot', () => {
        expect(offered('Q1: npn\nQ1.')).toEqual(
            expect.arrayContaining(['b', 'c', 'e']),
        );
        // A chip of one's own: the pins it was given
        expect(offered('U2: chip 595 [SER, SRCLK | QA]\nU2.')).toEqual([
            'SER',
            'SRCLK',
            'QA',
        ]);
        // A name with no part: nothing
        expect(offered('X9.')).toEqual([]);
    });

    it('offers the parts and nets written at a wire’s ends', () => {
        const ends = offered('R1: 10k\nC1: 100n\nR1 -- C');

        expect(ends).toContain('R1');
        expect(ends).toContain('C1');
        expect(ends).toContain('gnd');
    });

    it('knows each part, by its words or its letters', () => {
        const parts = partsWritten('V1: 9V\nR1: 330\nD1: led red\ntitle: Lamp');

        expect([...parts.keys()]).toEqual(['V1', 'R1', 'D1']);
        expect(parts.get('D1')?.id).toBe('led');
        expect(parts.get('R1')?.id).toBe('resistor');
    });

    it('colours a part’s name, what it is, its value and its wires', () => {
        const kinds: Record<string, string | null> = {};
        const state = circuitTokens.startState!(2);

        for (const line of ['D1: led red', 'V1 -- D1.a %% the anode']) {
            const stream = new StringStream(line, 4, 2);

            while (!stream.eol()) {
                stream.start = stream.pos;
                const token = circuitTokens.token(stream, state);
                // (each word as it is first met)
                kinds[stream.current()] ??= token;
            }
        }

        expect(kinds.D1).toBe('property');
        expect(kinds.led).toBe('type');
        expect(kinds['--']).toBe('operator');
        expect(kinds['%% the anode']).toBe('comment');
    });

    it('finds the line a problem is on', () => {
        expect(problemLine('Line 2: no such pin.')).toEqual([2]);
        expect(problemLine('No parts yet.')).toEqual([]);
    });
});
