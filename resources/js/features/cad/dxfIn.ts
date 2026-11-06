import type { LaserOp } from './context';
import type { Contour, Outlines } from './outline';
import type { Brought } from './svgIn';

// A DXF drawn elsewhere (or Zyrenn's own, sent back), read in as outlines in
// millimetres: its lines, polylines (old and light, curved segments too),
// circles and arcs, in the units its header gives. What each is for comes
// from its layer when that is named so (CUT, SCORE, ENGRAVE, as Zyrenn's own
// files are), else from its colour: red is cut, blue scored; anything else is
// cut. A DXF counts upwards, so it is turned over on a sheet `height` tall:
// a file this drawing sent out comes back where it was.

/** Millimetres in one of each $INSUNITS. */
const UNITS: Record<number, number> = {
    0: 1,
    1: 25.4,
    2: 304.8,
    4: 1,
    5: 10,
    6: 1000,
};

/** Steps for a whole turn of a circle or a curved segment. */
const ROUND = 72;

type Pair = [number, string];

const pairsOf = (text: string): Pair[] => {
    const lines = text.split(/\r?\n/);
    const pairs: Pair[] = [];

    for (let at = 0; at + 1 < lines.length; at += 2) {
        pairs.push([Number(lines[at].trim()), lines[at + 1].trim()]);
    }

    return pairs;
};

/** What a shape is for, by its layer's name or else its colour (ACI). */
export function dxfOpOf(layer = '', colour?: number): LaserOp {
    const named = layer.toUpperCase();

    if (named.includes('ENGRAV')) {
        return 'engrave';
    }

    if (named.includes('SCORE') || named.includes('FOLD')) {
        return 'score';
    }

    if (named.includes('CUT')) {
        return 'cut';
    }

    return colour === 5 ? 'score' : 'cut';
}

/** Points along a circle's arc, counter-clockwise from `from` to `to` degrees. */
const arcPoints = (
    cx: number,
    cy: number,
    r: number,
    from: number,
    to: number,
): Contour => {
    const sweep = ((to - from + 360) % 360 || 360) * (Math.PI / 180);
    const steps = Math.max(2, Math.ceil((ROUND * sweep) / (2 * Math.PI)));
    const start = (from * Math.PI) / 180;

    return Array.from({ length: steps + 1 }, (_, i) => {
        const a = start + (sweep * i) / steps;

        return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
    });
};

/** A polyline's points, each curved segment (its bulge) as an arc. */
function withBulges(
    points: [number, number, number][],
    closed: boolean,
): Contour {
    const out: Contour = [];
    const count = closed ? points.length : points.length - 1;

    for (let i = 0; i < count; i++) {
        const [x1, y1, bulge] = points[i];
        const [x2, y2] = points[(i + 1) % points.length];
        out.push([x1, y1]);

        if (Math.abs(bulge) > 1e-9) {
            // The included angle is 4·atan(bulge); the centre is off the chord's middle
            const angle = 4 * Math.atan(bulge);
            const chord = Math.hypot(x2 - x1, y2 - y1);
            const r = chord / (2 * Math.sin(Math.abs(angle) / 2));
            const [mx, my] = [(x1 + x2) / 2, (y1 + y2) / 2];
            const off =
                Math.sqrt(Math.max(0, r * r - (chord / 2) ** 2)) *
                Math.sign(bulge) *
                (Math.abs(angle) > Math.PI ? -1 : 1);
            const [ux, uy] = [-(y2 - y1) / chord, (x2 - x1) / chord];
            const [cx, cy] = [mx + ux * off, my + uy * off];
            const a1 = Math.atan2(y1 - cy, x1 - cx);
            const steps = Math.max(
                2,
                Math.ceil((ROUND * Math.abs(angle)) / (2 * Math.PI)),
            );

            for (let s = 1; s < steps; s++) {
                const a = a1 + (angle * s) / steps;
                out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
            }
        }
    }

    if (!closed && points.length) {
        const last = points[points.length - 1];
        out.push([last[0], last[1]]);
    }

    return out;
}

/**
 * The DXF's shapes as outlines in millimetres, turned over on a sheet
 * `height` mm tall, by what each is for. Splines, ellipses, text and blocks
 * aren't read.
 */
export function readDxf(text: string, height: number): Brought[] {
    const pairs = pairsOf(text);

    if (!pairs.some(([code, value]) => code === 0 && value === 'SECTION')) {
        throw new Error('That isn’t a DXF file.');
    }

    const unitsAt = pairs.findIndex(
        ([code, value]) => code === 9 && value === '$INSUNITS',
    );
    const scale =
        UNITS[unitsAt >= 0 ? Number(pairs[unitsAt + 1]?.[1]) : 4] ?? 1;
    const found = new Map<LaserOp, Outlines>();
    const keep = (op: LaserOp, contour: Contour, closed: boolean) => {
        if (contour.length < 2) {
            return;
        }

        const placed = contour.map(([x, y]): [number, number] => [
            x * scale,
            height - y * scale,
        ]);
        const kept = found.get(op) ?? { closed: [], open: [] };
        (closed ? kept.closed : kept.open).push(placed);
        found.set(op, kept);
    };

    // Only what is drawn: the ENTITIES section
    const start = pairs.findIndex(
        ([code, value], at) =>
            code === 2 &&
            value === 'ENTITIES' &&
            pairs[at - 1]?.[1] === 'SECTION',
    );
    let at = start < 0 ? pairs.length : start + 1;
    let polyline: {
        op: LaserOp;
        closed: boolean;
        points: [number, number, number][];
    } | null = null;

    while (at < pairs.length) {
        const [, kind] = pairs[at];

        if (kind === 'ENDSEC') {
            break;
        }

        // One entity's own pairs, up to the next 0
        const fields: Pair[] = [];
        at++;

        while (at < pairs.length && pairs[at][0] !== 0) {
            fields.push(pairs[at]);
            at++;
        }

        const one = (code: number) => fields.find(([c]) => c === code)?.[1];
        const num = (code: number) => Number(one(code) ?? 0);
        const op = dxfOpOf(
            one(8),
            one(62) === undefined ? undefined : Number(one(62)),
        );

        switch (kind) {
            case 'LINE':
                keep(
                    op,
                    [
                        [num(10), num(20)],
                        [num(11), num(21)],
                    ],
                    false,
                );
                break;
            case 'CIRCLE': {
                const ring = arcPoints(num(10), num(20), num(40), 0, 360);
                keep(op, ring.slice(0, -1), true);
                break;
            }
            case 'ARC':
                keep(
                    op,
                    arcPoints(num(10), num(20), num(40), num(50), num(51)),
                    false,
                );
                break;
            case 'LWPOLYLINE': {
                const points: [number, number, number][] = [];

                for (const [code, value] of fields) {
                    if (code === 10) {
                        points.push([Number(value), 0, 0]);
                    } else if (code === 20 && points.length) {
                        points[points.length - 1][1] = Number(value);
                    } else if (code === 42 && points.length) {
                        points[points.length - 1][2] = Number(value);
                    }
                }

                const closed = (num(70) & 1) === 1;
                keep(op, withBulges(points, closed), closed);
                break;
            }
            case 'POLYLINE':
                polyline = { op, closed: (num(70) & 1) === 1, points: [] };
                break;
            case 'VERTEX':
                polyline?.points.push([num(10), num(20), num(42)]);
                break;
            case 'SEQEND':
                if (polyline) {
                    keep(
                        polyline.op,
                        withBulges(polyline.points, polyline.closed),
                        polyline.closed,
                    );
                    polyline = null;
                }
                break;
        }
    }

    return [...found].map(([op, outlines]) => ({ op, outlines }));
}
