// A design ready to make (#157): every part that isn't bought -- not a
// library part ("component system:…"), not a ghost, not a hole -- built on
// its own with the holes that cut it, each laid flat on its biggest face to
// print. Lines of one colour whose solids overlap are one thing made (a
// body and the boss sunk into it); copies the same to the hundredth of a
// millimetre (a repeat, a mirror) are one, counted. A thin part that is the
// same all the way through -- a plate, with or without holes -- can be cut
// from a sheet instead: its outline and holes come with it, for Laser CAD.
import type { Manifold } from 'manifold-3d/manifold';
import type { Components, MeshData } from '../engine/build';
import { buildDesign, seenThrough } from '../engine/build';
import { loadManifold } from '../engine/manifold';
import type { Part } from '../lang/evaluate';
import { SYSTEM } from '../system';
import { extentOf, layFlat } from './flat';
import type { Vec3 } from './steps';

/** Thinner than this, in mm, and a part the same all through is cut, not printed. */
export const THINNEST_PLATE = 6;

export type Contour = [number, number][];

/** A part cut from a sheet: how thick, and its outline and holes seen from above, mm. */
export type Plate = { thickness: number; outline: Contour[] };

export type ToMake = {
    name: string;
    /** How many of it the design has. */
    count: number;
    /** Laid flat, in millimetres. */
    mesh: MeshData;
    /** Its size laid flat, mm. */
    size: Vec3;
    /** One of it, mm³. */
    volume: number;
    color: string | null;
    plate: Plate | null;
};

/** Whether a part is made rather than bought: drawn here, or a design of one's own. */
export const isMade = (part: Part) =>
    !part.hole &&
    !part.ghost &&
    !(part.shape.kind === 'component' && part.shape.ref.startsWith(SYSTEM));

/** The part's file name: its name, and how many when more than one. */
export const madeName = (made: Pick<ToMake, 'name' | 'count'>) =>
    made.count > 1 ? `${made.name} × ${made.count}` : made.name;

type Keep = <T extends { delete: () => void }>(m: T) => T;

/**
 * Whether a laid-flat part is a plate: thin, and the same all through -- its
 * volume its middle's outline times its thickness. Its outline is that
 * middle, holes and all.
 */
export async function plateOf(
    flat: MeshData,
    thinnest = THINNEST_PLATE,
): Promise<Plate | null> {
    const [, , thickness] = extentOf(flat);

    if (thickness <= 0 || thickness > thinnest + 1e-6) {
        return null;
    }

    const wasm = await loadManifold();
    const made: { delete: () => void }[] = [];
    const keep: Keep = (m) => (made.push(m), m);

    try {
        const mesh = new wasm.Mesh({
            numProp: 3,
            vertProperties: flat.positions,
            triVerts: flat.index,
        });
        mesh.merge();
        const solid = keep(new wasm.Manifold(mesh));
        const middle = keep(solid.slice(thickness / 2));
        const area = middle.area();
        const volume = solid.volume();

        if (!area || Math.abs(volume - area * thickness) > volume * 0.02) {
            return null;
        }

        return {
            thickness: Math.round(thickness * 100) / 100,
            outline: middle
                .toPolygons()
                .map((polygon) =>
                    polygon.map(([x, y]) => [x, y] as [number, number]),
                ),
        };
    } finally {
        for (const m of made.reverse()) {
            m.delete();
        }
    }
}

/** A solid's triangles, in mm. */
const meshIn = (solid: Manifold): MeshData => {
    const mesh = solid.getMesh();
    const count = mesh.vertProperties.length / mesh.numProp;
    const positions = new Float32Array(count * 3);

    for (let i = 0; i < count; i++) {
        for (let k = 0; k < 3; k++) {
            positions[i * 3 + k] = mesh.vertProperties[i * mesh.numProp + k];
        }
    }

    return { positions, index: new Uint32Array(mesh.triVerts) };
};

/** What tells copies apart: their size each way and how much of them, to a hundredth. */
const likeness = (solid: Manifold) => {
    const { min, max } = solid.boundingBox();
    const r = (n: number) => Math.round(n * 100) / 100;

    return [
        ...[0, 1, 2].map((k) => r(max[k] - min[k])),
        Math.round(solid.volume()),
        Math.round(solid.surfaceArea()),
    ].join('|');
};

/**
 * The parts of a design to make: each at its own place in the list it is
 * built in, with the holes after it, so each is cut as the design cuts it.
 */
export async function partsToMake(
    parts: Part[],
    mmPerUnit = 1,
    components: Components = {},
): Promise<ToMake[]> {
    const wasm = await loadManifold();
    const made: { delete: () => void }[] = [];
    const keep: Keep = (m) => (made.push(m), m);

    try {
        // Each made line built with the holes after it, in millimetres
        const lines: { part: Part; solid: Manifold }[] = [];

        for (const [at, part] of parts.entries()) {
            if (!isMade(part)) {
                continue;
            }

            const own = [
                { ...part, hole: false },
                ...parts.slice(at + 1).filter((later) => later.hole),
            ];
            const built = await buildDesign(own, mmPerUnit, components);

            if (!built.solid) {
                continue;
            }

            const mesh = new wasm.Mesh({
                numProp: 3,
                vertProperties: built.solid.positions,
                triVerts: built.solid.index,
            });
            mesh.merge();
            const solid = keep(new wasm.Manifold(mesh));
            lines.push({
                part,
                solid: mmPerUnit === 1 ? solid : keep(solid.scale(mmPerUnit)),
            });
        }

        // Lines of one colour whose solids overlap are one thing
        const group = lines.map((_, i) => i);
        const root = (i: number): number =>
            group[i] === i ? i : (group[i] = root(group[i]));

        for (let i = 0; i < lines.length; i++) {
            for (let j = i + 1; j < lines.length; j++) {
                if (
                    (lines[i].part.color ?? '') !== (lines[j].part.color ?? '')
                ) {
                    continue;
                }

                const [a, b] = [
                    lines[i].solid.boundingBox(),
                    lines[j].solid.boundingBox(),
                ];
                const apart = [0, 1, 2].some(
                    (k) => a.max[k] <= b.min[k] || b.max[k] <= a.min[k],
                );

                if (apart) {
                    continue;
                }

                const shared = keep(
                    wasm.Manifold.intersection(lines[i].solid, lines[j].solid),
                );

                if (
                    shared.volume() >
                    1e-6 *
                        Math.min(
                            lines[i].solid.volume(),
                            lines[j].solid.volume(),
                        )
                ) {
                    group[root(j)] = root(i);
                }
            }
        }

        const groups = new Map<number, typeof lines>();

        lines.forEach((line, i) => {
            const at = root(i);
            groups.set(at, [...(groups.get(at) ?? []), line]);
        });

        const result: ToMake[] = [];

        for (const members of groups.values()) {
            const whole =
                members.length === 1
                    ? members[0].solid
                    : keep(wasm.Manifold.union(members.map((m) => m.solid)));
            const name = members.map((m) => m.part.name).join(' + ');
            // Its pieces, the same ones counted together: copies
            const alike = new Map<string, Manifold[]>();

            for (const piece of whole.decompose()) {
                keep(piece);
                const key = likeness(piece);
                alike.set(key, [...(alike.get(key) ?? []), piece]);
            }

            const kinds = [...alike.values()];

            for (const [k, same] of kinds.entries()) {
                const flat = layFlat(meshIn(same[0]));

                result.push({
                    name: kinds.length > 1 ? `${name} ${k + 1}` : name,
                    count: same.length,
                    mesh: flat,
                    size: extentOf(flat),
                    volume: same[0].volume(),
                    color: members[0].part.color,
                    plate: await plateOf(flat),
                });
            }
        }

        return result;
    } finally {
        for (const m of made.reverse()) {
            m.delete();
        }
    }
}

/** What a sheet is called that a part's colour says it is cut from. */
export const sheetMaterial = (color: string | null) =>
    seenThrough(color) ? 'acrylic' : 'plywood';
