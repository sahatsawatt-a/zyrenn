import { describe, expect, it } from 'vitest';
import { clicked, everything, kept, nothingChosen, within } from './selection';

// Folders listed before files, as the Drive shows them
const ORDER = ['folder:a', 'folder:b', 'file:x', 'file:y', 'file:z'];

describe('choosing several', () => {
    it('adds and takes away one at a time, each becoming the anchor', () => {
        let chosen = clicked(nothingChosen(), ORDER, 'file:y');
        chosen = clicked(chosen, ORDER, 'folder:a');

        expect(chosen).toEqual({
            keys: ['folder:a', 'file:y'],
            anchor: 'folder:a',
        });

        chosen = clicked(chosen, ORDER, 'file:y');

        expect(chosen).toEqual({ keys: ['folder:a'], anchor: 'file:y' });
    });

    it('takes a Shift range across from the folders into the files', () => {
        const chosen = clicked(
            clicked(nothingChosen(), ORDER, 'folder:b'),
            ORDER,
            'file:y',
            true,
        );

        expect(chosen.keys).toEqual(['folder:b', 'file:x', 'file:y']);
        expect(chosen.anchor).toBe('folder:b');
    });

    it('takes a range upwards too, adding to what was chosen', () => {
        let chosen = clicked(nothingChosen(), ORDER, 'file:z');
        chosen = clicked(chosen, ORDER, 'file:x');
        chosen = clicked(chosen, ORDER, 'folder:a', true);

        expect(chosen.keys).toEqual([
            'folder:a',
            'folder:b',
            'file:x',
            'file:z',
        ]);
    });

    it('treats a Shift-click with no anchor as a plain one', () => {
        expect(clicked(nothingChosen(), ORDER, 'file:x', true)).toEqual({
            keys: ['file:x'],
            anchor: 'file:x',
        });
    });

    it('ignores what the list does not show', () => {
        const chosen = { keys: ['file:x'], anchor: 'file:x' };

        expect(clicked(chosen, ORDER, 'file:elsewhere')).toBe(chosen);
    });

    it('chooses all of only what is shown, as a search or filter left it', () => {
        const shown = ['file:x', 'file:z'];

        expect(everything(shown).keys).toEqual(['file:x', 'file:z']);
        expect(everything([])).toEqual({ keys: [], anchor: null });
    });

    it('lets go of what the list stops showing', () => {
        const chosen = {
            keys: ['folder:a', 'file:x', 'file:y'],
            anchor: 'file:y',
        };

        expect(kept(chosen, ['file:x', 'file:z'])).toEqual({
            keys: ['file:x'],
            anchor: null,
        });
        expect(within(['file:z', 'folder:a'], ORDER)).toEqual([
            'folder:a',
            'file:z',
        ]);
    });

    it('counts a range from where the anchor is now, after the list changed', () => {
        // The anchor kept its place in a list grown by one in between
        const chosen = { keys: ['file:x'], anchor: 'file:x' };

        expect(
            clicked(chosen, ['file:x', 'file:new', 'file:y'], 'file:y', true)
                .keys,
        ).toEqual(['file:x', 'file:new', 'file:y']);
    });
});
