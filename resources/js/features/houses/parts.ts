// The shapes a piece of furniture (a door, a stair) is made of, kept by
// material and merged into a mesh each, and what every piece shares: its
// size, its paint, steel and porcelain, and four legs under a top.
import { BoxGeometry, CylinderGeometry, Group, Mesh } from 'three';
import type { BufferGeometry, Material } from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { HouseMaterials } from './materials';

/** The shapes of one thing (a piece, a door, a stair), kept by material until they are merged. */
export class Parts {
    private byMaterial = new Map<Material, BufferGeometry[]>();

    add(
        geometry: BufferGeometry,
        material: Material,
        x: number,
        y: number,
        z: number,
        turn?: { x?: number; y?: number; z?: number },
    ) {
        if (turn?.x) {
            geometry.rotateX(turn.x);
        }

        if (turn?.y) {
            geometry.rotateY(turn.y);
        }

        if (turn?.z) {
            geometry.rotateZ(turn.z);
        }

        geometry.translate(x, y, z);
        // Merged pieces must all have the same attributes, indexed or not
        const plain = geometry.index ? geometry.toNonIndexed() : geometry;

        if (plain !== geometry) {
            geometry.dispose();
        }

        for (const name of Object.keys(plain.attributes)) {
            if (!['position', 'normal', 'uv'].includes(name)) {
                plain.deleteAttribute(name);
            }
        }

        const list = this.byMaterial.get(material) ?? [];
        list.push(plain);
        this.byMaterial.set(material, list);
    }

    /** A box by its two corners' ranges. */
    box(
        material: Material,
        x0: number,
        x1: number,
        y0: number,
        y1: number,
        z0: number,
        z1: number,
    ) {
        const w = Math.max(x1 - x0, 0.002);
        const h = Math.max(y1 - y0, 0.002);
        const d = Math.max(z1 - z0, 0.002);
        this.add(
            new BoxGeometry(w, h, d),
            material,
            (x0 + x1) / 2,
            (y0 + y1) / 2,
            (z0 + z1) / 2,
        );
    }

    /** A box with its edges rounded, `r` metres. */
    soft(
        material: Material,
        x0: number,
        x1: number,
        y0: number,
        y1: number,
        z0: number,
        z1: number,
        r = 0.03,
    ) {
        const w = Math.max(x1 - x0, 0.01);
        const h = Math.max(y1 - y0, 0.01);
        const d = Math.max(z1 - z0, 0.01);
        const radius = Math.min(r, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001);
        this.add(
            new RoundedBoxGeometry(w, h, d, 2, Math.max(radius, 0.001)),
            material,
            (x0 + x1) / 2,
            (y0 + y1) / 2,
            (z0 + z1) / 2,
        );
    }

    /** An upright cylinder standing on y0. */
    post(
        material: Material,
        x: number,
        z: number,
        radius: number,
        y0: number,
        y1: number,
        top = radius,
        sides = 12,
    ) {
        this.add(
            new CylinderGeometry(top, radius, Math.max(y1 - y0, 0.002), sides),
            material,
            x,
            (y0 + y1) / 2,
            z,
        );
    }

    /** Merged by material into meshes, in a group named for the piece. */
    group(name: string): Group {
        const group = new Group();
        group.name = name;

        for (const [material, geometries] of this.byMaterial) {
            const merged =
                geometries.length === 1
                    ? geometries[0]
                    : mergeGeometries(geometries, false);

            if (geometries.length > 1) {
                geometries.forEach((geometry) => geometry.dispose());
            }

            if (!merged) {
                continue;
            }

            const mesh = new Mesh(merged, material);
            mesh.name = `${name} (${material.name})`;
            mesh.castShadow = !material.transparent;
            mesh.receiveShadow = true;
            group.add(mesh);
        }

        return group;
    }
}

export type Size = { w: number; d: number; h: number };
export type Paint = { colour: string; m: HouseMaterials };

export const STEEL = { roughness: 0.3, metalness: 0.85 };
export const PORCELAIN = { roughness: 0.15 };

/** Four legs under a top, set in from its corners. */
export function legs(
    p: Parts,
    material: Material,
    { w, d }: Size,
    top: number,
    inset = 0.05,
    radius = 0.02,
) {
    for (const x of [inset, w - inset]) {
        for (const z of [inset, d - inset]) {
            p.post(material, x, z, radius, 0, top);
        }
    }
}
