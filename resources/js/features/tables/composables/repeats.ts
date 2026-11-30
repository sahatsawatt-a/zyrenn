import { computed, watch } from 'vue';
import { repeatsOf } from '@/features/tables/lib/limits';
import { columns, onlyRepeated, rows } from './useTableState';

// Rows sharing a value in a unique column, each with the others it shares
// with: worked out once for every part of the grid, as the state is shared
export const repeats = computed(() => repeatsOf(columns.value, rows.value));

// Showing only those, and none left: back to every row
watch(repeats, (now) => {
    if (onlyRepeated.value && now.size === 0) {
        onlyRepeated.value = false;
    }
});
