// A DXF read at its plainest: the file as its pairs of group code and value,
// and the curves it draws -- an arc, a circle, a polyline's curved segments
// (their bulge) -- as points along them. The laser's DXF in (features/cad/
// dxfIn.ts) and a floor plan's underlay to trace (features/floorplans/
// exchange/dxfUnderlay.ts) both read with these; each says how finely its
// curves are cut, in steps for a whole turn.

export type DxfPair = [number, string];

/** A DXF's lines two by two: each group code with its value. */
export const dxfPairs = (text: string): DxfPair[] => {
    const lines = text.split(/\r?\n/);
    const pairs: DxfPair[] = [];

    for (let at = 0; at + 1 < lines.length; at += 2) {
        pairs.push([Number(lines[at].trim()), lines[at + 1].trim()]);
    }

    return pairs;
};

/** Points round an arc, anticlockwise from `from` to `to` degrees (DXF's way), `perTurn` steps a whole turn. */
export const arcPoints = (
    cx: number,
    cy: number,
    r: number,
    from: number,
    to: number,
    perTurn: number,
): [number, number][] => {
    const sweep = ((to - from + 360) % 360 || 360) * (Math.PI / 180);
    const steps = Math.max(2, Math.ceil((perTurn * sweep) / (2 * Math.PI)));
    const start = (from * Math.PI) / 180;

    return Array.from({ length: steps + 1 }, (_, i) => {
        const a = start + (sweep * i) / steps;

        return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
    });
};

/** A polyline's points, each curved segment (its bulge) as an arc of `perTurn` steps a whole turn. */
export function withBulges(
    points: [number, number, number][],
    closed: boolean,
    perTurn: number,
): [number, number][] {
    const out: [number, number][] = [];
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
                Math.ceil((perTurn * Math.abs(angle)) / (2 * Math.PI)),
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
