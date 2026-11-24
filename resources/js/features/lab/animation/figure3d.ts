import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { INK } from './figure';

// The Lab's 3D figure: the lit studio the lifelike person stands in, and the
// flat-shaded, outlined pieces the drawn figure is made of.

/** A lit studio: a room's reflections, a warm key light, a cool rim, a floor. */
export const makeStudio = (renderer: THREE.WebGLRenderer) => {
    const room = new THREE.Scene();
    const environment = new THREE.PMREMGenerator(renderer);

    room.background = new THREE.Color('#c9ccd0');
    room.fog = new THREE.Fog('#c9ccd0', 8, 16);
    room.environment = environment.fromScene(
        new RoomEnvironment(),
        0.04,
    ).texture;
    room.environmentIntensity = 0.55;
    environment.dispose();

    const key = new THREE.DirectionalLight('#fff1e2', 2.4);

    key.position.set(2.2, 4.2, 3.2);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.left = -3;
    key.shadow.camera.right = 3;
    key.shadow.camera.top = 3;
    key.shadow.camera.bottom = -1;
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.02;
    key.shadow.radius = 5;
    room.add(key);

    const rim = new THREE.DirectionalLight('#dbe6ff', 1.6);

    rim.position.set(-3, 3, -3.5);
    room.add(rim);

    const floor = new THREE.Mesh(
        new THREE.PlaneGeometry(40, 40),
        new THREE.MeshStandardMaterial({ color: '#b9bcc0', roughness: 0.92 }),
    );

    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    room.add(floor);

    return room;
};

/**
 * The drawn figure's pieces, toon-shaded with a thin outline: made for each
 * figure, with their own shading steps and outline.
 */
export function cartoonParts() {
    const steps = (() => {
        const map = new THREE.DataTexture(
            new Uint8Array([110, 175, 230, 255]),
            4,
            1,
            THREE.RedFormat,
        );

        map.needsUpdate = true;
        map.minFilter = THREE.NearestFilter;
        map.magFilter = THREE.NearestFilter;

        return map;
    })();
    const toon = (colour: string) =>
        new THREE.MeshToonMaterial({ color: colour, gradientMap: steps });
    const OUTLINE = new THREE.MeshBasicMaterial({
        color: INK,
        side: THREE.BackSide,
    });

    // A shape with a thin outline: the same shape a little bigger, its inside drawn dark
    const outlined = (geometry: THREE.BufferGeometry, colour: string) => {
        const group = new THREE.Group();
        const body = new THREE.Mesh(geometry, toon(colour));
        const line = new THREE.Mesh(geometry, OUTLINE);

        body.castShadow = true;
        line.scale.setScalar(1.04);
        group.add(body, line);

        return group;
    };

    // A limb hanging from its joint, so turning the joint swings it
    const limb = (length: number, thick: number, colour: string) => {
        const joint = new THREE.Group();
        const piece = outlined(
            new THREE.CapsuleGeometry(thick, length, 6, 14),
            colour,
        );

        piece.position.y = -length / 2 - thick / 2;
        joint.add(piece);

        return joint;
    };

    return { toon, outlined, limb };
}
