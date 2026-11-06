// Frozen columns (#138): the first so many stay put at the left while the
// rest scroll by -- after the row-number cell, each pinned where the frozen
// ones before it end.

/** The row-number cell's width, which the frozen columns start after. */
export const NUMBER_CELL = 56;

/** The most of the table's width frozen columns may take: the rest must show. */
export const MOST_FROZEN = 0.6;

/**
 * How many of the first `asked` columns can stay frozen in a grid this wide:
 * as many as fit, with the row numbers, in MOST_FROZEN of it -- so on a
 * narrow screen the rest still show, and freeze again when there is room.
 */
export const frozenThatFit = (
    widths: number[],
    asked: number,
    across: number,
) => {
    let used = NUMBER_CELL;
    let fit = 0;

    for (const width of widths.slice(0, asked)) {
        used += width;

        if (across > 0 && used > across * MOST_FROZEN) {
            break;
        }

        fit++;
    }

    return fit;
};

/**
 * Where a cell of the column at `index` is pinned when the first `frozen`
 * are frozen, or nothing for a column that scrolls.
 */
export const frozenStyle = (
    widths: number[],
    index: number,
    frozen: number,
): Record<string, string | number> | undefined =>
    index < frozen
        ? {
              position: 'sticky',
              left: `${NUMBER_CELL + widths.slice(0, index).reduce((sum, width) => sum + width, 0)}px`,
              zIndex: 10,
          }
        : undefined;
