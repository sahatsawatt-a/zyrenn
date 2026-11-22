// Pictures of the catalogue's pieces in 3D (#140), for a floor plan's
// "Things" panel: each built as the house builds it (furniture3d) and drawn
// once, small, from the front and a little above, then kept as an image for
// as long as the page is open. One renderer draws them all, one a frame, so
// opening the panel never stalls the plan; with no WebGL there are none, and
// the panel shows the plan's symbol alone.
import {
    AgXToneMapping,
    Box3,
    DirectionalLight,
    Group,
    HemisphereLight,
    Mesh,
    PerspectiveCamera,
    Scene,
    SRGBColorSpace,
    Sphere,
    Vector3,
    WebGLRenderer,
} from 'three';
import { pieceOf } from '@/features/floorplans/furniture';
import { furnitureModel } from './furniture3d';
import { HouseMaterials } from './materials';

const WIDTH = 192;
const HEIGHT = 144;

/** What a piece is built as in its picture: a long one shown as a sample of it. */
function sampleSize(id: string): { w: number; d: number; h: number } | null {
    const piece = pieceOf(id);

    if (!piece) {
        return null;
    }

    const cm = { w: piece.width, d: piece.depth, h: piece.height };

    if (piece.draw === 'run') {
        cm.w = Math.min(cm.w, 300);
    }

    if (id === 'parking-lot') {
        Object.assign(cm, { w: 750, d: 500 });
    }

    return {
        w: Math.max(cm.w, 1) / 100,
        d: Math.max(cm.d, 1) / 100,
        h: Math.max(cm.h, 1) / 100,
    };
}

type Stage = {
    renderer: WebGLRenderer;
    scene: Scene;
    camera: PerspectiveCamera;
    materials: HouseMaterials;
};

let stage: Stage | null | undefined;

function stageOf(): Stage | null {
    if (stage !== undefined) {
        return stage;
    }

    try {
        const renderer = new WebGLRenderer({
            antialias: true,
            alpha: true,
            preserveDrawingBuffer: true,
        });
        renderer.setPixelRatio(1);
        renderer.setSize(WIDTH, HEIGHT, false);
        renderer.setClearColor(0x000000, 0);
        renderer.outputColorSpace = SRGBColorSpace;
        renderer.toneMapping = AgXToneMapping;
        renderer.toneMappingExposure = 1.15;
        const scene = new Scene();
        const sun = new DirectionalLight('#fff4e2', 2.6);
        sun.position.set(3, 6, 5);
        scene.add(new HemisphereLight('#eef4ff', '#8a7a62', 1.3), sun);
        stage = {
            renderer,
            scene,
            camera: new PerspectiveCamera(30, WIDTH / HEIGHT, 0.01, 500),
            materials: new HouseMaterials(),
        };
    } catch {
        stage = null;
    }

    return stage;
}

const kept = new Map<string, string | null>();
const waiting = new Map<string, ((url: string | null) => void)[]>();
let frame = 0;

function draw(id: string): string | null {
    const here = stageOf();
    const size = sampleSize(id);

    if (!here || !size) {
        return null;
    }

    const model: Group = furnitureModel(
        id,
        size,
        undefined,
        here.materials,
        id,
        id === 'sign' || id === 'wall-sign' ? 'STORAGE|SELF STORAGE' : '',
    );
    here.scene.add(model);

    // Framed whole, seen from the front, a little to the right and above
    const box = new Box3().setFromObject(model);
    const sphere = box.getBoundingSphere(new Sphere());
    const toward = new Vector3(0.55, 0.5, 1).normalize();
    const distance =
        Math.max(sphere.radius, 0.05) /
        Math.sin(((here.camera.fov / 2) * Math.PI) / 180);
    here.camera.position
        .copy(sphere.center)
        .addScaledVector(toward, distance * 0.92);
    here.camera.lookAt(sphere.center);
    here.camera.updateProjectionMatrix();
    here.renderer.render(here.scene, here.camera);
    const url = here.renderer.domElement.toDataURL('image/png');

    // Its shapes go; the materials are kept for the next
    here.scene.remove(model);
    model.traverse((node) => {
        if (node instanceof Mesh) {
            node.geometry.dispose();
        }
    });

    return url;
}

function next() {
    frame = 0;
    const [id] = waiting.keys();

    if (id === undefined) {
        return;
    }

    let url: string | null = null;

    try {
        url = draw(id);
    } catch {
        url = null;
    }

    kept.set(id, url);
    waiting.get(id)?.forEach((done) => done(url));
    waiting.delete(id);

    if (waiting.size) {
        frame = requestAnimationFrame(next);
    }
}

/** A piece's picture in 3D, as a data URL: drawn when its turn comes, then kept. */
export function pieceThumb(id: string): Promise<string | null> {
    if (kept.has(id)) {
        return Promise.resolve(kept.get(id) ?? null);
    }

    return new Promise((resolve) => {
        waiting.set(id, [...(waiting.get(id) ?? []), resolve]);

        if (!frame) {
            frame = requestAnimationFrame(next);
        }
    });
}

/** Whether a piece's picture is drawn already. */
export const thumbKept = (id: string): string | null => kept.get(id) ?? null;
