// What the quality the stage draws at changes: how fine the picture is,
// shadows and their sharpness (the materials made again with or without
// them).
import { Mesh } from 'three';
import type { DirectionalLight, Material, Scene, WebGLRenderer } from 'three';
import type { LEVELS } from './types';

/** The renderer, the sun's shadows and the scene's materials set for `look`. */
export function drawAt(
    renderer: WebGLRenderer,
    sun: DirectionalLight,
    scene: Scene,
    look: (typeof LEVELS)[keyof typeof LEVELS],
): void {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, look.ratio));
    renderer.shadowMap.enabled = look.shadow > 0;
    sun.castShadow = look.shadow > 0;

    if (look.shadow && sun.shadow.mapSize.x !== look.shadow) {
        sun.shadow.mapSize.set(look.shadow, look.shadow);
        sun.shadow.map?.dispose();
        sun.shadow.map = null;
    }

    // Shaders made again with or without shadows
    scene.traverse((object) => {
        if (object instanceof Mesh) {
            [object.material]
                .flat()
                .forEach((material: Material) => (material.needsUpdate = true));
        }
    });
}
