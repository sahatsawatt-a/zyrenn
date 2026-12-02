import { describe, expect, it } from 'vitest';
import { groupLists, prefixOf } from './listGroups';

const named = (...names: string[]) => names.map((name) => ({ name }));

describe('prefixOf', () => {
    it('takes the words before a colon and a space', () => {
        expect(prefixOf('Ideas: Cafés')).toEqual({
            prefix: 'Ideas',
            rest: 'Cafés',
        });
        expect(prefixOf('Hotels (options)')).toBeNull();
        expect(prefixOf('Open 10:00')).toBeNull();
    });
});

describe('groupLists', () => {
    it('keeps lists with the same prefix together, where the first was', () => {
        const rows = groupLists(
            named(
                'Ideas: Sights',
                'Hotels',
                'Ideas: Food',
                'IG: Cafés',
                'IG: Shops',
            ),
        );

        expect(
            rows.map((row) =>
                row.kind === 'group' ? `[${row.prefix}]` : row.short,
            ),
        ).toEqual([
            '[Ideas]',
            'Sights',
            'Food',
            'Hotels',
            '[IG]',
            'Cafés',
            'Shops',
        ]);
    });

    it('leaves a prefix only one list has in its name', () => {
        const rows = groupLists(named('Trip: Day 1', 'Want to go'));

        expect(rows).toEqual([
            {
                kind: 'list',
                list: { name: 'Trip: Day 1' },
                short: 'Trip: Day 1',
                group: null,
            },
            {
                kind: 'list',
                list: { name: 'Want to go' },
                short: 'Want to go',
                group: null,
            },
        ]);
    });
});
