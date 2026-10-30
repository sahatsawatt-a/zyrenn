// A round wire or rod laid along a curve: a straight cylinder, cut into
// thin slices along its length, each point of it moved onto the curve --
//
//     p = C(s) + x·N(s) + y·B(s)
//
// where s is how far along (the point's height up the straight one), C the
// curve, and N and B point across it. N is carried along the curve without
// turning about it (parallel transport, by two reflections a step: Wang et
// al., "Computation of Rotation Minimizing Frames", 2008), so the wire does
// not twist; B = T × N. The curve is a smooth one through given points
// (centripetal Catmull-Rom, which makes no loops or cusps between them) or a
// helix, sampled finely; the slices fall where the curve bends.

export type Vec3 = [number, number, number];

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
];
const length = (a: Vec3) => Math.sqrt(dot(a, a));
const unit = (a: Vec3): Vec3 => scale(a, 1 / (length(a) || 1));
const mix = (a: Vec3, b: Vec3, t: number): Vec3 =>
    add(scale(a, 1 - t), scale(b, t));

/**
 * Points close together along a smooth curve through `points`, in order:
 * centripetal Catmull-Rom, its ends carried on as straight as they go.
 */
export function through(points: Vec3[], perSpan = 64): Vec3[] {
    for (let i = 1; i < points.length; i++) {
        if (length(sub(points[i], points[i - 1])) < 1e-9) {
            throw new Error(`its points ${i} and ${i + 1} are the same`);
        }
    }

    if (points.length === 2) {
        return points;
    }

    const last = points.length - 1;
    // One more at each end, as far again the way it was going
    const all = [
        sub(scale(points[0], 2), points[1]),
        ...points,
        sub(scale(points[last], 2), points[last - 1]),
    ];
    const path: Vec3[] = [points[0]];

    for (let i = 1; i < all.length - 2; i++) {
        const [p0, p1, p2, p3] = all.slice(i - 1, i + 3);
        // Knots apart by the square root of the distance: centripetal
        const t1 = Math.sqrt(length(sub(p1, p0)));
        const t2 = t1 + Math.sqrt(length(sub(p2, p1)));
        const t3 = t2 + Math.sqrt(length(sub(p3, p2)));

        for (let n = 1; n <= perSpan; n++) {
            const t = t1 + ((t2 - t1) * n) / perSpan;
            const a1 = mix(p0, p1, t / t1);
            const a2 = mix(p1, p2, (t - t1) / (t2 - t1));
            const a3 = mix(p2, p3, (t - t2) / (t3 - t2));
            const b1 = mix(a1, a2, t / t2);
            const b2 = mix(a2, a3, (t - t1) / (t3 - t1));

            path.push(mix(b1, b2, (t - t1) / (t2 - t1)));
        }
    }

    return path;
}

/**
 * Points close together along a helix round the z axis, rising from
 * `bottom` to `top` in `turns` turns: `radius` out to the wire's middle at
 * the bottom, `radiusTop` at the top -- the same, or less for a cone.
 */
export function helix(
    radius: number,
    radiusTop: number,
    bottom: number,
    top: number,
    turns: number,
    perTurn = 96,
): Vec3[] {
    const steps = Math.max(2, Math.ceil(turns * perTurn));

    return Array.from({ length: steps + 1 }, (_, n) => {
        const angle = (2 * Math.PI * turns * n) / steps;
        const out = radius + ((radiusTop - radius) * n) / steps;

        return [
            out * Math.cos(angle),
            out * Math.sin(angle),
            bottom + ((top - bottom) * n) / steps,
        ];
    });
}

export type Sweep = {
    /** How long the curve is. */
    length: number;
    /** The most it bends: one over the radius of its tightest turn. */
    sharpest: number;
    /** Where a point of the straight cylinder (x, y across; z along) goes. */
    place: (x: number, y: number, z: number) => Vec3;
};

/** A curve, as points close together, made ready to lay a wire along. */
export function sweep(path: Vec3[]): Sweep {
    const along = [0];

    for (let i = 1; i < path.length; i++) {
        along.push(along[i - 1] + length(sub(path[i], path[i - 1])));
    }

    // Which way it goes at each point: towards the next, and from the last
    const tangents = path.map((_, i) =>
        unit(
            sub(
                path[Math.min(i + 1, path.length - 1)],
                path[Math.max(i - 1, 0)],
            ),
        ),
    );

    // Across it at the start: whichever axis lies least along it, made square to it
    const t0 = tangents[0];
    const axis: Vec3 =
        Math.abs(t0[0]) <= Math.abs(t0[1]) && Math.abs(t0[0]) <= Math.abs(t0[2])
            ? [1, 0, 0]
            : Math.abs(t0[1]) <= Math.abs(t0[2])
              ? [0, 1, 0]
              : [0, 0, 1];
    const normals: Vec3[] = [unit(sub(axis, scale(t0, dot(axis, t0))))];
    let sharpest = 0;

    for (let i = 0; i < path.length - 1; i++) {
        const step = sub(path[i + 1], path[i]);
        const c1 = dot(step, step);
        const r = normals[i];
        const t = tangents[i];
        // Reflected in the plane square to the step, then in the one that
        // brings the tangent round to the next
        const rL = sub(r, scale(step, (2 / c1) * dot(step, r)));
        const tL = sub(t, scale(step, (2 / c1) * dot(step, t)));
        const v2 = sub(tangents[i + 1], tL);
        const c2 = dot(v2, v2);

        normals.push(
            unit(c2 < 1e-12 ? rL : sub(rL, scale(v2, (2 / c2) * dot(v2, rL)))),
        );

        const turned = Math.acos(
            Math.min(1, Math.max(-1, dot(t, tangents[i + 1]))),
        );
        // Turned that much over the step from one point to the next
        sharpest = Math.max(sharpest, turned / Math.sqrt(c1));
    }

    const total = along[along.length - 1];

    const place = (x: number, y: number, z: number): Vec3 => {
        const s = Math.min(Math.max(z, 0), total);
        // The last point not past s
        let low = 0;
        let high = along.length - 1;

        while (high - low > 1) {
            const middle = (low + high) >> 1;

            if (along[middle] <= s) {
                low = middle;
            } else {
                high = middle;
            }
        }

        const k = (s - along[low]) / (along[high] - along[low] || 1);
        const point = mix(path[low], path[high], k);
        const tangent = unit(mix(tangents[low], tangents[high], k));
        const normal = unit(mix(normals[low], normals[high], k));
        const binormal = cross(tangent, normal);

        return add(point, add(scale(normal, x), scale(binormal, y)));
    };

    return { length: total, sharpest, place };
}
