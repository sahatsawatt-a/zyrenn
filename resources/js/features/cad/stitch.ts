// Stitch holes for leather: small round holes a little way in from a part's
// edge, evenly apart all the way round, to sew two parts together through.
// Made as one more outline to cut, in board units.
import { loadManifold } from '@/features/designs/engine/manifold';
import type { Contour, Point } from './outline';

export type Stitching = {
    /** How far in from the edge, how far apart, and how wide, in board units. */
    inset: number;
    spacing: number;
    hole: number;
};

/** A little round hole, as the laser cuts one. */
const hole = ([x, y]: Point, diameter: number): Contour =>
    Array.from({ length: 12 }, (_, i) => {
        const angle = (2 * Math.PI * i) / 12;

        return [
            x + (diameter / 2) * Math.cos(angle),
            y + (diameter / 2) * Math.sin(angle),
        ] as Point;
    });

/** Points along a closed contour, `spacing` apart, spread evenly round it. */
export function along(contour: Contour, spacing: number): Point[] {
    const sides = contour.map(
        (point, i) => [point, contour[(i + 1) % contour.length]] as const,
    );
    const lengths = sides.map(([[ax, ay], [bx, by]]) =>
        Math.hypot(bx - ax, by - ay),
    );
    const total = lengths.reduce((sum, length) => sum + length, 0);
    const count = Math.max(3, Math.round(total / spacing));
    const step = total / count;
    const points: Point[] = [];
    let side = 0;
    let gone = 0;

    for (let i = 0; i < count; i++) {
        const at = i * step;

        while (side < sides.length - 1 && gone + lengths[side] < at) {
            gone += lengths[side];
            side++;
        }

        const [[ax, ay], [bx, by]] = sides[side];
        const t = lengths[side] ? (at - gone) / lengths[side] : 0;
        points.push([ax + (bx - ax) * t, ay + (by - ay) * t]);
    }

    return points;
}

/** The stitch holes for a part's outlines: a ring of them inside each edge. */
export async function stitches(
    contours: Contour[],
    { inset, spacing, hole: size }: Stitching,
): Promise<Contour[]> {
    const { CrossSection } = await loadManifold();
    const part = CrossSection.ofPolygons(contours, 'EvenOdd');
    const inside = part.offset(-inset, 'Round');

    try {
        return inside
            .toPolygons()
            .flatMap((line) =>
                along(
                    line.map(([x, y]) => [x, y] as Point),
                    spacing,
                ),
            )
            .map((point) => hole(point, size));
    } finally {
        part.delete();
        inside.delete();
    }
}
