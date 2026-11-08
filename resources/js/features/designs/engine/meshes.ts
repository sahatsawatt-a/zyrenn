// A built design as Three.js meshes: shared by the design's preview and a
// robot's view (features/robots), so a part looks the same in both.
import {
    BufferAttribute,
    BufferGeometry,
    LineSegments,
    Mesh,
    MeshStandardMaterial,
} from 'three';
import type { Group, Object3D } from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MODEL_COLOR } from '@/lib/models';
import type { Built, MeshData } from './build';

export const geometryOf = (mesh: MeshData) => {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(mesh.positions, 3));
    geometry.setIndex(new BufferAttribute(mesh.index, 1));

    return geometry;
};

/**
 * How a colour is drawn: "#rrggbbaa" says how solid it is, seen through to
 * what is inside it -- an LED's clear epoxy round its leads.
 */
export const paintOf = (colour: string, solid = 1) => {
    const alpha = colour.length === 9 ? parseInt(colour.slice(7), 16) / 255 : 1;
    const opacity = alpha * solid;

    return {
        color: colour.slice(0, 7),
        ...(opacity < 1
            ? { transparent: true, opacity, depthWrite: false }
            : {}),
    };
};

/** Flat faces flat, round ones smooth. */
export const shaded = (mesh: MeshData) => {
    const plain = geometryOf(mesh);
    const creased = toCreasedNormals(plain, Math.PI / 6);
    plain.dispose();

    return creased;
};

/** Its geometry and materials given back, all of it. */
export const letGo = (object: Object3D | null) =>
    object?.traverse((part) => {
        if (part instanceof Mesh || part instanceof LineSegments) {
            part.geometry.dispose();
            (part.material as { dispose: () => void }).dispose();
        }
    });

/**
 * A design's pieces, a mesh for each colour (its own `color`, else the
 * model colour), and its see-through parts over them.
 */
export const addPieces = (
    into: Group,
    built: Built,
    color: string | null = null,
) => {
    for (const piece of built.pieces) {
        into.add(
            new Mesh(
                shaded(piece.mesh),
                new MeshStandardMaterial({
                    ...paintOf(piece.color || color || MODEL_COLOR),
                    metalness: 0.1,
                    roughness: 0.6,
                }),
            ),
        );
    }

    for (const clear of built.clears ?? []) {
        for (const piece of clear.pieces) {
            into.add(
                new Mesh(
                    shaded(piece.mesh),
                    new MeshStandardMaterial({
                        ...paintOf(piece.color || color || MODEL_COLOR),
                        metalness: 0.1,
                        roughness: 0.25,
                    }),
                ),
            );
        }
    }
};
