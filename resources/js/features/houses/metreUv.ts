// Texture coordinates in metres, so a finish's picture is its real size on
// every face of the house's geometry.
import { BufferAttribute, Vector3 } from 'three';
import type { BufferGeometry } from 'three';

const normal = new Vector3();
const edge1 = new Vector3();
const edge2 = new Vector3();
const across = new Vector3();
const up = new Vector3();
const UP = new Vector3(0, 1, 0);

/**
 * Texture coordinates in metres for a geometry whose triangles each have
 * their own corners (not indexed): each face laid flat its own way -- a
 * floor by x and z, a wall along itself and up, a roof along its eaves and up
 * its slope -- so a picture's size in metres holds on every face whatever
 * way a wall runs. Also sets each face's normal.
 */
export function metreUv(geometry: BufferGeometry): BufferGeometry {
    const position = geometry.getAttribute('position');
    const count = position.count;
    const uv = new Float32Array(count * 2);
    const normals = new Float32Array(count * 3);
    const a = new Vector3();
    const b = new Vector3();
    const c = new Vector3();

    for (let i = 0; i + 2 < count; i += 3) {
        a.fromBufferAttribute(position, i);
        b.fromBufferAttribute(position, i + 1);
        c.fromBufferAttribute(position, i + 2);
        edge1.subVectors(b, a);
        edge2.subVectors(c, a);
        normal.crossVectors(edge1, edge2).normalize();

        const level = Math.abs(normal.y) > 0.999;

        if (!level) {
            // Along the face, level; then up it
            across.crossVectors(UP, normal).normalize();
            up.crossVectors(normal, across).normalize();
        }

        [a, b, c].forEach((p, k) => {
            const at = i + k;
            uv[at * 2] = level ? p.x : p.dot(across);
            uv[at * 2 + 1] = level ? -p.z : p.dot(up);
            normals[at * 3] = normal.x;
            normals[at * 3 + 1] = normal.y;
            normals[at * 3 + 2] = normal.z;
        });
    }

    geometry.setAttribute('uv', new BufferAttribute(uv, 2));
    geometry.setAttribute('normal', new BufferAttribute(normals, 3));

    return geometry;
}
