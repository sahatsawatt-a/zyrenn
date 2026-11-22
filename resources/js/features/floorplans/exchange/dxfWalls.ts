// Walls found in a DXF drawn elsewhere (#140), where each wall is drawn as
// its two faces on a wall layer: each straight run paired with the one
// parallel to it a wall's thickness away, the middle between them its
// centre line.
import type { PlanItem, Point, WallPart } from '../model';
import { length } from '../model';
import { round, wallItem } from './common';
import type { UnderlayShape } from './dxfUnderlay';

/** How thick a wall drawn as two lines may be, board units. */
const THINNEST = 5;
const THICKEST = 60;
/** The shortest run of a wall's face that counts, board units. */
const SHORTEST = 25;
/** The widest gap (a doorway) a wall's centre line is carried across. */
const WIDEST_GAP = 250;

type Segment = { a: Point; b: Point };

/**
 * Walls from a drawing's wall layers, where each wall is its two faces:
 * each straight run paired with the nearest run parallel to it a wall's
 * thickness away, the middle between them its centre line, runs of one line
 * joined across doorways, and ends carried to the centre line they meet.
 */
export function wallsFrom(
    shapes: UnderlayShape[],
    storey: string,
): PlanItem<WallPart>[] {
    const runs: Segment[] = [];

    for (const shape of shapes) {
        if (
            shape.kind === 'text' ||
            !/WALL/i.test(shape.layer) ||
            /PATT|HATCH|NPLT/i.test(shape.layer)
        ) {
            continue;
        }

        const points = shape.closed
            ? [...shape.points, shape.points[0]]
            : shape.points;

        for (let i = 0; i + 1 < points.length; i++) {
            if (length(points[i], points[i + 1]) >= SHORTEST) {
                runs.push({ a: points[i], b: points[i + 1] });
            }
        }
    }

    // Each run's nearest parallel partner, and the middle line over where they overlap
    type Found = { a: Point; b: Point; thickness: number };
    const centres: Found[] = [];
    const nearest = runs.map((run, i) => {
        const l = length(run.a, run.b);
        const d = { x: (run.b.x - run.a.x) / l, y: (run.b.y - run.a.y) / l };
        let best: { j: number; off: number; from: number; to: number } | null =
            null;

        runs.forEach((other, j) => {
            if (j === i) {
                return;
            }

            const ol = length(other.a, other.b);
            const e = {
                x: (other.b.x - other.a.x) / ol,
                y: (other.b.y - other.a.y) / ol,
            };

            if (Math.abs(d.x * e.y - d.y * e.x) > 0.01) {
                return;
            }

            const off =
                (other.a.x - run.a.x) * -d.y + (other.a.y - run.a.y) * d.x;
            const ends = [other.a, other.b].map(
                (p) => (p.x - run.a.x) * d.x + (p.y - run.a.y) * d.y,
            );
            const from = Math.max(0, Math.min(...ends));
            const to = Math.min(l, Math.max(...ends));

            if (
                Math.abs(off) < THINNEST ||
                Math.abs(off) > THICKEST ||
                to - from < SHORTEST
            ) {
                return;
            }

            if (!best || Math.abs(off) < Math.abs(best.off)) {
                best = { j, off, from, to };
            }
        });

        return {
            run,
            d,
            best: best as {
                j: number;
                off: number;
                from: number;
                to: number;
            } | null,
        };
    });

    const done = new Set<string>();

    for (const [i, { run, d, best }] of nearest.entries()) {
        if (!best || done.has(`${best.j}:${i}`)) {
            continue;
        }

        done.add(`${i}:${best.j}`);
        const n = { x: -d.y, y: d.x };
        const at = (t: number) => ({
            x: run.a.x + d.x * t + n.x * (best.off / 2),
            y: run.a.y + d.y * t + n.y * (best.off / 2),
        });
        centres.push({
            a: at(best.from),
            b: at(best.to),
            thickness: round(Math.abs(best.off)),
        });
    }

    // Runs of one line, joined: across a doorway, or where a T broke a face
    const joined: Found[] = centres.map((centre) => ({ ...centre }));
    const joinable = (one: Found, other: Found) => {
        const l = length(one.a, one.b);
        const d = { x: (one.b.x - one.a.x) / l, y: (one.b.y - one.a.y) / l };
        const ol = length(other.a, other.b);
        const e = {
            x: (other.b.x - other.a.x) / ol,
            y: (other.b.y - other.a.y) / ol,
        };
        const off = (other.a.x - one.a.x) * -d.y + (other.a.y - one.a.y) * d.x;

        if (
            Math.abs(other.thickness - one.thickness) > 1 ||
            Math.abs(d.x * e.y - d.y * e.x) > 0.01 ||
            Math.abs(off) > 1
        ) {
            return null;
        }

        const ends = [one.a, one.b, other.a, other.b].map((p) => ({
            p,
            t: (p.x - one.a.x) * d.x + (p.y - one.a.y) * d.y,
        }));
        const [, , c, e2] = ends;

        if (
            Math.min(c.t, e2.t) > l + WIDEST_GAP ||
            Math.max(c.t, e2.t) < -WIDEST_GAP
        ) {
            return null;
        }

        ends.sort((p, q) => p.t - q.t);

        return { a: ends[0].p, b: ends[ends.length - 1].p };
    };

    for (let again = true; again;) {
        again = false;

        for (let i = 0; i < joined.length && !again; i++) {
            for (let j = i + 1; j < joined.length && !again; j++) {
                const both = joinable(joined[i], joined[j]);

                if (both) {
                    Object.assign(joined[i], both);
                    joined.splice(j, 1);
                    again = true;
                }
            }
        }
    }

    // Ends carried to the centre line they come to: a corner, or a T
    for (const wall of joined) {
        for (const end of ['a', 'b'] as const) {
            const p = wall[end];
            const q = end === 'a' ? wall.b : wall.a;
            const d = { x: p.x - q.x, y: p.y - q.y };
            let best: { at: Point; by: number } | null = null;

            for (const other of joined) {
                if (other === wall) {
                    continue;
                }

                const e = {
                    x: other.b.x - other.a.x,
                    y: other.b.y - other.a.y,
                };
                const det = d.x * e.y - d.y * e.x;

                if (
                    Math.abs(det) <
                    1e-6 * length(p, q) * length(other.a, other.b)
                ) {
                    continue;
                }

                const t =
                    ((other.a.x - q.x) * e.y - (other.a.y - q.y) * e.x) / det;
                const s =
                    ((other.a.x - q.x) * d.y - (other.a.y - q.y) * d.x) / det;
                const at = { x: q.x + d.x * t, y: q.y + d.y * t };
                const by = length(at, p);
                const reach = other.thickness / 2 + wall.thickness / 2 + 2;
                const ol = length(other.a, other.b);

                if (
                    by <= reach &&
                    s * ol >= -reach &&
                    s * ol <= ol + reach &&
                    (!best || by < best.by)
                ) {
                    best = { at, by };
                }
            }

            if (best) {
                wall[end] = { x: round(best.at.x), y: round(best.at.y) };
            }
        }
    }

    return joined
        .filter((wall) => length(wall.a, wall.b) >= SHORTEST)
        .map((wall, i) =>
            wallItem(`dxf${i + 1}`, {
                storey,
                a: { x: round(wall.a.x), y: round(wall.a.y) },
                b: { x: round(wall.b.x), y: round(wall.b.y) },
                thickness: wall.thickness,
            }),
        );
}
