import { Schema } from '@tiptap/pm/model';
import { EditorState, TextSelection } from '@tiptap/pm/state';
import { describe, expect, it } from 'vitest';
import { runToSync } from './syncedBlocks';

const schema = new Schema({
    nodes: {
        doc: { content: 'block+' },
        text: { group: 'inline' },
        paragraph: { group: 'block', content: 'inline*' },
        synced: { group: 'block', atom: true, attrs: { ref: { default: '' } } },
    },
});

const line = (text: string) =>
    schema.node('paragraph', null, [schema.text(text)]);

/** A note of three lines (at 0, 5 and 10) and a synced block (at 15). */
const state = (from = 1, to = from) => {
    const doc = schema.node('doc', null, [
        line('one'),
        line('two'),
        line('six'),
        schema.node('synced', { ref: 'abc' }),
    ]);

    return EditorState.create({
        doc,
        selection: TextSelection.create(doc, from, to),
    });
};

describe('runToSync', () => {
    it('is the block alone, unless the selection runs across it', () => {
        expect(runToSync(state(), 5)).toEqual({ from: 5, to: 10, count: 1 });
        // Chosen elsewhere: not what was asked about
        expect(runToSync(state(1, 8), 10)).toEqual({
            from: 10,
            to: 15,
            count: 1,
        });
    });

    it('is every block the selection touches, whole', () => {
        expect(runToSync(state(2, 7), 5)).toEqual({
            from: 0,
            to: 10,
            count: 2,
        });
        expect(runToSync(state(2, 12), 0)).toEqual({
            from: 0,
            to: 15,
            count: 3,
        });
    });

    it('is nothing for a synced block, which is one already', () => {
        expect(runToSync(state(), 15)).toBeNull();
    });
});
