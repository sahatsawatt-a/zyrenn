// An arm moved by its tip (#164): given where its tip should be, the
// joints that carry it -- those it hangs from, out from the base -- set so
// it gets there, each kept within its ends. Worked out from the pose the arm
// is in, so a tip dragged a little moves the arm a little, the same way
// round (an elbow up stays up). Where the tip can't get, it goes as near as
// it can, and says so.
import { Matrix4 } from 'three';
import { placeOf, poseBodies } from './kinematics';
import type { Rig, RigJoint, RigTip, Vec3 } from './rig';
import { within } from './rig';

export type Reach = {
    /** Every joint's value: those of the chain set, the rest as they were. */
    values: Record<string, number>;
    /** Where the tip is then, in the design's units. */
    at: Vec3;
    /** How far from where it should be, in the design's units. */
    off: number;
    /** Whether it got there: within half a millimetre. */
    reached: boolean;
};

/** The joints that move a body, from the base out: those it hangs from, and its own. Wheels left out. */
export function chainOf(rig: Rig, joint: string | null): RigJoint[] {
    const byName = new Map(rig.joints.map((each) => [each.name, each]));
    const chain: RigJoint[] = [];

    for (
        let at = joint ? byName.get(joint) : undefined;
        at && chain.length <= rig.joints.length;
        at = at.parent ? byName.get(at.parent) : undefined
    ) {
        if (at.kind !== 'wheel') {
            chain.unshift(at);
        }
    }

    return chain;
}

/** Where a tip is with the joints at these values, in the design's units. */
export function tipAt(
    rig: Rig,
    tip: RigTip,
    values: Record<string, number>,
): Vec3 {
    const placed = poseBodies(rig, values);

    return placeOf(placed.get(tip.on ?? '') ?? new Matrix4(), tip.at);
}

const minus = (a: Vec3, b: Vec3): Vec3 => [
    a[0] - b[0],
    a[1] - b[1],
    a[2] - b[2],
];
const length = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);

/** A 3 × 3 system solved: m x = b. */
function solve3(m: number[][], b: Vec3): Vec3 {
    const [[a, c, d], [e, f, g], [h, i, j]] = m;
    const det = a * (f * j - g * i) - c * (e * j - g * h) + d * (e * i - f * h);

    if (Math.abs(det) < 1e-12) {
        return [0, 0, 0];
    }

    const column = (k: number) => {
        const n = m.map((row, r) =>
            row.map((value, s) => (s === k ? b[r] : value)),
        );
        const [[p, q, r], [s, t, u], [v, w, x]] = n;

        return (
            (p * (t * x - u * w) - q * (s * x - u * v) + r * (s * w - t * v)) /
            det
        );
    };

    return [column(0), column(1), column(2)];
}

/**
 * The joints set to bring the tip to `target`: damped least squares on the
 * chain, each step no larger than a few degrees, each joint kept within its
 * ends. The nearest it came, whether or not it got there.
 */
export function reach(
    rig: Rig,
    tip: RigTip,
    target: Vec3,
    from: Record<string, number>,
    iterations = 200,
): Reach {
    const first = reachFrom(rig, tip, target, from, iterations);

    if (first.reached) {
        return first;
    }

    // Not got there from where it is (an elbow bent the way its ends don't
    // allow, say): tried again from the middle of each joint's travel, and
    // from a quarter either side -- kept only when clearly nearer, so a tip
    // dragged out of reach doesn't flip the arm from one pose to another
    const chain = chainOf(rig, tip.on);
    const clearly = 5 / (rig.mm || 1);
    let best = first;

    for (const share of [0.5, 0.25, 0.75]) {
        const seed = { ...from };

        for (const joint of chain) {
            seed[joint.name] = joint.from + (joint.to - joint.from) * share;
        }

        const got = reachFrom(rig, tip, target, seed, iterations);

        if (got.reached || got.off < best.off - clearly) {
            best = got;
        }

        if (best.reached) {
            break;
        }
    }

    return best;
}

function reachFrom(
    rig: Rig,
    tip: RigTip,
    target: Vec3,
    from: Record<string, number>,
    iterations: number,
): Reach {
    const chain = chainOf(rig, tip.on);
    // Half a millimetre, in the design's units
    const near = 0.5 / (rig.mm || 1);
    let values = { ...from };
    let at = tipAt(rig, tip, values);
    let best: Reach = {
        values,
        at,
        off: length(minus(target, at)),
        reached: false,
    };

    if (!chain.length) {
        return { ...best, reached: best.off <= near };
    }

    // Damping, about a centimetre: steady near where the arm can't bend further
    let damping = (10 / (rig.mm || 1)) ** 2;
    let stuck = 0;

    for (let round = 0; round < iterations && best.off > near; round++) {
        const error = minus(target, at);
        // How the tip moves for a little of each joint: per radian, or per unit slid
        const columns = chain.map((joint) => {
            const hinge = joint.kind === 'hinge';
            const little = hinge ? 0.25 : 0.25 / (rig.mm || 1);
            const nudged = {
                ...values,
                [joint.name]: (values[joint.name] ?? 0) + little,
            };
            const moved = minus(tipAt(rig, tip, nudged), at);
            const per = hinge ? (little * Math.PI) / 180 : little;

            return moved.map((each) => each / per) as Vec3;
        });

        // (J Jᵀ + λ² I) y = e, then Δ = Jᵀ y: degrees for a hinge, units for a slide
        const jjt = [0, 1, 2].map((r) =>
            [0, 1, 2].map(
                (c) =>
                    columns.reduce((sum, col) => sum + col[r] * col[c], 0) +
                    (r === c ? damping : 0),
            ),
        );
        const y = solve3(jjt, error);
        const step = chain.map((joint, k) => {
            const raw =
                columns[k][0] * y[0] +
                columns[k][1] * y[1] +
                columns[k][2] * y[2];

            return joint.kind === 'hinge' ? (raw * 180) / Math.PI : raw;
        });
        // The whole step made smaller, the same way, so none goes past 15° or a tenth of its travel
        let scale = Math.min(
            1,
            ...chain.map((joint, k) => {
                const most =
                    joint.kind === 'hinge'
                        ? 15
                        : Math.max(1e-6, (joint.to - joint.from) / 10);

                return Math.abs(step[k]) > most ? most / Math.abs(step[k]) : 1;
            }),
        );
        let moved = false;

        // Halved till it brings the tip nearer
        for (let tries = 0; tries < 6 && !moved; tries++, scale /= 2) {
            const next = { ...values };

            chain.forEach((joint, k) => {
                next[joint.name] = within(
                    joint,
                    (values[joint.name] ?? 0) + step[k] * scale,
                );
            });

            const nextAt = tipAt(rig, tip, next);
            const off = length(minus(target, nextAt));

            if (off < best.off - near / 100) {
                values = next;
                at = nextAt;
                best = { values: next, at: nextAt, off, reached: false };
                moved = true;
            }
        }

        if (moved) {
            stuck = 0;
            damping = Math.max(damping / 2, (1 / (rig.mm || 1)) ** 2);
        } else if (++stuck > 4) {
            // Nothing brings it nearer: against its ends, or as far as it reaches
            break;
        } else {
            // Steadier: smaller steps, more along the way the tip can go
            damping *= 4;
        }
    }

    return { ...best, reached: best.off <= near };
}
