import { describe, expect, it } from 'vitest';
import {
    addPart,
    addSize,
    changePart,
    closestName,
    countNumber,
    linkNumber,
    quickMaths,
    changeSize,
    duplicatePart,
    freeName,
    movePart,
    removePart,
    removeSize,
    renameSize,
    setSetting,
    setSize,
    sizeUses,
    writePart,
    written,
} from './edit';
import { parseDesign } from './parse';

describe('setSize', () => {
    it('changes the value, keeping its range and comment', () => {
        const source =
            'let w = 60 from 30 to 150 // how wide\nlet wide = 2\ncase: box w, 4, 4';

        expect(setSize(source, 'w', 72.5)).toBe(
            'let w = 72.5 from 30 to 150 // how wide\nlet wide = 2\ncase: box w, 4, 4',
        );
    });

    it('a formula becomes the number a slider set', () => {
        expect(setSize('let d = w / 2 // half\n', 'd', 30)).toBe(
            'let d = 30 // half\n',
        );
        expect(setSize('let d = 2 * pi', 'd', 6)).toBe('let d = 6');
    });

    it('leaves the text alone for a size it lacks', () => {
        expect(setSize('let a = 1', 'b', 2)).toBe('let a = 1');
    });

    it('writes numbers without floating-point noise', () => {
        expect(written(0.1 + 0.2)).toBe('0.3');
    });
});

describe('parts changed in place', () => {
    const source =
        'let w = 60\ncase: box w, 40, 25 round 3 // the body\n  post: cylinder 6, 5 hole 2.5 at 0, 0, 2 repeat 2 every w - 14 along x\nlabel: hole text "A // B" size 8 depth 1';

    it('a part reads back as it was written', () => {
        const parts = parseDesign(source).parts;

        expect(parts.map(writePart)).toEqual([
            'case: box w, 40, 25 round 3',
            'post: cylinder 6, 5 hole 2.5 at 0, 0, 2 repeat 2 every w - 14 along x',
            'label: hole text "A // B" size 8 depth 1',
        ]);
    });

    it('moved, its line is written again, its indent and comment kept', () => {
        const moved = changePart(source, 'post', (part) => ({
            ...part,
            at: ['5', '0', '2'],
        }));
        const holed = changePart(source, 'case', (part) => ({
            ...part,
            hole: true,
        }));

        expect(moved.split('\n')[2]).toBe(
            '  post: cylinder 6, 5 hole 2.5 at 5, 0, 2 repeat 2 every w - 14 along x',
        );
        expect(holed.split('\n')[1]).toBe(
            'case: hole box w, 40, 25 round 3 // the body',
        );
        expect(
            changePart(source, 'label', (part) => ({
                ...part,
                at: ['1', '1', '0'],
            })).split('\n')[3],
        ).toBe('label: hole text "A // B" size 8 depth 1 at 1, 1, 0');
    });

    it('added, taken out and copied by name', () => {
        expect(freeName(source, 'case')).toBe('case2');
        expect(addPart('a: box 1, 1, 1\n\n', 'b: sphere 2')).toBe(
            'a: box 1, 1, 1\nb: sphere 2\n',
        );
        expect(removePart(source, 'case').split('\n')).toHaveLength(3);

        const copied = duplicatePart(source, 'post', 10);
        expect(copied.name).toBe('post2');
        expect(copied.source.split('\n')[3]).toBe(
            'post2: cylinder 6, 5 hole 2.5 at 10, 0, 2 repeat 2 every w - 14 along x',
        );
    });
});

describe('settings', () => {
    it('a colour is set in its line, written before the parts, or taken away', () => {
        const source = 'let w = 4\na: box w, 1, 1';

        expect(setSetting(source, 'color', '#2563eb')).toBe(
            'let w = 4\ncolor: #2563eb\na: box w, 1, 1',
        );
        expect(
            setSetting('color: #000000\na: box 1, 1, 1', 'color', '#ffffff'),
        ).toBe('color: #ffffff\na: box 1, 1, 1');
        expect(
            setSetting('color: #000000\na: box 1, 1, 1', 'color', null),
        ).toBe('a: box 1, 1, 1');
    });
});

describe('parts in order', () => {
    const source =
        'let w = 60\ncase: box w, 40, 25\n// the hole goes after\ninside: hole box w - 4, 36, 23 at 0, 0, 2 // keep\nlid: box w, 40, 2';

    it('a part swaps with the part above or below it; what is between stays', () => {
        expect(movePart(source, 'inside', -1).split('\n')).toEqual([
            'let w = 60',
            'inside: hole box w - 4, 36, 23 at 0, 0, 2 // keep',
            '// the hole goes after',
            'case: box w, 40, 25',
            'lid: box w, 40, 2',
        ]);
        expect(movePart(source, 'inside', 1).split('\n').slice(3)).toEqual([
            'lid: box w, 40, 2',
            'inside: hole box w - 4, 36, 23 at 0, 0, 2 // keep',
        ]);
    });

    it('the first part goes no higher, the last no lower', () => {
        expect(movePart(source, 'case', -1)).toBe(source);
        expect(movePart(source, 'lid', 1)).toBe(source);
    });
});

describe('sizes from the builder', () => {
    const source =
        '// a case\nlet wall = 2 // thin\nlet w = 60 from 30 to 150\ncase: box w, 40, 25\ninside: hole box w - 2 * wall, 36, 23 at 0, 0, wall\nlabel: text "w wall" size 6 depth 1';

    it('a new size goes after the others, or first when there are none', () => {
        expect(addSize(source, 'h', '25').split('\n')[3]).toBe('let h = 25');
        expect(addSize('// top\na: box 1, 1, 1', 'h', '5')).toBe(
            '// top\nlet h = 5\na: box 1, 1, 1',
        );
        expect(addSize('', 'h', '5')).toBe('let h = 5\n');
    });

    it('a slider is given a range and taken off again, its comment kept', () => {
        const ranged = changeSize(source, 'wall', (size) => ({
            ...size,
            from: '1',
            to: '4',
            step: '0.5',
        }));

        expect(ranged.split('\n')[1]).toBe(
            'let wall = 2 from 1 to 4 step 0.5 // thin',
        );
        expect(
            changeSize(ranged, 'wall', (size) => ({
                ...size,
                from: null,
                to: null,
                step: null,
            })).split('\n')[1],
        ).toBe('let wall = 2 // thin');
    });

    it('renamed, every formula follows; words in quotes and longer names do not', () => {
        const renamed = renameSize(
            source.replace('case:', 'case: box w, 40, 25 at walls, 0, 0 //'),
            'wall',
            'side',
        );

        expect(renamed.split('\n')).toEqual([
            '// a case',
            'let side = 2 // thin',
            'let w = 60 from 30 to 150',
            'case: box w, 40, 25 at walls, 0, 0 // box w, 40, 25',
            'inside: hole box w - 2 * side, 36, 23 at 0, 0, side',
            'label: text "w wall" size 6 depth 1',
        ]);
        expect(parseDesign(renameSize(source, 'w', 'width')).problems).toEqual(
            [],
        );
    });

    it('counts what uses a size, and takes one away', () => {
        expect(sizeUses(source, 'wall')).toBe(1);
        expect(sizeUses(source, 'w')).toBe(2);
        expect(sizeUses(addSize(source, 'spare', '3'), 'spare')).toBe(0);
        expect(removeSize(source, 'wall').split('\n')[1]).toBe(
            'let w = 60 from 30 to 150',
        );
    });
});

describe('quick maths', () => {
    it('doubles and halves numbers as numbers, sizes as formulas', () => {
        expect(quickMaths('25', 'double')).toBe('50');
        expect(quickMaths('25', 'half')).toBe('12.5');
        expect(quickMaths('w', 'double')).toBe('2 * w');
        expect(quickMaths('2 * w', 'half')).toBe('w');
        expect(quickMaths('w', 'half')).toBe('w / 2');
        expect(quickMaths('w - 4', 'half')).toBe('(w - 4) / 2');
    });

    it('w - 2 * wall in three clicks: a size, then wall taken away twice', () => {
        const once = quickMaths('w', 'minus', 'wall');
        expect(once).toBe('w - wall');
        expect(quickMaths(once, 'minus', 'wall')).toBe('w - 2 * wall');
        expect(quickMaths('w - 2 * wall', 'minus', 'wall')).toBe(
            'w - 3 * wall',
        );
        expect(quickMaths('w - wall', 'plus', 'gap')).toBe('w - wall + gap');
        expect(quickMaths('0', 'plus', 'gap')).toBe('gap');
        expect(
            parseDesign('let w = 6\nlet wall = 1\na: box w - 2 * wall, 1, 1')
                .problems,
        ).toEqual([]);
    });
});

describe('did you mean', () => {
    it('finds the size a slip of the keys meant', () => {
        const names = ['wall', 'width', 'depth', 'w'];

        expect(closestName('wal', names)).toBe('wall');
        expect(closestName('wdith', names)).toBe('width');
        expect(closestName('dept', names)).toBe('depth');
        expect(closestName('banana', names)).toBeNull();
    });
});

describe('a number made a size everywhere', () => {
    const source =
        'let h = 25\ncase: box 60, 40, 25 // body\npost: cylinder 6, 25 at 0, 0, 2\nlid: box 60, 40, 2 at 0, 0, 25';

    it('counts and links every field written as that number', () => {
        expect(countNumber(source, '25')).toBe(3);

        const linked = linkNumber(source, '25', 'h').split('\n');

        expect(linked[1]).toBe('case: box 60, 40, h // body');
        expect(linked[2]).toBe('post: cylinder 6, h at 0, 0, 2');
        expect(linked[3]).toBe('lid: box 60, 40, 2 at 0, 0, h');
        expect(countNumber(linked.join('\n'), '25')).toBe(0);
    });
});
