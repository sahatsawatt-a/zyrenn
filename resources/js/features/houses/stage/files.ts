// The house out of the stage: a picture of the view, the house as a binary
// glTF.
import type { Camera, Scene, WebGLRenderer } from 'three';
import type { HouseModel } from '../build';

/** A PNG of the view as it is now. */
export const pictureOf = (
    renderer: WebGLRenderer | null,
    scene: Scene,
    camera: Camera,
): Promise<Blob> =>
    new Promise((resolve, reject) => {
        if (!renderer) {
            reject(new Error('Nothing is drawn yet'));

            return;
        }

        renderer.render(scene, camera);
        renderer.domElement.toBlob(
            (blob) =>
                blob ? resolve(blob) : reject(new Error('No picture came')),
            'image/png',
        );
    });

/** The house as a binary glTF: metres, y up, each part named; the lawn and lights left out. */
export async function glbOf(model: HouseModel | null): Promise<Blob> {
    if (!model) {
        throw new Error('The house is not built yet');
    }

    const { GLTFExporter } =
        await import('three/examples/jsm/exporters/GLTFExporter.js');
    const out = await new GLTFExporter().parseAsync(model.group, {
        binary: true,
        onlyVisible: false,
    });

    return new Blob([out as ArrayBuffer], { type: 'model/gltf-binary' });
}
