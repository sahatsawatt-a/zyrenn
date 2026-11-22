// Where the house's view looks from: back far enough to see the whole
// house, or where it was left -- looking round or walking -- kept on this
// device under a board's name, to open there again.
import { Sphere, Vector3 } from 'three';
import type { Box3, PerspectiveCamera } from 'three';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { Point } from '@/features/floorplans/model';

/** The camera back far enough to have the whole house in view; false while there is nothing yet. */
export function frameHouse(
    camera: PerspectiveCamera,
    controls: OrbitControls | null,
    bounds: Box3 | undefined,
): boolean {
    if (!bounds || bounds.isEmpty()) {
        return false;
    }

    const middle = bounds.getCenter(new Vector3());
    const radius = bounds.getBoundingSphere(new Sphere()).radius || 5;
    const up = (camera.fov * Math.PI) / 360;
    const across = Math.atan(Math.tan(up) * (camera.aspect || 1));
    const distance = (radius / Math.sin(Math.min(up, across))) * 1.05;
    camera.position
        .set(0.85, 0.8, 1.15)
        .normalize()
        .multiplyScalar(distance)
        .add(middle);
    controls?.target.copy(middle);

    if (controls) {
        controls.maxDistance = distance * 4;
        controls.update();
    }

    return true;
}

export type Kept = {
    orbit: { position: number[]; target: number[] };
    walk: {
        at: Point;
        yaw: number;
        pitch: number;
        storey: string | null;
    } | null;
};

/** The key a board's view is kept under; none when it isn't to be kept. */
export const keptKey = (remember: string | null | undefined) =>
    remember ? `zyrenn.house-view.${remember}` : null;

/** The view written down. */
export function writeKept(key: string, kept: Kept): void {
    try {
        localStorage.setItem(key, JSON.stringify(kept));
    } catch {
        // (a full or private store: it opens framed next time)
    }
}

/** The view kept, if there is one to go back to. */
export function readKept(key: string): Kept | null {
    let kept: Kept | null = null;

    try {
        kept = JSON.parse(localStorage.getItem(key) ?? 'null') as Kept | null;
    } catch {
        kept = null;
    }

    if (!kept?.orbit?.position || kept.orbit.position.length !== 3) {
        return null;
    }

    return kept;
}
