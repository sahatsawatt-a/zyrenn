import { useResizeObserver } from '@vueuse/core';
import {
    AgXToneMapping,
    DirectionalLight,
    HemisphereLight,
    PCFShadowMap,
    PMREMGenerator,
    PerspectiveCamera,
    PointLight,
    Scene,
    Sphere,
    SRGBColorSpace,
    Vector3,
    WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
    computed,
    onBeforeUnmount,
    onMounted,
    reactive,
    ref,
    watch,
} from 'vue';
import type { Ref } from 'vue';
import { loadManifold } from '@/features/designs/engine/manifold';
import { isPlanKind } from '@/features/floorplans/model';
import type {
    PlanItem,
    PlanSettings,
    Point,
} from '@/features/floorplans/model';
import { buildHouse } from './build';
import type { HouseModel } from './build';
import { HouseMaterials } from './materials';
import {
    frameHouse,
    keptKey as keptKeyOf,
    readKept,
    writeKept,
} from './stage/view';
import type { Kept } from './stage/view';
import { glbOf, pictureOf } from './stage/files';
import { drawAt } from './stage/quality';
import { roomLightsOf } from './stage/roomLights';
import { placeSun as lightTheSky } from './stage/sky';
import { LEVELS } from './stage/types';
import type {
    HouseStageEvents,
    HouseStageProps,
    Level,
    Shot,
    Where,
} from './stage/types';
import {
    dayOpen,
    editable,
    KEYS,
    moveWalker,
    swingDoors as swing,
    whereOf,
} from './stage/walker';
import type { Walker } from './stage/walker';
import { floorAt, openWay } from './walk';

// The stage a house is shown on in 3D (#140), for HouseView: looked at from
// outside, turned and zoomed (orbit), its ceilings off and the storeys over
// the one chosen lifted away to see in; or walked through at eye height
// (walk) -- the mouse looking once the view has the pointer, W A S D or the
// arrows walking, two thumb pads on a phone -- through doors that open as
// one comes near, up and down its stairs. The sun stands where it would at
// the house's place at the hour asked; the rooms' lights can be put on.
//
// What it costs follows `quality`: shadows and their sharpness, how many
// lights, how fine the picture is. 'auto' starts at medium and drops to low
// when the first two seconds come in under 40 frames a second. Looked at
// from outside it draws only when something changes; walking, every frame.
// The sky follows the hour where the house stands, not the page's theme:
// blue by day, warm at dawn and dusk, dark at night.
//
// Its parts are in stage/: what it is asked and what each quality costs
// (types.ts) and what quality changes (quality.ts), the sun and sky
// (sky.ts), the rooms' lights (roomLights.ts), walking and the doors
// (walker.ts), the view framed or kept on this device (view.ts), a picture
// and a glTF of it (files.ts).

export type {
    HouseMode,
    HouseQuality,
    HouseStageEvents,
    HouseStageProps,
    Shot,
    Where,
} from './stage/types';

export function useHouseStage(
    host: Ref<HTMLElement | undefined>,
    props: HouseStageProps,
    events: HouseStageEvents,
) {
    /** True when this browser can't draw 3D at all. */
    const failed = ref(false);
    /** Frames a second, as last measured. */
    const fps = ref(0);
    /** The quality drawn at now: 'auto' settled into one of the others. */
    const level = ref<Level>(
        props.quality === 'auto' ? 'medium' : props.quality,
    );
    const walking = ref(false);
    /** Whether the view has the pointer (walking on a computer). */
    const locked = ref(false);
    /** Whether this is a touch screen, which walks by thumb pads. */
    const touch = ref(
        typeof window !== 'undefined' &&
            !!window.matchMedia?.('(pointer: coarse)').matches,
    );
    /** How many times the house has been built; a browser test waits on it. */
    const builds = ref(0);
    /** The storey walked on. */
    const walkStorey = ref<string | null>(null);
    /** The thumb pads, each -1 to 1 across and up. */
    const pads = reactive({ move: { x: 0, y: 0 }, look: { x: 0, y: 0 } });

    let renderer: WebGLRenderer | null = null;
    let controls: OrbitControls | null = null;
    let model: HouseModel | null = null;
    let disposed = false;
    const materials = new HouseMaterials();

    const scene = new Scene();
    const camera = new PerspectiveCamera(40, 1, 0.05, 2000);
    const sky = new HemisphereLight('#dceaff', '#8a7a62', 0.9);
    const sun = new DirectionalLight('#fff4e2', 3);
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.03;
    scene.add(sky, sun, sun.target);
    let roomLights: PointLight[] = [];
    // Indoors with the lights on: light all round, as a lit hall has, and a
    // soft light about the walker, so a deep building is never dark
    const indoor = new HemisphereLight('#fff6e8', '#9a958c', 0);
    const lantern = new PointLight('#fff1dc', 0, 16, 1.6);
    scene.add(indoor, camera);
    camera.add(lantern);

    // ---- drawing ----

    let frame = 0;
    let dirty = true;
    let last = 0;
    /** Counting frames: over the first seconds for 'auto', and each second while walking. */
    let counting = { since: 0, frames: 0, until: 0 };

    const draw = () => {
        dirty = true;

        if (!frame && renderer) {
            frame = requestAnimationFrame(tick);
        }
    };

    const tick = (now: number) => {
        frame = 0;

        if (!renderer) {
            return;
        }

        // As long as the frame really took -- a slow device walks as far in a
        // second as a fast one -- but not the long gap of a tab put away
        const dt = last ? Math.min((now - last) / 1000, 0.25) : 1 / 60;
        last = now;
        let busy = false;

        if (walking.value) {
            step(dt);
            busy = true;
        } else if (controls?.update()) {
            busy = true;
        }

        if (swingDoors(dt)) {
            busy = true;
        }

        if (now < counting.until) {
            busy = true;
        }

        if (dirty || busy) {
            renderer.render(scene, camera);
            dirty = false;
            count(now);
        }

        if (busy) {
            // Unless something asked for a frame while this one was drawn
            frame ||= requestAnimationFrame(tick);
        } else if (!frame) {
            last = 0;
            // Still: the next count starts afresh, not across the pause
            counting.since = 0;
        }
    };

    const count = (now: number) => {
        if (!counting.since) {
            counting.since = now;
            counting.frames = 0;

            return;
        }

        counting.frames++;
        const elapsed = now - counting.since;

        if (elapsed >= 1000 || (counting.until && now >= counting.until)) {
            fps.value = Math.round((counting.frames * 1000) / elapsed);
            counting.since = now;
            counting.frames = 0;
        }

        // 'auto' decides once its first seconds are up
        if (counting.until && now >= counting.until) {
            counting.until = 0;

            if (
                props.quality === 'auto' &&
                fps.value < 40 &&
                level.value !== 'low'
            ) {
                level.value = 'low';
            }
        }
    };

    /** Draw flat out for two seconds, counting, then settle what 'auto' draws at. */
    const measure = () => {
        counting = { since: 0, frames: 0, until: performance.now() + 2200 };
        draw();
    };

    // ---- the sky ----

    /** The sun where it is at the hour, its shadows over the whole house, and the sky to go with it. */
    const placeSun = () => {
        lightTheSky({ scene, sun, sky }, model?.bounds, props);
        draw();
    };

    // ---- what is shown ----

    const storeyIndex = () => {
        if (!model || !props.storey) {
            return Infinity;
        }

        const index = model.storeys.findIndex((s) => s.id === props.storey);

        return index < 0 ? Infinity : index;
    };

    /** From outside: ceilings off, storeys over the chosen one away, the roof as asked. Walking: all of it. */
    const showWhat = () => {
        if (!model) {
            return;
        }

        const chosen = storeyIndex();
        model.storeys.forEach((storey, index) => {
            storey.group.visible = walking.value || index <= chosen;
            storey.group.traverse((object) => {
                if (object.userData.ceiling) {
                    object.visible = walking.value;
                } else if (object.userData.roof) {
                    object.visible = walking.value || props.roof;
                }
            });
        });
        placeLights();
        draw();
    };

    /** The rooms' lights, at their ceilings: those of the storey walked on (or looked into) first, the largest rooms first. */
    const placeLights = () => {
        roomLights.forEach((light) => {
            scene.remove(light);
            light.dispose();
        });
        roomLights = [];

        indoor.intensity = props.lights ? (walking.value ? 0.9 : 0.55) : 0;
        lantern.intensity = props.lights && walking.value ? 5 : 0;

        if (!model || !props.lights) {
            draw();

            return;
        }

        for (const light of roomLightsOf(model, {
            chosen: storeyIndex(),
            walking: walking.value,
            walkStorey: walkStorey.value,
            budget: LEVELS[level.value].lights,
        })) {
            scene.add(light);
            roomLights.push(light);
        }

        draw();
    };

    /** Shadows, lights and how fine the picture is, for the quality drawn at. */
    const applyLevel = () => {
        if (!renderer) {
            return;
        }

        drawAt(renderer, sun, scene, LEVELS[level.value]);
        resize();
        placeLights();
    };

    /** The camera back far enough to have the whole house in view; false while there is nothing yet. */

    // ---- where the view was, kept on this device ----

    const keptKey = () => keptKeyOf(props.remember);
    let keepTimer: ReturnType<typeof setTimeout> | null = null;

    /** The view as it is now, written down. */
    const writeView = () => {
        const key = keptKey();

        if (!key || !framed) {
            return;
        }

        const orbit =
            walking.value && orbitView
                ? orbitView
                : {
                      position: camera.position,
                      target: controls?.target ?? new Vector3(),
                  };
        const kept: Kept = {
            orbit: {
                position: orbit.position.toArray(),
                target: orbit.target.toArray(),
            },
            walk: walking.value
                ? {
                      at: { ...walker.at },
                      yaw: walker.yaw,
                      pitch: walker.pitch,
                      storey: walkStorey.value,
                  }
                : null,
        };

        writeKept(key, kept);
    };

    /**
     * The view kept as it changes: at most every 0.4 s -- a view settling
     * after a turn changes a little every frame, so waiting for it to stop
     * would never keep it -- and once more as it closes.
     */
    const keepView = () => {
        if (keepTimer || !keptKey() || !framed) {
            return;
        }

        keepTimer = setTimeout(() => {
            keepTimer = null;
            writeView();
        }, 400);
    };

    /** Back to where the view was left: answers whether there was one. */
    const restoreView = (): boolean => {
        const key = keptKey();

        if (!key || !model) {
            return false;
        }

        const kept = readKept(key);

        if (!kept) {
            return false;
        }

        camera.position.fromArray(kept.orbit.position);
        controls?.target.fromArray(kept.orbit.target);

        if (controls) {
            const radius =
                model.bounds.getBoundingSphere(new Sphere()).radius || 5;
            controls.maxDistance = Math.max(
                radius * 8,
                camera.position.distanceTo(controls.target) * 2,
            );
            controls.update();
        }

        if (kept.walk) {
            const walk = kept.walk;
            // Walking where it was, facing the way it was
            setTimeout(() => {
                walkFrom(
                    { x: walk.at.x * 100, y: walk.at.y * 100 },
                    walk.storey,
                );
                walker.yaw = walk.yaw;
                walker.pitch = walk.pitch;
                placeCamera();
                draw();
            });
        }

        return true;
    };

    // ---- building ----

    /** What the house is made from: the plan's own pieces and its settings. */
    const source = computed(() =>
        JSON.stringify([
            props.items.filter(
                (item) => isPlanKind(item.kind) && item.plan && !item.hidden,
            ),
            props.settings ?? null,
        ]),
    );
    let building = false;
    let again = false;
    let framed = false;
    let measured = false;
    let waiting: { point: Point; storey: string | null } | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const build = async () => {
        if (building) {
            again = true;

            return;
        }

        building = true;

        try {
            const wasm = await loadManifold();

            if (disposed) {
                return;
            }

            const plan = JSON.parse(source.value) as [
                PlanItem[],
                Partial<PlanSettings> | null,
            ];
            const next = buildHouse(wasm, plan[0], plan[1], { materials });

            if (disposed) {
                next.dispose();

                return;
            }

            if (model) {
                scene.remove(model.group, model.site);
                model.dispose();
            }

            model = next;
            scene.add(model.group, model.site);
            builds.value++;

            // Framed once, when there is first something to frame; kept after
            // -- where it was left last time, when it was kept
            if (!framed) {
                framed =
                    restoreView() || frameHouse(camera, controls, model.bounds);
            }

            if (!measured && props.quality === 'auto') {
                measured = true;
                measure();
            }

            placeSun();
            showWhat();

            if (
                walking.value &&
                walkStorey.value &&
                !model.storeys.some((s) => s.id === walkStorey.value)
            ) {
                walkStorey.value = model.storeys[0]?.id ?? null;
            }

            if (waiting) {
                const { point, storey } = waiting;
                waiting = null;
                walkFrom(point, storey);
            } else if (props.mode === 'walk' && !walking.value) {
                startWalking();
            }
        } catch (error) {
            console.error('The house could not be built in 3D', error);
        } finally {
            building = false;

            if (again && !disposed) {
                again = false;
                void build();
            }
        }
    };

    watch(source, () => {
        if (timer) {
            clearTimeout(timer);
        }

        timer = setTimeout(() => {
            timer = null;
            void build();
        }, 150);
    });

    // ---- walking ----

    const walker: Walker = {
        at: { x: 0, y: 0 } as Point,
        eyeY: 1.6,
        yaw: 0,
        pitch: 0,
        said: 0,
        saidAt: '',
    };
    const held = new Set<string>();
    let orbitView: { position: Vector3; target: Vector3 } | null = null;
    let unlockedAt = 0;

    const canvas = () => renderer?.domElement ?? null;

    /** Walk from `point` (board units) on `storey`, facing the way with most room. */
    const walkFrom = (point: Point, storey: string | null = null) => {
        if (!model) {
            waiting = { point, storey };

            return;
        }

        const on =
            model.storeys.find((s) => s.id === storey) ?? model.storeys[0];

        if (!on) {
            return;
        }

        walker.at = { x: point.x / 100, y: point.y / 100 };
        const ground = floorAt(model, on.id, walker.at);
        walkStorey.value = ground.storey;
        walker.yaw = -openWay(walker.at, model.colliders(ground.storey));
        walker.pitch = 0;
        walker.eyeY = ground.y + props.eye;

        if (!walking.value) {
            orbitView = {
                position: camera.position.clone(),
                target: controls?.target.clone() ?? new Vector3(),
            };
            walking.value = true;
        }

        if (controls) {
            controls.enabled = false;
        }

        camera.fov = 70;
        camera.updateProjectionMatrix();
        placeCamera();
        showWhat();

        if (props.mode !== 'walk') {
            events.mode('walk');
        }

        draw();
    };

    /** Walking begun from the plan's toolbar: from the middle of the largest room on the storey looked at. */
    const startWalking = () => {
        if (!model) {
            return;
        }

        const chosen = storeyIndex();
        const storey =
            model.storeys[Math.min(chosen, model.storeys.length - 1)] ??
            model.storeys[0];
        const rooms = model.rooms
            .filter((room) => room.storey === storey?.id)
            .sort((a, b) => b.area - a.area);
        const centre =
            rooms[0]?.centre ??
            (model.bounds.isEmpty()
                ? { x: 0, y: 0 }
                : {
                      x: model.bounds.getCenter(new Vector3()).x,
                      y: model.bounds.getCenter(new Vector3()).z,
                  });
        walkFrom({ x: centre.x * 100, y: centre.y * 100 }, storey?.id ?? null);
    };

    const stopWalking = () => {
        if (!walking.value) {
            return;
        }

        walking.value = false;
        held.clear();

        if (
            document.pointerLockElement &&
            document.pointerLockElement === canvas()
        ) {
            document.exitPointerLock();
        }

        camera.fov = 40;
        camera.updateProjectionMatrix();

        if (orbitView) {
            camera.position.copy(orbitView.position);
            controls?.target.copy(orbitView.target);
        }

        keepView();

        if (controls) {
            controls.enabled = true;
            controls.update();
        }

        showWhat();
        draw();
    };

    const placeCamera = () => {
        camera.position.set(walker.at.x, walker.eyeY, walker.at.y);
        camera.rotation.set(walker.pitch, walker.yaw, 0, 'YXZ');
    };

    /** One frame's walk: keys and pads, walls slid along, the floor or stair underfoot. */
    const step = (dt: number) => {
        if (!model || !walkStorey.value) {
            return;
        }

        moveWalker(
            walker,
            model,
            walkStorey.value,
            held,
            pads,
            dt,
            props.speed,
        );

        const ground = floorAt(model, walkStorey.value, walker.at);

        if (ground.storey !== walkStorey.value) {
            walkStorey.value = ground.storey;
            placeLights();
        }

        const eyeY = ground.y + props.eye;
        walker.eyeY += (eyeY - walker.eyeY) * Math.min(1, dt * 12);
        placeCamera();
        tell();
    };

    /** Where the walker is, told at most ten times a second and only when it changed. */
    const tell = () => {
        const now = performance.now();

        if (now - walker.said < 100 || !walkStorey.value) {
            return;
        }

        const where: Where = whereOf(walker, walkStorey.value);
        const key = JSON.stringify(where);

        if (key !== walker.saidAt) {
            walker.said = now;
            walker.saidAt = key;
            events.where(where);
            keepView();
        }
    };

    /** Doors open as a walker comes near and shut behind; answers whether any moved. */
    const swingDoors = (dt: number): boolean =>
        !!model &&
        swing(
            model,
            walker,
            { on: walking.value, storey: walkStorey.value },
            props.time,
            dt,
        );

    // ---- the walker's keys, mouse and pointer ----

    const onKeyDown = (event: KeyboardEvent) => {
        if (!walking.value || editable(event.target)) {
            return;
        }

        const ours =
            locked.value ||
            (!!host.value && host.value.contains(document.activeElement));

        if (!ours) {
            return;
        }

        if (event.code === 'Escape') {
            // The first Escape lets go of the pointer (the browser's own);
            // one more stops walking
            if (!locked.value && performance.now() - unlockedAt > 300) {
                stopWalking();
                events.mode('orbit');
            }

            return;
        }

        const key = KEYS[event.code];

        if (key) {
            held.add(key);
            event.preventDefault();
            draw();
        }
    };

    const onKeyUp = (event: KeyboardEvent) => {
        const key = KEYS[event.code];

        if (key) {
            held.delete(key);
        }
    };

    const onBlur = () => held.clear();

    const look = (dx: number, dy: number) => {
        walker.yaw -= dx * 0.0025;
        walker.pitch = Math.max(
            -1.4,
            Math.min(1.4, walker.pitch - dy * 0.0025),
        );
        draw();
    };

    const onMouseMove = (event: MouseEvent) => {
        if (walking.value && locked.value) {
            look(event.movementX, event.movementY);
        }
    };

    const onLockChange = () => {
        const was = locked.value;
        locked.value = !!canvas() && document.pointerLockElement === canvas();

        if (was && !locked.value) {
            unlockedAt = performance.now();
        }
    };

    // Without the pointer (it was refused, or not asked yet), a drag looks round
    let dragging: number | null = null;

    const onPointerDown = (event: PointerEvent) => {
        if (event.pointerType === 'touch') {
            touch.value = true;
        }

        if (!walking.value || event.pointerType === 'touch') {
            return;
        }

        host.value?.focus({ preventScroll: true });

        if (!locked.value) {
            dragging = event.pointerId;

            try {
                const asked = canvas()?.requestPointerLock() as unknown;

                if (asked instanceof Promise) {
                    asked.catch(() => {});
                }
            } catch {
                // Refused: dragging looks round instead
            }
        }
    };

    const onPointerMove = (event: PointerEvent) => {
        if (
            walking.value &&
            !locked.value &&
            dragging === event.pointerId &&
            event.buttons
        ) {
            look(event.movementX, event.movementY);
        }
    };

    const onPointerUp = () => (dragging = null);

    // ---- what the page asks of it ----

    watch(
        () => props.mode,
        (mode) => {
            if (mode === 'walk' && !walking.value) {
                startWalking();
            } else if (mode === 'orbit') {
                stopWalking();
            }
        },
    );
    watch(() => [props.storey, props.roof], showWhat);
    watch(() => props.lights, placeLights);
    watch(() => [props.time, props.date], placeSun);
    watch(
        () => props.quality,
        (quality) => {
            if (quality === 'auto') {
                level.value = 'medium';
                measure();
            } else {
                level.value = quality;
            }
        },
    );
    watch(level, applyLevel);
    watch(walking, (now) => {
        if (renderer) {
            // A touch walks by the pads; from outside it turns the house
            renderer.domElement.style.touchAction = 'none';
            renderer.domElement.style.cursor = now ? 'crosshair' : '';
        }
    });

    // ---- pictures and files ----

    /** A PNG of the view as it is now. */
    const picture = (): Promise<Blob> => pictureOf(renderer, scene, camera);

    /**
     * The house from where a shot says, drawn at once: a JPEG data URL, or
     * null with nothing built yet.
     */
    const shoot = (shot: Shot): string | null => {
        if (!renderer || !model) {
            return null;
        }

        if ('walk' in shot) {
            const { at, yaw, pitch, storey, eye } = shot.walk;
            walkFrom({ x: at.x * 100, y: at.y * 100 }, storey);
            walker.yaw = yaw;
            walker.pitch = pitch;

            if (eye !== undefined) {
                walker.eyeY += eye - props.eye;
            }

            placeCamera();
        } else {
            if (walking.value) {
                stopWalking();
            }

            camera.position.fromArray(shot.orbit.position);
            controls?.target.fromArray(shot.orbit.target);
            camera.lookAt(new Vector3().fromArray(shot.orbit.target));
            camera.updateProjectionMatrix();
        }

        // Doors as they stand at this hour, at once: no one walking by
        for (const door of model.doors) {
            door.open(dayOpen(door, props.time) ? 1 : 0);
        }

        showWhat();
        renderer.render(scene, camera);

        return renderer.domElement.toDataURL('image/jpeg', 0.86);
    };

    /** The house as a binary glTF: metres, y up, each part named; the lawn and lights left out. */
    const exportGlb = (): Promise<Blob> => glbOf(model);

    // ---- setting up and letting go ----

    const resize = () => {
        const box = host.value?.getBoundingClientRect();

        if (!renderer || !box?.width || !box.height) {
            return;
        }

        renderer.setSize(box.width, box.height, false);
        camera.aspect = box.width / box.height;
        camera.updateProjectionMatrix();
        draw();
    };

    useResizeObserver(host, resize);

    onMounted(() => {
        try {
            renderer = new WebGLRenderer({
                antialias: props.quality !== 'low',
                powerPreference: 'high-performance',
            });
        } catch {
            failed.value = true;

            return;
        }

        renderer.outputColorSpace = SRGBColorSpace;
        renderer.toneMapping = AgXToneMapping;
        renderer.toneMappingExposure = 1.1;
        renderer.shadowMap.type = PCFShadowMap;
        renderer.domElement.classList.add('house-canvas');
        renderer.domElement.style.touchAction = 'none';
        host.value?.prepend(renderer.domElement);

        // Soft light from all round, for what reflects
        const environment = new PMREMGenerator(renderer);
        const room = new RoomEnvironment();
        scene.environment = environment.fromScene(room, 0.04).texture;
        room.dispose();
        environment.dispose();

        // Until there is a house to frame: over where it will be
        camera.position.set(10, 9, 14);
        camera.lookAt(0, 0, 0);
        controls = new OrbitControls(camera, renderer.domElement);
        controls.enableDamping = true;
        controls.maxPolarAngle = Math.PI / 2 - 0.04;
        controls.minDistance = 1;
        controls.addEventListener('change', draw);
        controls.addEventListener('change', keepView);

        const element = renderer.domElement;
        element.addEventListener('pointerdown', onPointerDown);
        element.addEventListener('pointermove', onPointerMove);
        element.addEventListener('pointerup', onPointerUp);
        element.addEventListener('pointercancel', onPointerUp);
        window.addEventListener('keydown', onKeyDown);
        window.addEventListener('keyup', onKeyUp);
        window.addEventListener('blur', onBlur);
        document.addEventListener('mousemove', onMouseMove);
        document.addEventListener('pointerlockchange', onLockChange);

        applyLevel();
        placeSun();
        void build();
    });

    onBeforeUnmount(() => {
        if (keepTimer) {
            clearTimeout(keepTimer);
        }

        writeView();
        disposed = true;
        cancelAnimationFrame(frame);

        if (timer) {
            clearTimeout(timer);
        }

        window.removeEventListener('keydown', onKeyDown);
        window.removeEventListener('keyup', onKeyUp);
        window.removeEventListener('blur', onBlur);
        document.removeEventListener('mousemove', onMouseMove);
        document.removeEventListener('pointerlockchange', onLockChange);

        if (renderer) {
            const element = renderer.domElement;
            element.removeEventListener('pointerdown', onPointerDown);
            element.removeEventListener('pointermove', onPointerMove);
            element.removeEventListener('pointerup', onPointerUp);
            element.removeEventListener('pointercancel', onPointerUp);

            if (document.pointerLockElement === element) {
                document.exitPointerLock();
            }
        }

        controls?.dispose();
        roomLights.forEach((light) => light.dispose());
        sun.shadow.map?.dispose();
        model?.dispose();
        model = null;
        materials.dispose();
        scene.environment?.dispose();
        renderer?.dispose();
        // Browsers keep only so many 3D canvases; give this one back now
        renderer?.forceContextLoss();
        renderer = null;
    });

    return {
        failed,
        fps,
        level,
        walking,
        locked,
        touch,
        builds,
        walkStorey,
        pads,
        walkFrom,
        picture,
        shoot,
        exportGlb,
    };
}
