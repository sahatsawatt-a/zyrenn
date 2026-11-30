import { nextTick, ref } from 'vue';
import { uniqueOf } from '@/features/tables/lib/limits';
import type { ColumnMeta } from '@/types';

// How a cell's own input looks: no box of its own, the cell is the box
export const CELL_INPUT =
    'h-full w-full min-w-0 truncate bg-transparent px-2 text-sm text-foreground outline-none placeholder:text-muted-foreground/50';

// A cell that opens a list to pick from -- a select, a person -- drawn the same way
export const CELL_PICKER =
    'flex h-full min-h-7 w-full min-w-0 cursor-pointer items-center gap-1 overflow-hidden rounded px-2 text-left text-sm outline-none';

/**
 * How a typed cell hands on what is typed: at each key, or -- in a column
 * that takes each value once -- as the cell is left, so words on their way
 * to others aren't refused part way. Then the box shows the cell's own value
 * again, which is the old one when it was refused. For `v-on`.
 */
export const typedInto = (
    column: Pick<ColumnMeta, 'type' | 'limits'>,
    hand: (value: string) => void,
    own: () => unknown,
): Record<string, (event: Event) => void> => {
    const box = (event: Event) =>
        event.target as HTMLInputElement | HTMLTextAreaElement;

    return uniqueOf(column)
        ? {
              change: (event) => {
                  const typed = box(event);

                  hand(typed.value);
                  void nextTick(() => {
                      const kept = own();

                      typed.value =
                          typeof kept === 'string' || typeof kept === 'number'
                              ? String(kept)
                              : '';
                  });
              },
          }
        : { input: (event) => hand(box(event).value) };
};

/** The same as a link has to be to open, whatever was typed. */
export const ensureHttp = (url: string): string =>
    !url || /^https?:\/\//i.test(url) ? url : `https://${url}`;

/** A number to exactly so many decimal places, with thousands' commas. */
export const fixedText = (value: number, decimals: number): string =>
    value.toLocaleString('en-US', {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
    });

/** An amount as money, with the column's symbol, to two places unless the column says. */
export const formatCurrency = (
    value: number,
    symbol = '$',
    decimals?: number | null,
): string =>
    isNaN(value) ? '-' : `${symbol}${fixedText(value, decimals ?? 2)}`;

/** The letters on a person's round badge. */
export const initialsOf = (name: string): string => {
    const parts = name.trim().split(/\s+/);

    return (
        parts.length >= 2 ? parts[0][0] + parts[1][0] : name.slice(0, 2)
    ).toUpperCase();
};

// What each cell editor keeps for itself: whether its list is open, what is
// typed into that list's search, and the star under the pointer.
export function useCellCell() {
    return {
        isOpen: ref(false),
        searchQuery: ref(''),
        hoverRating: ref<number | null>(null),
    };
}
