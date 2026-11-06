// The parts on a sheet put side by side, so they waste less of it: by their
// outer boxes, tallest first, in rows across the sheet from its top left,
// `gap` apart and from its edges. Not true nesting -- a part isn't turned or
// tucked into another's hollow -- but quick, and what fits is said.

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
