// How each piece of a plan is drawn, as architects draw a plan cut a little
// above the floor: walls cut through, filled solid; a door as its leaf open
// square to the wall and the quarter circle it swings through; a window as
// its frame across the wall with the glass in it; furniture in thin lines;
// a stair as its treads with an arrow up. Everything here is in board units
// on the board itself; a piece's own drawing takes its item's corner off.
import type { Polygon } from './geometry';
import { openingBox } from './geometry';
import type { OpeningPart, Point, WallPart } from './model';
import { along, clampAt, leftOf, pointAlong } from './model';

const add = (p: Point, q: Point, k = 1): Point => ({
    x: p.x + q.x * k,
    y: p.y + q.y * k,
});

/** A run of points as Konva takes them: x, y, x, y… less a corner. */
export const flat = (
    points: Point[],
    corner: Point = { x: 0, y: 0 },
): number[] => points.flatMap((p) => [p.x - corner.x, p.y - corner.y]);

/** The points along an arc about a centre, from one direction to another. */
function arc(
    centre: Point,
    radius: number,
    from: Point,
    to: Point,
    steps = 18,
): Point[] {
    const start = Math.atan2(from.y, from.x);
    let sweep = Math.atan2(to.y, to.x) - start;

    // The short way round: a door swings a quarter turn, never three
    while (sweep > Math.PI) sweep -= Math.PI * 2;
    while (sweep < -Math.PI) sweep += Math.PI * 2;

    return Array.from({ length: steps + 1 }, (_, i) => {
        const angle = start + (sweep * i) / steps;

        return {
            x: centre.x + Math.cos(angle) * radius,
            y: centre.y + Math.sin(angle) * radius,
        };
    });
}

export type OpeningDrawing = {
    /** The wall taken away where it opens, in the board's colour. */
    gap: Polygon;
    /** Lines drawn heavy: the jambs, a door's leaves, a window's frame. */
    heavy: Point[][];
    /** Lines drawn light: a swing, the glass, a slide's arrow. */
    light: Point[][];
    /** Everything it covers, for its item's box. */
    box: { x: number; y: number; width: number; height: number };
};

/** A door or a window as the plan draws it, on its wall. */
export function drawOpening(
    wall: WallPart,
    opening: OpeningPart,
    kind: 'door' | 'window',
): OpeningDrawing {
    const at = clampAt(wall, opening.width, opening.at);
    const d = along(wall);
    const n = leftOf(wall);
    const half = opening.width / 2;
    const face = wall.thickness / 2;
    const middle = pointAlong(wall, at);
    const start = add(middle, d, -half);
    const end = add(middle, d, half);
    const gap = openingBox(wall, { ...opening, at }, 0.6);
    const jamb = (p: Point) => [add(p, n, -face), add(p, n, face)];
    const heavy: Point[][] = [jamb(start), jamb(end)];
    const light: Point[][] = [];
    // Which side it opens to, and the face of the wall on that side
    const side = opening.side === 'left' ? n : { x: -n.x, y: -n.y };
    const onFace = (p: Point) => add(p, side, face);

    if (kind === 'window') {
        const style = opening.style;
        // Its frame: both faces of the wall across the opening
        heavy.push(
            [add(start, n, face), add(end, n, face)],
            [add(start, n, -face), add(end, n, -face)],
        );

        if (style === 'sliding') {
            // Two panes in two tracks, overlapping in the middle
            light.push(
                [
                    add(start, n, face * 0.3),
                    add(add(middle, d, half * 0.15), n, face * 0.3),
                ],
                [
                    add(add(middle, d, -half * 0.15), n, -face * 0.3),
                    add(end, n, -face * 0.3),
                ],
            );
        } else {
            light.push([start, end]);
        }

        if (style === 'double-casement') {
            heavy.push(jamb(middle));
        }
    } else {
        const style = opening.style;

        if (style === 'single' || style === 'double') {
            const leaves =
                style === 'single'
                    ? [
                          {
                              hinge: opening.hinge === 'a' ? start : end,
                              to: opening.hinge === 'a' ? end : start,
                          },
                      ]
                    : [
                          { hinge: start, to: middle },
                          { hinge: end, to: middle },
                      ];

            for (const leaf of leaves) {
                const width = Math.hypot(
                    leaf.to.x - leaf.hinge.x,
                    leaf.to.y - leaf.hinge.y,
                );
                const centre = onFace(leaf.hinge);
                // The leaf stands open square to the wall; the arc is where its
                // edge goes as it shuts
                const tip = add(centre, side, width);
                heavy.push([centre, tip]);
                light.push(
                    arc(centre, width, side, {
                        x: leaf.to.x - leaf.hinge.x,
                        y: leaf.to.y - leaf.hinge.y,
                    }),
                );
            }
        } else if (style === 'sliding' || style === 'double-sliding') {
            // Panels in two tracks, overlapping, with the way they slide
            const track = face * 0.35;

            if (style === 'sliding') {
                const fixedHalf =
                    opening.hinge === 'a' ? [middle, end] : [start, middle];
                const moving =
                    opening.hinge === 'a'
                        ? [start, add(middle, d, half * 0.1)]
                        : [add(middle, d, -half * 0.1), end];
                heavy.push(
                    [
                        add(fixedHalf[0], n, -track),
                        add(fixedHalf[1], n, -track),
                    ],
                    [add(moving[0], n, track), add(moving[1], n, track)],
                );
            } else {
                heavy.push(
                    [
                        add(start, n, track),
                        add(add(middle, d, half * 0.08), n, track),
                    ],
                    [
                        add(add(middle, d, -half * 0.08), n, -track),
                        add(end, n, -track),
                    ],
                );
            }

            light.push([
                add(add(middle, d, -half * 0.35), side, face + 12),
                add(add(middle, d, half * 0.35), side, face + 12),
            ]);
        } else if (style === 'roller') {
            // Its shutter down across the opening on the side it rolls up
            // on, and the box it rolls into over it
            light.push(
                [add(start, side, face + 3), add(end, side, face + 3)],
                [add(start, side, face + 25), add(end, side, face + 25)],
            );
        } else if (style === 'folding') {
            // Leaves folded back against the hinge side, zig-zag
            const hinge = opening.hinge === 'a' ? start : end;
            const toward = opening.hinge === 'a' ? d : { x: -d.x, y: -d.y };
            const leaf = opening.width / 4;
            const zig: Point[] = [];

            for (let i = 0; i <= 4; i++) {
                zig.push(
                    add(
                        add(onFace(hinge), toward, leaf * i * 0.5),
                        side,
                        i % 2 ? leaf * 0.85 : 0,
                    ),
                );
            }

            heavy.push(zig);
        }
        // An opening with no door is only its gap and jambs
    }

    const all = [...gap, ...heavy.flat(), ...light.flat()];
    const xs = all.map((p) => p.x);
    const ys = all.map((p) => p.y);
    const x = Math.min(...xs);
    const y = Math.min(...ys);

    return {
        gap,
        heavy,
        light,
        box: { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y },
    };
}

/** The lines across a flight of stairs and its arrow, in its own box. */
export function drawStair(
    width: number,
    depth: number,
    risers: number,
    reverse: boolean,
): { treads: number[][]; arrow: number[]; start: Point } {
    const treads: number[][] = [];
    const steps = Math.max(2, risers);

    for (let i = 1; i < steps; i++) {
        const x = (width * i) / steps;
        treads.push([x, 0, x, depth]);
    }

    const from = reverse ? width - width / steps / 2 : width / steps / 2;
    const to = reverse ? width * 0.08 : width * 0.92;

    return {
        treads,
        arrow: [from, depth / 2, to, depth / 2],
        start: { x: from, y: depth / 2 },
    };
}

/** How many risers a flight has: as said, or as many as keep each under 18 cm. */
export const risersFor = (rise: number, said?: number): number =>
    said && said >= 2 ? Math.round(said) : Math.max(2, Math.ceil(rise / 17.5));
