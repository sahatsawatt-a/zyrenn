// A part laid flat to print (#157): turned to stand on its biggest flat
// face -- one it can stand on, with nothing of it below that face -- then
// moved to stand on z 0, its middle on x 0, y 0.
import type { MeshData } from '../engine/build';
import type { Vec3 } from './steps';

type Face = { normal: Vec3; reach: number; area: number };

const cross = (a: Vec3, b: Vec3): Vec3 => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
];

/** Its flat faces, each a plane: its way out, how far out along it, how big. */
export function flatFaces(mesh: MeshData): Face[] {
    const p = mesh.positions;
    const faces = new Map<string, Face>();
    let size = 0;

    for (let i = 0; i < p.length; i++) {
        size = Math.max(size, Math.abs(p[i]));
    }

    const step = Math.max(size, 1) * 1e-4;

    for (let t = 0; t < mesh.index.length; t += 3) {
        const [a, b, c] = [0, 1, 2].map((k) => mesh.index[t + k] * 3);
        const u: Vec3 = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]];
        const v: Vec3 = [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]];
        const n = cross(u, v);
        const twice = Math.hypot(...n);

        if (twice < 1e-12) {
            continue;
        }

        const normal = n.map((x) => x / twice) as Vec3;
        const reach =
            normal[0] * p[a] + normal[1] * p[a + 1] + normal[2] * p[a + 2];
        // Faces of one plane share a key: their way out to a thousandth,
        // how far out to a ten-thousandth of the part's size
        const key = `${normal.map((x) => Math.round(x * 1000)).join(',')}|${Math.round(reach / step)}`;
        const face = faces.get(key);

        if (face) {
            face.area += twice / 2;
        } else {
            faces.set(key, { normal, reach, area: twice / 2 });
        }
    }

    return [...faces.values()].sort((a, b) => b.area - a.area);
}

/** The biggest face it can stand on: nothing of it further out than that face. */
export function standingFace(mesh: MeshData): Face | null {
    const p = mesh.positions;
    let size = 0;

    for (let i = 0; i < p.length; i++) {
        size = Math.max(size, Math.abs(p[i]));
    }

    const slack = Math.max(size, 1) * 1e-4;

    for (const face of flatFaces(mesh)) {
        const [x, y, z] = face.normal;
        let outside = false;

        for (const v of mesh.index) {
            if (
                x * p[v * 3] + y * p[v * 3 + 1] + z * p[v * 3 + 2] >
                face.reach + slack
            ) {
                outside = true;
                break;
            }
        }

        if (!outside) {
            return face;
        }
    }

    return null;
}

/** The turn that takes `from` (a unit) to straight down, as a 3 × 3, rows. */
export function turnDown(from: Vec3): number[][] {
    const down: Vec3 = [0, 0, -1];
    const axis = cross(from, down);
    const sin = Math.hypot(...axis);
    const cos = -from[2];

    if (sin < 1e-9) {
        // Already down; or straight up, turned over about x
        return cos > 0
            ? [
                  [1, 0, 0],
                  [0, 1, 0],
                  [0, 0, 1],
              ]
            : [
                  [1, 0, 0],
                  [0, -1, 0],
                  [0, 0, -1],
              ];
    }

    const [kx, ky, kz] = axis.map((a) => a / sin);
    const t = 1 - cos;

    // Rodrigues: about the axis between them, by the angle between them
    return [
        [cos + kx * kx * t, kx * ky * t - kz * sin, kx * kz * t + ky * sin],
        [ky * kx * t + kz * sin, cos + ky * ky * t, ky * kz * t - kx * sin],
        [kz * kx * t - ky * sin, kz * ky * t + kx * sin, cos + kz * kz * t],
    ];
}

/** A mesh laid flat on its biggest face, on z 0, its middle on x 0, y 0. */
export function layFlat(mesh: MeshData): MeshData {
    const face = standingFace(mesh);
    const turn = turnDown(face?.normal ?? [0, 0, -1]);
    const p = mesh.positions;
    const positions = new Float32Array(p.length);
    const min: Vec3 = [Infinity, Infinity, Infinity];
    const max: Vec3 = [-Infinity, -Infinity, -Infinity];

    for (let i = 0; i < p.length; i += 3) {
        for (let r = 0; r < 3; r++) {
            const value =
                turn[r][0] * p[i] +
                turn[r][1] * p[i + 1] +
                turn[r][2] * p[i + 2];
            positions[i + r] = value;
        }
    }

    for (const v of mesh.index) {
        for (let k = 0; k < 3; k++) {
            min[k] = Math.min(min[k], positions[v * 3 + k]);
            max[k] = Math.max(max[k], positions[v * 3 + k]);
        }
    }

    const shift = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, min[2]];

    for (let i = 0; i < positions.length; i += 3) {
        positions[i] -= shift[0];
        positions[i + 1] -= shift[1];
        positions[i + 2] -= shift[2];
    }

    return { positions, index: mesh.index };
}

/** A mesh's size along x, y and z, by the points its triangles use. */
export function extentOf(mesh: MeshData): Vec3 {
    const min: Vec3 = [Infinity, Infinity, Infinity];
    const max: Vec3 = [-Infinity, -Infinity, -Infinity];

    for (const v of mesh.index) {
        for (let k = 0; k < 3; k++) {
            min[k] = Math.min(min[k], mesh.positions[v * 3 + k]);
            max[k] = Math.max(max[k], mesh.positions[v * 3 + k]);
        }
    }

    return min[0] === Infinity
        ? [0, 0, 0]
        : [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
}
