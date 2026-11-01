// A KiCad board file (.kicad_pcb) read for the enclosure maker: how big the
// board is (its Edge.Cuts outline, as a box round it), how thick, and where
// its screw holes are (mounting-hole footprints, and holes with no copper).
// KiCad measures down the page; a design measures up it, from the board's
// middle. Ports aren't in the file in a way that can be read for sure, so
// none are offered: the case's holes are added by hand.
import type { BoardSpec } from './enclosure';

type Expr = string | Expr[];

/** The file's S-expressions, as nested lists of words. */
export function readExpressions(text: string): Expr[] {
    const stack: Expr[][] = [[]];
    const word = /"((?:[^"\\]|\\.)*)"|([^\s()"]+)|([()])/g;
    let match: RegExpExecArray | null;

    while ((match = word.exec(text))) {
        const [, quoted, plain, bracket] = match;

        if (bracket === '(') {
            const list: Expr[] = [];
            stack[stack.length - 1].push(list);
            stack.push(list);
        } else if (bracket === ')') {
            if (stack.length > 1) {
                stack.pop();
            }
        } else {
            stack[stack.length - 1].push(quoted ?? plain);
        }
    }

    return stack[0];
}

const isList = (expr: Expr): expr is Expr[] => Array.isArray(expr);
const named = (expr: Expr, name: string): expr is Expr[] =>
    isList(expr) && expr[0] === name;
const child = (list: Expr[], name: string) =>
    list.find((expr): expr is Expr[] => named(expr, name));
const numbers = (list: Expr[] | undefined) =>
    (list ?? []).slice(1).map(Number).filter(Number.isFinite);

/** Every list anywhere in `expr` named `name`. */
function all(expr: Expr, name: string, found: Expr[][] = []): Expr[][] {
    if (isList(expr)) {
        if (expr[0] === name) {
            found.push(expr);
        }

        for (const item of expr) {
            all(item, name, found);
        }
    }

    return found;
}

const onEdge = (shape: Expr[]) => {
    const layer = child(shape, 'layer');

    return layer?.[1] === 'Edge.Cuts';
};

/**
 * The board in a .kicad_pcb file, as the enclosure maker takes one; null
 * when the file has no outline on Edge.Cuts.
 */
export function boardFromKicad(
    text: string,
    name = 'KiCad board',
): BoardSpec | null {
    const root = readExpressions(text).find((expr) => named(expr, 'kicad_pcb'));

    if (!root || !isList(root)) {
        return null;
    }

    // The outline: every line, arc, rectangle and circle on Edge.Cuts
    const xs: number[] = [];
    const ys: number[] = [];
    const point = (list: Expr[] | undefined) => {
        const [x, y] = numbers(list);

        if (x !== undefined && y !== undefined) {
            xs.push(x);
            ys.push(y);
        }
    };

    for (const kind of [
        'gr_line',
        'gr_rect',
        'gr_arc',
        'gr_poly',
        'gr_circle',
    ]) {
        for (const shape of all(root, kind).filter(onEdge)) {
            if (kind === 'gr_circle') {
                const [cx, cy] = numbers(child(shape, 'center'));
                const [ex, ey] = numbers(child(shape, 'end'));
                const r = Math.hypot(ex - cx, ey - cy);
                xs.push(cx - r, cx + r);
                ys.push(cy - r, cy + r);
            } else if (kind === 'gr_poly') {
                child(shape, 'pts')
                    ?.filter((pt): pt is Expr[] => named(pt, 'xy'))
                    .forEach((pt) => point(pt));
            } else {
                point(child(shape, 'start'));
                point(child(shape, 'mid'));
                point(child(shape, 'end'));
            }
        }
    }

    if (xs.length < 2) {
        return null;
    }

    const [left, right, top, bottom] = [
        Math.min(...xs),
        Math.max(...xs),
        Math.min(...ys),
        Math.max(...ys),
    ];
    const middle = { x: (left + right) / 2, y: (top + bottom) / 2 };
    const thickness =
        numbers(child(child(root, 'general') ?? [], 'thickness'))[0] ?? 1.6;

    // Screw holes: a footprint's holes with no copper round them, or any
    // hole of a mounting-hole footprint
    const holes: BoardSpec['holes'] = [];

    for (const footprint of all(root, 'footprint')) {
        const [fx = 0, fy = 0, turn = 0] = numbers(child(footprint, 'at'));
        const mounting = /mountinghole/i.test(String(footprint[1] ?? ''));

        for (const pad of footprint.filter((expr): expr is Expr[] =>
            named(expr, 'pad'),
        )) {
            if (
                !(
                    pad[2] === 'np_thru_hole' ||
                    (mounting && pad[2] === 'thru_hole')
                )
            ) {
                continue;
            }

            const [px = 0, py = 0] = numbers(child(pad, 'at'));
            const drill =
                numbers(child(pad, 'drill'))[0] ??
                numbers(child(pad, 'size'))[0];
            const radians = (-turn * Math.PI) / 180;
            const x = fx + px * Math.cos(radians) - py * Math.sin(radians);
            const y = fy + px * Math.sin(radians) + py * Math.cos(radians);

            if (drill && drill >= 1.5) {
                holes.push({
                    x: Math.round((x - middle.x) * 100) / 100,
                    // Up the page, not down it
                    y: Math.round((middle.y - y) * 100) / 100,
                    diameter: drill,
                });
            }
        }
    }

    return {
        key: 'kicad',
        name,
        width: Math.round((right - left) * 100) / 100,
        depth: Math.round((bottom - top) * 100) / 100,
        thickness,
        holes,
        ports: [],
        // Not in the file: room for headers and the like
        tallest: 10,
    };
}

/**
 * The board in the .kicad_pcb just chosen in a file input, which is emptied
 * so the same file can be chosen again: undefined when none was chosen, null
 * when the file has no outline on Edge.Cuts. The box maker and the case
 * maker read one so.
 */
export async function chosenKicad(
    event: Event,
): Promise<BoardSpec | null | undefined> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';

    return (
        file &&
        boardFromKicad(
            await file.text(),
            file.name.replace(/\.kicad_pcb$/i, ''),
        )
    );
}
