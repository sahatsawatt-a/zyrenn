import { CompletionContext } from '@codemirror/autocomplete';
import { StringStream } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { designCompletions, designTokens } from './highlight';

/** What is offered for the word being typed at the end of `text`. */
const offered = (text: string) => {
    const state = EditorState.create({ doc: text });
    const result = designCompletions(() => ['width'])(
        new CompletionContext(state, text.length, false),
    );

    return result?.options.map((option) => option.label) ?? [];
};

describe('the design code view', () => {
    it('offers a robot line’s words as they are typed', () => {
        expect(offered('shoulder: jo')).toContain('joint');
        expect(offered('shoulder: joint hi')).toContain('hinge');
        expect(offered('sonar: sensor distance at 0, 0, 0 fa')).toContain(
            'facing',
        );
        for (const word of [
            'sensor',
            'move',
            'tip',
            'servo',
            'dc',
            'base',
            'fixed',
            'free',
            'parts',
            'on',
            'torque',
        ]) {
            expect(offered(`a: ${word.slice(0, 1)}`)).toContain(word);
        }
    });

    it('still offers shapes and sizes beside them', () => {
        expect(offered('a: bo')).toContain('box');
        expect(offered('a: box wi')).toContain('width');
    });

    it('colours a robot word as a word, not a name', () => {
        const line = 'left: joint wheel y at 0, 40, 15 parts axle motor dc';
        const stream = new StringStream(line, 4, 2);
        const parser = designTokens;
        const state = parser.startState!(2);
        const kinds: Record<string, string | null> = {};

        while (!stream.eol()) {
            stream.start = stream.pos;
            const token = parser.token(stream, state);
            kinds[stream.current()] = token;
        }

        expect(kinds.joint).toBe('keyword');
        expect(kinds.wheel).toBe('keyword');
        expect(kinds.dc).toBe('keyword');
        // A part's own name is still a name
        expect(kinds.axle).toBe('variable');
    });
});
