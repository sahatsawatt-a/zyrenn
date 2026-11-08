// Plates to cut, on a Laser CAD sheet (#157): each copy of each plate laid
// out in rows, its long side across, on the smallest of the usual sheets it
// fits on (a bigger one made to fit when none does), as red cut lines with
// its holes -- the board items a new drawing is made with.
import { SHEETS, UNITS_PER_MM } from '@/features/cad/context';
import { materialOf } from '@/features/cad/materials';
import type { Contour } from './make';

export type ToCut = { name: string; count: number; outline: Contour[] };

export type Laid = { name: string; outline: Contour[] };

export type Sheet = { width: number; height: number; laid: Laid[] };

/** Room between parts and round the sheet's edge, mm. */
const GAP = 4;
const EDGE = 8;

const boundsOf = (contours: Contour[]) => {
    const points = contours.flat();

    return {
        x: Math.min(...points.map((p) => p[0])),
        y: Math.min(...points.map((p) => p[1])),
        width:
            Math.max(...points.map((p) => p[0])) -
            Math.min(...points.map((p) => p[0])),
        height:
            Math.max(...points.map((p) => p[1])) -
            Math.min(...points.map((p) => p[1])),
    };
};

/**
 * An outline as seen on the drawing: from above, the drawing's y down,
 * its long side across, its corner on 0, 0.
 */
export function onDrawing(outline: Contour[]): Contour[] {
    let contours = outline.map((c) =>
        c.map(([x, y]) => [x, -y] as [number, number]),
    );
    const box = boundsOf(contours);

    if (box.height > box.width) {
        contours = contours.map((c) =>
            c.map(([x, y]) => [-y, x] as [number, number]),
        );
    }

    const turned = boundsOf(contours);

    return contours.map((c) =>
        c.map(([x, y]) => [x - turned.x, y - turned.y] as [number, number]),
    );
}

/** Rows of parts across a sheet `width` wide: where each goes, and how tall the rows come to. */
function rows(parts: Laid[], width: number) {
    const placed: Laid[] = [];
    let [x, y, row] = [EDGE, EDGE, 0];
    let widest = 0;

    for (const part of parts) {
        const box = boundsOf(part.outline);

        if (x > EDGE && x + box.width > width - EDGE) {
            [x, y, row] = [EDGE, y + row + GAP, 0];
        }

        placed.push({
            name: part.name,
            outline: part.outline.map((c) =>
                c.map(([px, py]) => [px + x, py + y] as [number, number]),
            ),
        });
        widest = Math.max(widest, x + box.width);
        x += box.width + GAP;
        row = Math.max(row, box.height);
    }

    return { placed, width: widest + EDGE, height: y + row + EDGE };
}

/** Every copy of every plate laid out on a sheet they fit on. */
export function layOut(plates: ToCut[]): Sheet {
    const parts = plates
        .flatMap((plate) =>
            Array.from({ length: plate.count }, (_, i) => ({
                name: plate.count > 1 ? `${plate.name} ${i + 1}` : plate.name,
                outline: onDrawing(plate.outline),
            })),
        )
        // The tallest first, so rows fill evenly
        .sort(
            (a, b) => boundsOf(b.outline).height - boundsOf(a.outline).height,
        );

    if (!parts.length) {
        return { width: SHEETS[0].width, height: SHEETS[0].height, laid: [] };
    }

    const sheets = [...SHEETS].sort(
        (a, b) => a.width * a.height - b.width * b.height,
    );

    for (const sheet of sheets) {
        const tried = rows(parts, sheet.width);

        if (tried.width <= sheet.width && tried.height <= sheet.height) {
            return {
                width: sheet.width,
                height: sheet.height,
                laid: tried.placed,
            };
        }
    }

    // None of them: one as wide as the widest usual sheet, or the widest
    // part, and as tall as the rows come to
    const wide = Math.max(
        sheets.at(-1)!.width,
        ...parts.map((part) => boundsOf(part.outline).width + 2 * EDGE),
    );
    const tried = rows(parts, wide);

    return {
        width: Math.ceil(Math.max(wide, tried.width)),
        height: Math.ceil(tried.height),
        laid: tried.placed,
    };
}

/** Contours as path data in board units: "M x y L … Z" each. */
const pathData = (contours: Contour[]) =>
    contours
        .map(
            (contour) =>
                `M${contour
                    .map(
                        ([x, y]) =>
                            `${(x * UNITS_PER_MM).toFixed(1)} ${(y * UNITS_PER_MM).toFixed(1)}`,
                    )
                    .join(' L')} Z`,
        )
        .join(' ');

/** A new Laser CAD drawing of the plates: its sheet and its parts as cut lines. */
export function drawingOf(
    title: string,
    plates: ToCut[],
    thickness: number,
    material = 'plywood',
) {
    const sheet = layOut(plates);

    return {
        title,
        width: Math.min(3000, Math.max(10, sheet.width)),
        height: Math.min(3000, Math.max(10, sheet.height)),
        thickness,
        material,
        kerf: materialOf(material).kerf,
        items: sheet.laid.map((part) => ({
            kind: 'path',
            d: pathData(part.outline),
            stroke: '#ff0000',
            fill: 'transparent',
            lineWidth: 2,
            text: part.name,
        })),
    };
}
