import { useResizeObserver } from '@vueuse/core';
import {
    AgXToneMapping,
    Box3,
    CanvasTexture,
    Color,
    DirectionalLight,
    GridHelper,
    Group,
    HalfFloatType,
    HemisphereLight,
    Mesh,
    MeshStandardMaterial,
    NoToneMapping,
    OrthographicCamera,
    PCFShadowMap,
    PMREMGenerator,
    PerspectiveCamera,
    PlaneGeometry,
    Quaternion,
    Scene,
    Sphere,
    Vector2,
    Vector3,
    WebGLRenderer,
    WebGLRenderTarget,
} from 'three';
import type { Camera, Object3D } from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { Ref } from 'vue';
import { VIEW_FROM } from './views';
import type { ViewName } from './views';

// The stage a 3D thing is shown on -- a model from the Drive (ModelViewer)
// or a design as it is built (DesignPreview): lit from all round and from
// the camera, on a floor, turned and zoomed by mouse or touch. It draws only
// when something changes, so a still one costs nothing, and keeps what it
// drew, so a page with it prints and a picture can be taken of it. Only the
// background follows the page's dark mode. Whatever is marked
// `userData.unpictured` (a part's handles, the outline of the one chosen) is
// on the screen only, never in a picture taken of it.
//
// Its room's lights can be put out (`lit`), to see what shines as it would
// in the dark: on a tabletop in place of the floor's grid, lit only by what
// shines -- falling off as light does, casting shadows, a glare round what
// is brightest. Whatever shines is marked `userData.shines` (moving.ts).

export type Stage = ReturnType<typeof useModelStage>;

export function useModelStage(
    host: Ref<HTMLElement | undefined>,
    /** Whether a drag turns it now; while not, the page has the touch. */
    turnable: Ref<boolean>,
) {
    /** True when this browser can't draw 3D at all. */
    const failed = ref(false);

    let renderer: WebGLRenderer | null = null;
    let controls: OrbitControls | null = null;
    let grid: GridHelper | null = null;
    let home: { position: Vector3; target: Vector3 } | null = null;
    let frame = 0;

    const scene = new Scene();
    const camera = new PerspectiveCamera(35, 1, 0.01, 1000);
    /** What is shown goes in here. */
    const pivot = new Group();
    scene.add(pivot, camera);
    const skylight = new HemisphereLight(0xffffff, 0x666666, 1.2);
    scene.add(skylight);
    // A light on the camera, so whichever side is turned to you is lit
    const headlight = new DirectionalLight(0xffffff, 1.4);
    headlight.position.set(0.5, 1, 1);
    camera.add(headlight);

    /** Whether the room's lights are on; off, only what shines lights it. */
    const lit = ref(true);
    // What it stands on in the dark, catching the light of what shines:
    // round, fading out at its edge into the dark
    const tableFade = document.createElement('canvas');
    tableFade.width = tableFade.height = 128;
    const fade = tableFade.getContext('2d')!;
    const ring = fade.createRadialGradient(64, 64, 0, 64, 64, 64);
    ring.addColorStop(0.35, '#fff');
    ring.addColorStop(1, '#000');
    fade.fillStyle = ring;
    fade.fillRect(0, 0, 128, 128);
    const table = new Mesh(
        new PlaneGeometry(1, 1),
        new MeshStandardMaterial({
            color: '#7a7067',
            roughness: 0.85,
            alphaMap: new CanvasTexture(tableFade),
            transparent: true,
            depthWrite: false,
        }),
    );
    table.rotation.x = -Math.PI / 2;
    table.receiveShadow = true;
    table.visible = false;
    scene.add(table);
    // The glare round what is brightest, drawn in the dark only: over a
    // light room a glare whites everything out
    let glare: EffectComposer | null = null;
    const glareOf = (on: WebGLRenderer) => {
        if (!glare) {
            const size = on.getSize(new Vector2());
            glare = new EffectComposer(
                on,
                // Its edges smoothed, as the screen's are
                new WebGLRenderTarget(size.x, size.y, {
                    type: HalfFloatType,
                    samples: 4,
                }),
            );
            glare.addPass(new RenderPass(scene, camera));
            const bloom = new UnrealBloomPass(size, 0.6, 0.5, 0.55);
            // Brought in gently over a wide band, not at once at a line: a
            // bulb coming up glares more and more, and what is thinner than
            // a dot (a filament) doesn't flicker it as the view turns
            (
                bloom.highPassUniforms as { smoothWidth: { value: number } }
            ).smoothWidth.value = 0.6;
            glare.addPass(bloom);
            glare.addPass(new OutputPass());
            glare.setPixelRatio(on.getPixelRatio());
            glare.setSize(size.x, size.y);
        }

        return glare;
    };

    const draw = () => {
        if (frame || !renderer) {
            return;
        }

        frame = requestAnimationFrame(() => {
            frame = 0;
            // Damping keeps it moving after a flick; update says "change" again
            controls?.update();

            if (!renderer) {
                return;
            }

            if (lit.value) {
                renderer.render(scene, camera);
            } else {
                glareOf(renderer).render();
            }
        });
    };

    // ---- the page's theme ----

    const dark = ref(false);
    const readTheme = () =>
        (dark.value = document.documentElement.classList.contains('dark'));
    const themeWatch = new MutationObserver(readTheme);

    const paintBackground = () => {
        const out = !lit.value;
        scene.background = new Color(
            out ? '#050506' : dark.value ? '#1c1c1f' : '#f4f4f5',
        );
        skylight.intensity = out ? 0.03 : 1.2;
        headlight.intensity = out ? 0.05 : 1.4;
        scene.environmentIntensity = out ? 0.02 : 0.5;
        table.visible = out;

        if (grid) {
            grid.visible = !out;

            for (const material of [grid.material].flat()) {
                material.opacity = dark.value ? 0.25 : 0.4;
            }
        }

        if (renderer) {
            // Light as the eye takes it: what is very bright goes to white
            renderer.toneMapping = out ? AgXToneMapping : NoToneMapping;
            renderer.shadowMap.enabled = out;
        }

        // In the dark what is solid casts a shadow; what shines, or is seen
        // through, doesn't
        pivot.traverse((part) => {
            if (!(part instanceof Mesh)) {
                return;
            }

            const materials = [part.material].flat();
            part.castShadow =
                out &&
                !part.userData.shines &&
                materials.every((material) => !material.transparent);
            part.receiveShadow = out;
            materials.forEach((material) => (material.needsUpdate = true));
        });

        draw();
    };
    watch([dark, lit], paintBackground);

    // ---- what is shown ----

    /**
     * Show `object` in place of what was there. `centre` moves it to the
     * middle (a file from elsewhere); `reframe` turns the camera to face it
     * from the front, a little above and to the right (a design being
     * changed keeps where it is looked at from). Answers with its size.
     */
    const show = (
        object: Object3D,
        {
            centre = true,
            reframe = true,
        }: { centre?: boolean; reframe?: boolean } = {},
    ): Vector3 => {
        pivot.remove(...pivot.children);
        pivot.add(object);

        let box = new Box3().setFromObject(object);

        if (centre && !box.isEmpty()) {
            object.position.sub(box.getCenter(new Vector3()));
            object.updateMatrixWorld(true);
            box = new Box3().setFromObject(object);
        }

        const extent = box.isEmpty()
            ? new Vector3(1, 1, 1)
            : box.getSize(new Vector3());
        const middle = box.isEmpty()
            ? new Vector3()
            : box.getCenter(new Vector3());

        if (grid) {
            grid.dispose();
            scene.remove(grid);
        }

        // A floor under it, to say which way is down and how big
        grid = new GridHelper(
            Math.max(extent.x, extent.z, 1) * 2,
            20,
            0x888888,
            0x888888,
        );
        grid.position.set(middle.x, box.isEmpty() ? 0 : box.min.y, middle.z);
        // Wide enough that its edge is out in the dark
        table.position.copy(grid.position);
        table.scale.setScalar(Math.max(extent.x, extent.z, 1) * 8);
        for (const material of [grid.material].flat()) {
            material.transparent = true;
        }
        scene.add(grid);

        if (reframe || !home) {
            const radius = box.isEmpty()
                ? 1
                : box.getBoundingSphere(new Sphere()).radius || 1;
            const distance = distanceFor(radius);

            camera.near = distance / 100;
            camera.far = distance * 100;
            camera.position
                .set(0.8, 0.6, 1.2)
                .normalize()
                .multiplyScalar(distance)
                .add(middle);
            camera.updateProjectionMatrix();

            if (controls) {
                controls.target.copy(middle);
                controls.minDistance = radius * 0.2;
                controls.maxDistance = distance * 6;
                controls.update();
            }

            home = {
                position: camera.position.clone(),
                target: middle.clone(),
            };
        }

        paintBackground();

        return extent;
    };

    /** Back to how it was first shown: a double click or a double tap. */
    const resetView = () => {
        if (!home || !controls) {
            return;
        }

        camera.position.copy(home.position);
        controls.target.copy(home.target);
        controls.update();
        draw();
    };

    /** A picture of it as it is now, `width` across, as a PNG data URL. */
    const picture = (width = 480): string | null => {
        if (!renderer) {
            return null;
        }

        renderer.render(scene, camera);
        const canvas = renderer.domElement;
        const copy = document.createElement('canvas');
        copy.width = width;
        copy.height =
            Math.round((width * canvas.height) / canvas.width) || width;
        copy.getContext('2d')?.drawImage(canvas, 0, 0, copy.width, copy.height);

        return copy.toDataURL('image/png');
    };

    /** `shoot` done with what is on the screen only put out of sight. */
    const pictured = <T>(shoot: () => T): T => {
        const unseen: Object3D[] = [];
        scene.traverseVisible((object) => {
            if (object.userData.unpictured) {
                unseen.push(object);
            }
        });
        unseen.forEach((object) => (object.visible = false));

        try {
            return shoot();
        } finally {
            unseen.forEach((object) => (object.visible = true));
        }
    };

    /**
     * A picture of all of it as first seen, `width` by `height`, framed
     * close round its corners whatever the view on the page is: for a list.
     */
    const framed = (width = 480, height = 360): string | null => {
        const box = new Box3().setFromObject(pivot);

        if (box.isEmpty() || !renderer) {
            return null;
        }

        const middle = box.getCenter(new Vector3());
        const from = new Vector3(...VIEW_FROM['3d']).normalize();
        const eye = new PerspectiveCamera(camera.fov, width / height);
        eye.position.copy(middle).add(from);
        eye.lookAt(middle);
        // Each corner as the camera sees it: across, up, and towards it
        const turned = eye.quaternion.clone().invert() as Quaternion;
        const up = Math.tan((camera.fov * Math.PI) / 360);
        const across = up * (width / height);
        let distance = 0;

        for (const x of [box.min.x, box.max.x]) {
            for (const y of [box.min.y, box.max.y]) {
                for (const z of [box.min.z, box.max.z]) {
                    const seen = new Vector3(x, y, z)
                        .sub(middle)
                        .applyQuaternion(turned);
                    // A little room round it
                    const back = Math.max(
                        Math.abs(seen.x) / across,
                        Math.abs(seen.y) / up,
                    );
                    distance = Math.max(distance, seen.z + back * 1.08);
                }
            }
        }

        distance ||= 1;
        eye.position.copy(from).multiplyScalar(distance).add(middle);
        eye.near = distance / 100;
        eye.far = distance * 100;
        eye.updateProjectionMatrix();

        const was = renderer.getSize(new Vector2());
        const ratio = renderer.getPixelRatio();
        const lamp = new DirectionalLight(0xffffff, headlight.intensity);
        lamp.position.set(0.5, 1, 1);
        eye.add(lamp);
        scene.add(eye);
        headlight.visible = false;
        renderer.setSize(width / ratio, height / ratio, false);

        const out = pictured(() => {
            renderer!.render(scene, eye);

            return renderer!.domElement.toDataURL('image/png');
        });

        scene.remove(eye);
        headlight.visible = true;
        renderer.setSize(was.x, was.y, false);
        renderer.render(scene, camera);

        return out;
    };

    // ---- looked at from a side ----

    /** What is shown: its middle, and the ball round it. */
    const extent = () => {
        const box = new Box3().setFromObject(pivot);

        return box.isEmpty()
            ? null
            : {
                  middle: box.getCenter(new Vector3()),
                  size: box.getSize(new Vector3()),
                  radius: box.getBoundingSphere(new Sphere()).radius || 1,
              };
    };

    /**
     * How far back a camera stands to have all of it in view: across as well
     * as up and down, so a view taller than it is wide -- a phone's -- has
     * the whole of it, not only its height.
     */
    const distanceFor = (radius: number) => {
        const up = (camera.fov * Math.PI) / 360;
        const across = Math.atan(Math.tan(up) * (camera.aspect || 1));

        return (radius / Math.sin(Math.min(up, across))) * 1.05;
    };

    /** Turned to look at it from `view`, all of it framed; turning by hand goes on from there. */
    const lookFrom = (view: ViewName) => {
        const seen = extent();

        if (!seen || !controls) {
            return;
        }

        camera.position
            .set(...VIEW_FROM[view])
            .normalize()
            .multiplyScalar(distanceFor(seen.radius))
            .add(seen.middle);
        controls.target.copy(seen.middle);
        controls.update();
        draw();
    };

    /**
     * Pictures of it from each of `names`, `size` pixels square, as PNG data
     * URLs: front, back, the sides, top and bottom straight on (no
     * perspective, so sizes compare), "3d" as first shown. Drawn on the
     * stage's own canvas and put back before the browser paints, so the view
     * on the page never moves.
     */
    const views = (names: ViewName[], size = 512): Record<string, string> => {
        const seen = extent();

        if (!seen || !renderer || !names.length) {
            return {};
        }

        const { middle, size: whole, radius } = seen;
        const was = renderer.getSize(new Vector2());
        const ratio = renderer.getPixelRatio();
        const out: Record<string, string> = {};
        // Each view lit from where it looks, as the page's camera is
        const lamp = new DirectionalLight(0xffffff, headlight.intensity);
        lamp.position.set(0.5, 1, 1);
        headlight.visible = false;
        renderer.setSize(size / ratio, size / ratio, false);

        for (const name of names) {
            const from = new Vector3(...VIEW_FROM[name]).normalize();
            let eye: Camera;

            if (name === '3d') {
                const perspective = new PerspectiveCamera(camera.fov, 1);
                const distance = distanceFor(radius);
                perspective.near = distance / 100;
                perspective.far = distance * 100;
                perspective.position
                    .copy(from)
                    .multiplyScalar(distance)
                    .add(middle);
                perspective.lookAt(middle);
                perspective.updateProjectionMatrix();
                eye = perspective;
            } else {
                // As big as it is seen from there: its width and height across
                // that side, with a little room round it
                const [across, up] =
                    Math.abs(from.y) > 0.9
                        ? [whole.x, whole.z]
                        : Math.abs(from.x) > 0.9
                          ? [whole.z, whole.y]
                          : [whole.x, whole.y];
                const half = (Math.max(across, up) / 2) * 1.12 || radius;
                const flat = new OrthographicCamera(
                    -half,
                    half,
                    half,
                    -half,
                    radius / 100,
                    radius * 10,
                );
                // Seen from above or below, the front is at the foot
                if (Math.abs(from.y) > 0.9) {
                    flat.up.set(0, 0, -1);
                }

                flat.position
                    .copy(from)
                    .multiplyScalar(radius * 4)
                    .add(middle);
                flat.lookAt(middle);
                flat.updateProjectionMatrix();
                eye = flat;
            }

            eye.add(lamp);
            scene.add(eye);
            out[name] = pictured(() => {
                renderer!.render(scene, eye);

                return renderer!.domElement.toDataURL('image/png');
            });
            scene.remove(eye);
            eye.remove(lamp);
        }

        headlight.visible = true;
        renderer.setSize(was.x, was.y, false);
        renderer.render(scene, camera);

        return out;
    };

    // ---- turning it ----

    // OrbitControls says touch-action: none on the canvas itself; a still one
    // lets the page have the touch
    const letTurn = (now: boolean) => {
        if (controls && renderer) {
            controls.enabled = now;
            renderer.domElement.style.touchAction = now ? 'none' : 'auto';
        }
    };
    watch(turnable, letTurn);

    // ---- setting up and letting go ----

    const fit = (width: number, height: number) => {
        if (!renderer || !width || !height) {
            return;
        }

        renderer.setSize(width, height, false);
        glare?.setSize(width, height);
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
        draw();
    };

    useResizeObserver(host, (entries) => {
        const box = entries[0]?.contentRect;
        fit(box?.width ?? 0, box?.height ?? 0);
    });

    onMounted(() => {
        readTheme();
        themeWatch.observe(document.documentElement, {
            attributes: true,
            attributeFilter: ['class'],
        });

        try {
            renderer = new WebGLRenderer({
                antialias: true,
                // Kept after drawing, so printing and pictures of the page see it
                preserveDrawingBuffer: true,
            });
        } catch {
            failed.value = true;

            return;
        }

        renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        renderer.shadowMap.type = PCFShadowMap;
        renderer.domElement.classList.add('model-canvas');
        host.value?.prepend(renderer.domElement);

        // Soft light from all round, for materials that reflect
        const environment = new PMREMGenerator(renderer);
        scene.environment = environment.fromScene(
            new RoomEnvironment(),
        ).texture;
        scene.environmentIntensity = 0.5;
        environment.dispose();

        // Its background from the first frame, not black until something is shown
        paintBackground();

        controls = new OrbitControls(camera, renderer.domElement);
        controls.enableDamping = true;
        controls.addEventListener('change', draw);
        letTurn(turnable.value);

        const box = host.value?.getBoundingClientRect();
        fit(box?.width ?? 0, box?.height ?? 0);
    });

    onBeforeUnmount(() => {
        cancelAnimationFrame(frame);
        themeWatch.disconnect();
        controls?.dispose();
        grid?.dispose();
        glare?.dispose();
        table.geometry.dispose();
        table.material.alphaMap?.dispose();
        table.material.dispose();
        scene.environment?.dispose();
        renderer?.dispose();
        // Browsers keep only so many 3D canvases; give this one back now
        renderer?.forceContextLoss();
        renderer = null;
    });

    /** The canvas it draws on, once there is one. */
    const element = () => renderer?.domElement ?? null;

    /** Turning by drag held while something else has the pointer (a handle). */
    const holdTurning = (held: boolean) => {
        if (controls) {
            controls.enabled = !held && turnable.value;
        }
    };

    return {
        scene,
        pivot,
        camera,
        failed,
        lit,
        draw,
        show,
        resetView,
        picture,
        framed,
        lookFrom,
        views,
        element,
        holdTurning,
    };
}
