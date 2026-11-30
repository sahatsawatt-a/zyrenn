import { describe, expect, it } from 'vitest';
import { useRows } from './useRows';
import { rows } from './useTableState';

describe('a cell changed where it is shown', () => {
    it('changes its own row when a search, filter or sort has moved it', () => {
        rows.value = [
            { id: 1, name: 'Ada', done: false },
            { id: 2, name: 'Grace', done: false },
        ];

        // Grace is shown first, at index 0, while Ada is kept there
        useRows().patchCellValue(2, 'done', true, 0);

        expect(rows.value.map((row) => row.done)).toEqual([false, true]);
    });

    it('takes the index when it is the row', () => {
        rows.value = [{ id: 7, name: 'Ada' }];

        useRows().patchCellValue(7, 'name', 'Ada L.', 0);

        expect(rows.value[0].name).toBe('Ada L.');
    });
});
