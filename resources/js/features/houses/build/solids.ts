// The house's solids, made with Manifold in board units and turned into
// three's meshes in metres; the sizes every part of the build shares, and
// the kit of Manifold helpers one build uses (each thing made kept, to let
// go of when the build is done).
import type { ManifoldToplevel } from 'manifold-3d/manifold';
import { BufferAttribute, BufferGeometry, Mesh } from 'three';
import type { Material, Object3D } from 'three';
import type { Polygon } from '@/features/floorplans/geometry';
import type {
    PlanItem,
    PlanSettings,
    Point,
} from '@/features/floorplans/model';
import type { HouseMaterials } from '../materials';
import { metreUv } from '../materials';

export type Solid = InstanceType<ManifoldToplevel['Manifold']>;
export type Section = InstanceType<ManifoldToplevel['CrossSection']>;

/** The floor's finish, under which the walls start, board units (cm). */
export const FINISH = 2;
/** The concrete slab under a storey's floors, board units. */
export const SLAB = 15;
/** A room's own ceiling, built inside a taller hall: its lid, board units. */
export const LID = 10;
/** A pitched roof's covering, measured straight up, board units. */
export const ROOF_THICKNESS = 12;
/** A flat roof's slab, and its parapet's height and thickness, board units. */
export const FLAT_SLAB = 20;
export const PARAPET = 30;
export const PARAPET_THICK = 15;

export const RAD = Math.PI / 180;
export const M = 0.01;

/** What one build makes its solids with, and the materials and settings it builds to. */
export type Kit = {
    wasm: ManifoldToplevel;
    m: HouseMaterials;
    settings: PlanSettings;
    /** Everything made, to let go of when the build is done. */
    made: { delete(): void }[];
    keep: <T extends { delete(): void }>(thing: T) => T;
    section: (polygons: Polygon[]) => Section;
    /** A section stood up from z0 to z1 (board units). */
    prism: (shape: Section, z0: number, z1: number) => Solid;
    union: (solids: Solid[]) => Solid;
    unionSections: (sections: Section[]) => Section;
};

export function kitOf(
    wasm: ManifoldToplevel,
    m: HouseMaterials,
    settings: PlanSettings,
): Kit {
    const made: { delete(): void }[] = [];
    const keep = <T extends { delete(): void }>(thing: T): T => (
        made.push(thing),
        thing
    );
    const section = (polygons: Polygon[]): Section =>
        keep(
            wasm.CrossSection.ofPolygons(
                polygons.map((polygon) =>
                    polygon.map((p) => [p.x, p.y] as [number, number]),
                ),
                'NonZero',
            ),
        );
    /** A section stood up from z0 to z1 (board units). */
    const prism = (shape: Section, z0: number, z1: number): Solid =>
        keep(
            keep(shape.extrude(Math.max(z1 - z0, 0.01))).translate([0, 0, z0]),
        );
    const union = (solids: Solid[]): Solid =>
        solids.length === 1 ? solids[0] : keep(wasm.Manifold.union(solids));
    const unionSections = (sections: Section[]): Section =>
        sections.length === 1
            ? sections[0]
            : keep(wasm.CrossSection.union(sections));

    return {
        wasm,
        m,
        settings,
        made,
        keep,
        section,
        prism,
        union,
        unionSections,
    };
}

export const toPlanMetres = (polygon: Polygon): Polygon =>
    polygon.map((p) => ({ x: p.x * M, y: p.y * M }));

/** An item's box corners on the plan, turned about its x, y as the board turns it. */
export function boxCorners(
    item: Pick<PlanItem, 'x' | 'y' | 'width' | 'height' | 'rotation'>,
): Polygon {
    const r = (item.rotation || 0) * RAD;
    const c = Math.cos(r);
    const s = Math.sin(r);
    const corner = (u: number, v: number): Point => ({
        x: item.x + u * c - v * s,
        y: item.y + u * s + v * c,
    });

    return [
        corner(0, 0),
        corner(item.width, 0),
        corner(item.width, item.height),
        corner(0, item.height),
    ];
}

/**
 * A solid's triangles as three's coordinates in metres, each with its own
 * three corners: Manifold's z (up) becomes three's y, its y three's z -- a
 * mirror, so each triangle's corners are taken the other way round to keep
 * its face outward.
 */
export function soup(solid: Solid): Float32Array {
    const mesh = solid.getMesh();
    const n = mesh.numProp;
    const v = mesh.vertProperties;
    const t = mesh.triVerts;
    const out = new Float32Array(t.length * 3);

    for (let i = 0; i < t.length; i += 3) {
        const corners = [t[i], t[i + 2], t[i + 1]];

        for (let k = 0; k < 3; k++) {
            const at = corners[k] * n;
            const o = (i + k) * 3;
            out[o] = v[at] * M;
            out[o + 1] = v[at + 2] * M;
            out[o + 2] = v[at + 1] * M;
        }
    }

    return out;
}

/** A triangle's middle and its face's normal, three's coordinates. */
export function faceOf(positions: Float32Array, tri: number) {
    const o = tri * 9;
    const ax = positions[o];
    const ay = positions[o + 1];
    const az = positions[o + 2];
    const ux = positions[o + 3] - ax;
    const uy = positions[o + 4] - ay;
    const uz = positions[o + 5] - az;
    const vx = positions[o + 6] - ax;
    const vy = positions[o + 7] - ay;
    const vz = positions[o + 8] - az;
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const twice = Math.hypot(nx, ny, nz);

    if (twice > 0) {
        nx /= twice;
        ny /= twice;
        nz /= twice;
    }

    return {
        x: (ax * 3 + ux + vx) / 3,
        y: (ay * 3 + uy + vy) / 3,
        z: (az * 3 + uz + vz) / 3,
        nx,
        ny,
        nz,
        area: twice / 2,
    };
}

/**
 * Some of a soup's triangles as a geometry, a group of them per material,
 * with texture coordinates in metres.
 */
export function assemble(
    positions: Float32Array,
    byMaterial: Map<Material, number[]>,
): { geometry: BufferGeometry; materials: Material[] } {
    const total = [...byMaterial.values()].reduce(
        (sum, tris) => sum + tris.length,
        0,
    );
    const out = new Float32Array(total * 9);
    const geometry = new BufferGeometry();
    const materials: Material[] = [];
    let at = 0;

    for (const [material, tris] of byMaterial) {
        geometry.addGroup(at * 3, tris.length * 3, materials.length);
        materials.push(material);

        for (const tri of tris) {
            out.set(positions.subarray(tri * 9, tri * 9 + 9), at * 9);
            at++;
        }
    }

    geometry.setAttribute('position', new BufferAttribute(out, 3));
    metreUv(geometry);
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();

    return { geometry, materials };
}

/** A mesh of a solid, all of it one material, or only the triangles `keep` keeps. */
export function meshOfSolid(
    solid: Solid,
    material: Material,
    keep?: (face: ReturnType<typeof faceOf>) => boolean,
): Mesh | null {
    const positions = soup(solid);
    const tris: number[] = [];

    for (let tri = 0; tri < positions.length / 9; tri++) {
        if (!keep || keep(faceOf(positions, tri))) {
            tris.push(tri);
        }
    }

    if (!tris.length) {
        return null;
    }

    const { geometry } = assemble(positions, new Map([[material, tris]]));

    return new Mesh(geometry, material);
}

export const named = <T extends Object3D>(
    object: T,
    name: string,
    data: Record<string, unknown>,
): T => {
    object.name = name;
    Object.assign(object.userData, data);

    return object;
};
