// The parts on a sheet put side by side, so they waste less of it: by their
// outer boxes, tallest first, in rows across the sheet from its top left,
// `gap` apart and from its edges. Not true nesting -- a part isn't turned or
// tucked into another's hollow -- but quick, and what fits is said.

import type { Item } from '@/features/boards/model/items';
import { boundsOfContours, outlinesOf } from './outline';

export type Piece = {
    id: string;
    x: number;
    y: number;
    width: number;
    height: number;
};
export type Sheet = { x: number; y: number; width: number; height: number };

export function packed(pieces: Piece[], sheet: Sheet, gap: number) {
    const at = new Map<string, { x: number; y: number }>();
    const over: string[] = [];
    // Tallest first, then widest: each row as tall as its first
    const order = [...pieces].sort(
        (a, b) => b.height - a.height || b.width - a.width,
    );
    let [x, y, row] = [gap, gap, 0];

    for (const piece of order) {
        if (piece.width > sheet.width - 2 * gap) {
            over.push(piece.id);
            continue;
        }

        if (x > gap && x + piece.width > sheet.width - gap) {
            x = gap;
            y += row + gap;
            row = 0;
        }

        if (y + piece.height > sheet.height - gap) {
            over.push(piece.id);
            continue;
        }

        at.set(piece.id, { x: sheet.x + x, y: sheet.y + y });
        x += piece.width + gap;
        row = Math.max(row, piece.height);
    }

    return { at, over };
}

/**
 * The parts to arrange: those chosen, or every one on the sheet, each by
 * where it really sits -- turned or not -- with how far its own corner is
 * from that box, to move it by.
 */
export function partsOf(
    items: Item[],
    sheet: Item | undefined,
    chosen: string[] = [],
) {
    const only = new Set(chosen);

    return items
        .filter(
            (item) =>
                item !== sheet &&
                !item.locked &&
                item.kind !== 'arrow' &&
                (only.size === 0 || only.has(item.id)),
        )
        .map((item) => {
            const { closed, open } = outlinesOf(item);
            const box = boundsOfContours([...closed, ...open]);
            const seen =
                box.width || box.height
                    ? box
                    : {
                          x: item.x,
                          y: item.y,
                          width: item.width,
                          height: item.height,
                      };

            return {
                id: item.id,
                ...seen,
                dx: item.x - seen.x,
                dy: item.y - seen.y,
            };
        });
}

/** Where each part's own corner goes, arranged on the sheet; and what didn't fit. */
export function arranged(
    items: Item[],
    sheet: Sheet,
    sheetItem: Item | undefined,
    gap: number,
    chosen: string[] = [],
) {
    const parts = partsOf(items, sheetItem, chosen);
    const { at, over } = packed(parts, sheet, gap);
    const moves = new Map<string, { x: number; y: number }>();

    for (const part of parts) {
        const to = at.get(part.id);

        if (to) {
            moves.set(part.id, { x: to.x + part.dx, y: to.y + part.dy });
        }
    }

    return { moves, over, count: parts.length };
}
