import { Schema } from '@tiptap/pm/model';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { describe, expect, it } from 'vitest';
import { headingsIn, readLevels, writeLevels } from './toc';

const schema = new Schema({
    nodes: {
        doc: { content: 'block+' },
        text: { group: 'inline' },
        paragraph: { group: 'block', content: 'inline*' },
        heading: {
            group: 'block',
            content: 'inline*',
            attrs: {
                level: { default: 1 },
                id: { default: null },
                pdfHidden: { default: false },
            },
        },
        reveal: { group: 'block', content: 'block+' },
        callout: {
            group: 'block',
            content: 'block+',
            attrs: { pdfHidden: { default: false } },
        },
        formula: {
            group: 'inline',
            inline: true,
            atom: true,
            attrs: { expression: { default: '' } },
        },
    },
});

const h = (level: number, words: string, id: string | null = null) =>
    schema.nodes.heading.create(
        { level, id },
        words ? schema.text(words) : undefined,
    );

const doc = (...blocks: ProseMirrorNode[]) =>
    schema.nodes.doc.create(null, blocks);

const said = (document: ProseMirrorNode, levels = [1, 2, 3, 4, 5, 6]) =>
    headingsIn(document, levels).map((entry) => [entry.text, entry.depth]);

describe('which levels a block asks for', () => {
    // The same cases as NoteTocTest
    it.each([
        ['levels: 1-3', [1, 2, 3]],
        ['levels: 1,3', [1, 3]],
        ['levels: 2, 4-6', [2, 4, 5, 6]],
        ['LEVELS : 3-1', [1, 2, 3]],
        ['levels: 2,2,2', [2]],
        ['levels: 7', [1, 2, 3]],
        ['levels: none', [1, 2, 3]],
        ['levels: 1-3x', [1, 2, 3]],
        ['', [1, 2, 3]],
        ['something: else', [1, 2, 3]],
        ['other: 1\nlevels: 5', [5]],
    ])('%s', (source, levels) => {
        expect(readLevels(source)).toEqual(levels);
    });

    it.each([
        [[1, 2, 3], 'levels: 1-3'],
        [[1, 3], 'levels: 1,3'],
        [[5, 1, 2], 'levels: 1-2,5'],
        [[4], 'levels: 4'],
        [[1, 2, 3, 4, 5, 6], 'levels: 1-6'],
    ])('%j is written %s, and read back', (levels, written) => {
        expect(writeLevels(levels)).toBe(written);
        expect(readLevels(written)).toEqual([...levels].sort((a, b) => a - b));
    });
});

describe('the headings it lists', () => {
    it('in order, each under the nearest bigger one before it', () => {
        expect(
            said(
                doc(
                    h(1, 'One'),
                    h(2, 'Two'),
                    h(3, 'Three'),
                    h(2, 'Back'),
                    h(1, 'Top'),
                ),
            ),
        ).toEqual([
            ['One', 0],
            ['Two', 1],
            ['Three', 2],
            ['Back', 1],
            ['Top', 0],
        ]);
    });

    it('only at the levels asked for, with no gap left for those left out', () => {
        expect(
            said(doc(h(1, 'One'), h(2, 'Out'), h(3, 'Three')), [1, 3]),
        ).toEqual([
            ['One', 0],
            ['Three', 1],
        ]);
    });

    it('starting from a small one, which is not pushed in', () => {
        expect(said(doc(h(3, 'Small'), h(1, 'Big')))).toEqual([
            ['Small', 0],
            ['Big', 0],
        ]);
    });

    it('without one that has no words', () => {
        expect(said(doc(h(2, ''), h(2, 'Words')))).toEqual([['Words', 0]]);
    });

    it('inside a callout, but not inside a reveal', () => {
        expect(
            said(
                doc(
                    schema.nodes.callout.create(null, [h(2, 'In a box')]),
                    schema.nodes.reveal.create(null, [h(2, 'The answer')]),
                ),
            ),
        ).toEqual([['In a box', 0]]);
    });

    it('leaving out what it is told to, and what that holds', () => {
        const hidden = schema.nodes.heading.create(
            { level: 2, pdfHidden: true },
            schema.text('Hidden'),
        );
        const box = schema.nodes.callout.create({ pdfHidden: true }, [
            h(2, 'Hidden too'),
        ]);

        expect(
            headingsIn(doc(hidden, box, h(2, 'Kept')), [2], {
                skip: (node) => node.attrs.pdfHidden === true,
            }).map((entry) => entry.text),
        ).toEqual(['Kept']);
    });

    it('with what a chip in it says, and where it is and its id', () => {
        const heading = schema.nodes.heading.create(
            { level: 2, id: 'abc12345' },
            [
                schema.text('Total '),
                schema.nodes.formula.create({ expression: 'sum(a)' }),
            ],
        );
        const [entry] = headingsIn(doc(h(1, 'First'), heading), [2], {
            leaf: (node) => `{${node.attrs.expression}}`,
        });

        expect(entry).toMatchObject({
            text: 'Total {sum(a)}',
            id: 'abc12345',
            pos: 7,
        });
    });
});
