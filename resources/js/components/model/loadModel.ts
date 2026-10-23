import {
    BufferGeometry,
    Color,
    DoubleSide,
    Group,
    Mesh,
    MeshStandardMaterial,
    Object3D,
    Texture,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { PLYLoader } from 'three/examples/jsm/loaders/PLYLoader.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { ThreeMFLoader } from 'three/examples/jsm/loaders/3MFLoader.js';
import type { ModelFormat } from '@/lib/models';
import { keepsItsColours, sniffModelFormat } from '@/lib/models';

/** A model as it is drawn: what to add to the scene, and what it was read as. */
export type LoadedModel = { object: Object3D; format: ModelFormat };

/** Each part drawn in one colour, a little shiny, both faces showing. */
const plain = (color: string, vertexColors = false) =>
    new MeshStandardMaterial({
        color: vertexColors ? 0xffffff : new Color(color),
        vertexColors,
        metalness: 0.1,
        roughness: 0.6,
        // CAD exports often face some triangles the wrong way round
        side: DoubleSide,
    });

const meshOf = (geometry: BufferGeometry, color: string) => {
    if (!geometry.hasAttribute('normal')) {
        geometry.computeVertexNormals();
    }

    return new Mesh(geometry, plain(color, geometry.hasAttribute('color')));
};

/**
 * Fetch a model and read it into something Three.js can draw. `format` is
 * what its name says; when it says nothing, the bytes are asked. A glTF that
 * points at other files (textures, a .bin) can't find them here: only a .glb,
 * or a .gltf with everything inside it, shows whole.
 */
export async function loadModel(
    url: string,
    format: ModelFormat | null,
    color: string,
    signal?: AbortSignal,
): Promise<LoadedModel> {
    const response = await fetch(url, {
        signal,
        credentials: 'same-origin',
    });

    if (!response.ok) {
        throw new Error(
            response.status === 404 || response.status === 403
                ? 'This file is gone, or not yours to see.'
                : 'Couldn’t load this model.',
        );
    }

    const bytes = await response.arrayBuffer();
    const read = format ?? sniffModelFormat(bytes);

    const object = await parse(bytes, read, color);

    // CAD and slicer files stand on Z; Three.js stands on Y
    if (read === 'stl' || read === '3mf') {
        object.rotation.x = -Math.PI / 2;
        object.updateMatrixWorld(true);
    }

    return { object, format: read };
}

async function parse(
    bytes: ArrayBuffer,
    format: ModelFormat,
    color: string,
): Promise<Object3D> {
    switch (format) {
        case 'stl':
            return meshOf(new STLLoader().parse(bytes), color);
        case 'ply':
            return meshOf(new PLYLoader().parse(bytes), color);
        case 'obj': {
            const group = new OBJLoader().parse(
                new TextDecoder().decode(bytes),
            );
            // Its .mtl is a file of its own, never here: one colour for all
            group.traverse((part) => {
                if (part instanceof Mesh) {
                    part.material = plain(color);
                }
            });

            return group;
        }
        case '3mf':
            return new ThreeMFLoader().parse(bytes);
        case 'glb':
        case 'gltf': {
            const gltf = await new GLTFLoader().parseAsync(bytes, '');

            return gltf.scene ?? new Group();
        }
    }
}

/** Put a colour on a model without its own; one with its own keeps them. */
export function paint(model: LoadedModel, color: string): void {
    if (keepsItsColours(model.format)) {
        return;
    }

    model.object.traverse((part) => {
        if (
            part instanceof Mesh &&
            part.material instanceof MeshStandardMaterial &&
            !part.material.vertexColors
        ) {
            part.material.color.set(color);
        }
    });
}

/** Let go of what the model holds on the graphics card. */
export function dispose(object: Object3D): void {
    object.traverse((part) => {
        if (!(part instanceof Mesh)) {
            return;
        }

        part.geometry.dispose();

        for (const material of [part.material].flat()) {
            for (const value of Object.values(material) as unknown[]) {
                if (value instanceof Texture) {
                    value.dispose();
                }
            }

            material.dispose();
        }
    });
}
