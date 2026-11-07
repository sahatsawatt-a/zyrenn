import { Schema } from '@tiptap/pm/model';
import { EditorState } from '@tiptap/pm/state';
import { describe, expect, it } from 'vitest';
import { findIn, nearest, replaceAll, stepTo } from './findText';

const schema = new Schema({
    nodes: {
        doc: { content: 'block+' },
        text: { group: 'inline' },
        paragraph: { group: 'block', content: 'inline*' },
        formula: {
            group: 'inline',
            inline: true,
            atom: true,
            attrs: { expression: { default: '' } },
        },
    },
    marks: { bold: {} },
});

const doc = (...lines: (string | ['formula', string, string])[]) =>
    schema.node(
        'doc',
        null,
        lines.map((line) =>
            typeof line === 'string'
                ? schema.node(
                      'paragraph',
                      null,
                      line ? [schema.text(line)] : [],
                  )
                : schema.node('paragraph', null, [
                      schema.text(line[1]),
                      schema.node('formula'),
                      schema.text(line[2]),
                  ]),
        ),
    );

const words = (
    node: ReturnType<typeof doc>,
    found: { from: number; to: number }[],
) => found.map(({ from, to }) => node.textBetween(from, to));

const loose = { matchCase: false, wholeWord: false };

describe('findIn', () => {
    it('finds every place, any case unless asked, across blocks', () => {
        const note = doc('Cat sat. The cat.', '', 'concatenate CAT');
        const found = findIn(note, 'cat', loose);

        expect(words(note, found)).toEqual(['Cat', 'cat', 'cat', 'CAT']);
        expect(found[0]).toEqual({ from: 1, to: 4 });
        expect(findIn(note, 'cat', { ...loose, matchCase: true })).toHaveLength(
            2,
        );
    });

    it('takes only whole words when asked, in any script', () => {
        const note = doc('cat concatenate cat_x cat.', 'ไทย ภาษาไทย');

        expect(findIn(note, 'cat', { ...loose, wholeWord: true })).toHaveLength(
            2,
        );
        expect(findIn(note, 'ไทย', { ...loose, wholeWord: true })).toHaveLength(
            1,
        );
        expect(findIn(note, 'ไทย', loose)).toHaveLength(2);
    });

    it('takes what is typed as itself, never as a pattern', () => {
        const note = doc('Costs $5 (each) a.b axb');

        expect(words(note, findIn(note, '$5 (each)', loose))).toEqual([
            '$5 (each)',
        ]);
        expect(findIn(note, 'a.b', loose)).toHaveLength(1);
        expect(findIn(note, '', loose)).toEqual([]);
    });

    it('never matches across a live value, and counts positions past it', () => {
        const note = doc(['formula', 'to', 'tal total']);

        expect(words(note, findIn(note, 'total', loose))).toEqual(['total']);
        expect(findIn(note, 'total', loose)[0].from).toBe(8);
    });
});

describe('replaceAll', () => {
    it('replaces every match in one change, keeping each one’s look', () => {
        const note = schema.node('doc', null, [
            schema.node('paragraph', null, [
                schema.text('old and '),
                schema.text('old', [schema.mark('bold')]),
                schema.text(' and Old'),
            ]),
        ]);
        const state = EditorState.create({ doc: note });
        const found = findIn(note, 'old', loose);
        const after = state.apply(replaceAll(state.tr, found, 'newer')).doc;

        expect(after.textContent).toBe('newer and newer and newer');
        expect(findIn(after, 'old', loose)).toEqual([]);

        const bold = findIn(after, 'newer', loose)[1];
        expect(after.rangeHasMark(bold.from, bold.to, schema.marks.bold)).toBe(
            true,
        );
    });
});

describe('stepping', () => {
    it('goes round from the last to the first and back', () => {
        expect(stepTo(2, 1, 3)).toBe(0);
        expect(stepTo(0, -1, 3)).toBe(2);
        expect(stepTo(-1, 1, 0)).toBe(-1);
    });

    it('starts at the match at or after the caret', () => {
        const found = [
            { from: 1, to: 4 },
            { from: 10, to: 13 },
        ];

        expect(nearest(found, 0)).toBe(0);
        expect(nearest(found, 5)).toBe(1);
        expect(nearest(found, 20)).toBe(0);
        expect(nearest([], 5)).toBe(-1);
    });
});
