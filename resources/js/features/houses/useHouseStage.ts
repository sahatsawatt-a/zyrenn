import { useResizeObserver } from '@vueuse/core';
import {
    AgXToneMapping,
    Color,
    DirectionalLight,
    HemisphereLight,
    Mesh,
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
import type { Material } from 'three';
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
import { sunDirection, sunPosition } from './sun';
import { floorAt, openWay, slide } from './walk';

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

export type HouseQuality = 'auto' | 'low' | 'medium' | 'high';
export type HouseMode = 'orbit' | 'walk';

/** Where a walker is, for the plan to mark: board units, its storey, which way it faces (degrees clockwise from up the plan). */
export type Where = { x: number; y: number; storey: string; heading: number };

/**
 * One picture of the house, for a look at it from afar (pages/houses/Views):
 * stood somewhere inside -- metres on the plan, y down it as the board has
 * it; yaw 0 faces north, a quarter turn west -- or from outside, the camera
 * and what it looks at in the scene's metres (y up).
 */
export type Shot =
    | {
          walk: {
              at: { x: number; y: number };
              yaw: number;
              pitch: number;
              storey: string | null;
              /** Eye height, metres; left out, as walking has it. */
              eye?: number;
          };
      }
    | {
          orbit: {
              position: [number, number, number];
              target: [number, number, number];
          };
      };

export type HouseStageProps = {
    items: PlanItem[];
    settings: Partial<PlanSettings> | null | undefined;
    quality: HouseQuality;
    mode: HouseMode;
    /** The storey looked into from outside: those over it are lifted away. Left out, all of them. */
    storey: string | null;
    /** The hour on the clocks there, 6 to 19. */
    time: number;
    /** The day, for the sun; left out, today. */
    date: Date | string | null;
    roof: boolean;
    lights: boolean;
    /** Eye height, metres. */
    eye: number;
    /** Walking pace, metres a second (Shift runs at twice it). */
    speed?: number;
    /**
     * Kept on this device under this name (a board's ref): where the view
     * was -- looking round or walking -- to open there again.
     */
    remember?: string | null;
};

export type HouseStageEvents = {
    where: (where: Where) => void;
    mode: (mode: HouseMode) => void;
};

type Level = 'low' | 'medium' | 'high';

/** What each quality costs. */
const LEVELS: Record<Level, { ratio: number; shadow: number; lights: number }> =
    {
        low: { ratio: 1, shadow: 0, lights: 4 },
        medium: { ratio: 1.5, shadow: 1024, lights: 10 },
        high: { ratio: 2, shadow: 2048, lights: 18 },
    };

/** Walking pace, metres a second; Shift doubles it. */
const PACE = 1.4;
/** Doors open for a walker this near, metres. */
const DOOR_REACH = 1.2;
const KEYS: Record<string, 'forward' | 'back' | 'left' | 'right' | 'run'> = {
    KeyW: 'forward',
    ArrowUp: 'forward',
    KeyS: 'back',
    ArrowDown: 'back',
    KeyA: 'left',
    ArrowLeft: 'left',
    KeyD: 'right',
    ArrowRight: 'right',
    ShiftLeft: 'run',
    ShiftRight: 'run',
};

const smooth = (from: number, to: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - from) / (to - from)));

    return t * t * (3 - 2 * t);
};

const editable = (target: EventTarget | null) =>
    target instanceof HTMLElement &&
    (target.isContentEditable ||
        ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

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

    const dateOf = () => {
        const given = props.date ? new Date(props.date) : new Date();

        return Number.isNaN(given.getTime()) ? new Date() : given;
    };

    /** The sun where it is at the hour, its shadows over the whole house, and the sky to go with it. */
    const placeSun = () => {
        const site = props.settings?.site ?? { lat: 13.7563, lng: 100.5018 };
        const position = sunPosition(site.lat, site.lng, dateOf(), props.time);
        const way = sunDirection(position, props.settings?.north ?? 0);
        const day = smooth(-4, 12, position.elevation);
        const high = smooth(5, 40, position.elevation);
        const bounds = model?.bounds;
        const middle =
            bounds && !bounds.isEmpty()
                ? bounds.getCenter(new Vector3())
                : new Vector3();
        const radius =
            bounds && !bounds.isEmpty()
                ? bounds.getBoundingSphere(new Sphere()).radius + 1
                : 10;

        sun.position.set(
            middle.x + way.x * radius * 2,
            middle.y + Math.max(way.y, 0.02) * radius * 2,
            middle.z + way.z * radius * 2,
        );
        sun.target.position.copy(middle);
        sun.target.updateMatrixWorld();
        const shadow = sun.shadow.camera;
        shadow.left = -radius;
        shadow.right = radius;
        shadow.top = radius;
        shadow.bottom = -radius;
        shadow.near = 0.1;
        shadow.far = radius * 4;
        shadow.updateProjectionMatrix();
        sun.intensity = 3.2 * day * (0.5 + 0.5 * high);
        sun.color.set('#ffb36b').lerp(new Color('#fff6e8'), high);
        sky.intensity = 0.15 + 0.85 * day;
        scene.environmentIntensity = 0.08 + 0.27 * day;

        const air = new Color('#1d2438')
            .lerp(new Color('#f1b88c'), smooth(-6, 2, position.elevation))
            .lerp(new Color('#a9c9ea'), high);
        scene.background = air;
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

        const chosen = storeyIndex();
        const here = walking.value
            ? walkStorey.value
            : (model.storeys[Math.min(chosen, model.storeys.length - 1)]?.id ??
              null);
        const shown = model.rooms.filter(
            (room) =>
                walking.value ||
                model!.storeys.findIndex((s) => s.id === room.storey) <= chosen,
        );
        const order = [...shown].sort(
            (a, b) =>
                Number(b.storey === here) - Number(a.storey === here) ||
                b.area - a.area,
        );

        // A long room -- an aisle, a hall -- has its lights spread along
        // it, up to the budget the quality allows
        let budget = LEVELS[level.value].lights;

        for (const room of order) {
            if (budget <= 0) {
                break;
            }

            const xs = room.polygon.map((p) => p.x);
            const ys = room.polygon.map((p) => p.y);
            const long = {
                x: Math.max(...xs) - Math.min(...xs),
                y: Math.max(...ys) - Math.min(...ys),
            };
            const run = Math.max(long.x, long.y);
            const count = Math.min(budget, Math.max(1, Math.round(run / 9)));
            budget -= count;

            for (let k = 0; k < count; k++) {
                const t = (k + 0.5) / count;
                const along =
                    long.x >= long.y
                        ? { x: Math.min(...xs) + long.x * t, y: room.centre.y }
                        : { x: room.centre.x, y: Math.min(...ys) + long.y * t };
                const light = new PointLight(
                    '#ffe2bd',
                    4 * Math.min(2.5, Math.max(0.8, room.area / count / 12)),
                    0,
                    1.6,
                );
                light.position.set(along.x, room.ceilingY - 0.2, along.y);
                light.name = `Light ${room.name}`;
                scene.add(light);
                roomLights.push(light);
            }
        }

        draw();
    };

    /** Shadows, lights and how fine the picture is, for the quality drawn at. */
    const applyLevel = () => {
        if (!renderer) {
            return;
        }

        const look = LEVELS[level.value];
        renderer.setPixelRatio(
            Math.min(window.devicePixelRatio || 1, look.ratio),
        );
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
                    .forEach(
                        (material: Material) => (material.needsUpdate = true),
                    );
            }
        });
        resize();
        placeLights();
    };

    /** The camera back far enough to have the whole house in view; false while there is nothing yet. */
    const frameHouse = (): boolean => {
        if (!model || model.bounds.isEmpty()) {
            return false;
        }

        const middle = model.bounds.getCenter(new Vector3());
        const radius = model.bounds.getBoundingSphere(new Sphere()).radius || 5;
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
    };

    // ---- where the view was, kept on this device ----

    type Kept = {
        orbit: { position: number[]; target: number[] };
        walk: {
            at: Point;
            yaw: number;
            pitch: number;
            storey: string | null;
        } | null;
    };
    const keptKey = () =>
        props.remember ? `zyrenn.house-view.${props.remember}` : null;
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

        try {
            localStorage.setItem(key, JSON.stringify(kept));
        } catch {
            // (a full or private store: it opens framed next time)
        }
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

        let kept: Kept | null = null;

        try {
            kept = JSON.parse(
                localStorage.getItem(key) ?? 'null',
            ) as Kept | null;
        } catch {
            kept = null;
        }

        if (!kept?.orbit?.position || kept.orbit.position.length !== 3) {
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
                framed = restoreView() || frameHouse();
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

    const walker = {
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

        walker.yaw -= pads.look.x * 2.2 * dt;
        walker.pitch = Math.max(
            -1.4,
            Math.min(1.4, walker.pitch + pads.look.y * 1.2 * dt),
        );
        let ahead =
            (held.has('forward') ? 1 : 0) -
            (held.has('back') ? 1 : 0) +
            pads.move.y;
        let aside =
            (held.has('right') ? 1 : 0) -
            (held.has('left') ? 1 : 0) +
            pads.move.x;
        const much = Math.hypot(ahead, aside);

        if (much > 1) {
            ahead /= much;
            aside /= much;
        }

        if (much > 0.01) {
            const pace = (props.speed ?? PACE) * (held.has('run') ? 2 : 1) * dt;
            const sin = Math.sin(walker.yaw);
            const cos = Math.cos(walker.yaw);
            const to = {
                x: walker.at.x + (-sin * ahead + cos * aside) * pace,
                y: walker.at.y + (-cos * ahead - sin * aside) * pace,
            };
            const moved = slide(
                walker.at,
                to,
                model.colliders(walkStorey.value),
            );
            // Kept on the lawn
            const edge = model.site.geometry.boundingBox;

            if (edge) {
                moved.x = Math.min(
                    edge.max.x - 1,
                    Math.max(edge.min.x + 1, moved.x),
                );
                moved.y = Math.min(
                    edge.max.z - 1,
                    Math.max(edge.min.z + 1, moved.y),
                );
            }

            walker.at = moved;
        }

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

        const where: Where = {
            x: Math.round(walker.at.x * 1000) / 10,
            y: Math.round(walker.at.y * 1000) / 10,
            storey: walkStorey.value,
            heading: Math.round(
                ((((-walker.yaw * 180) / Math.PI) % 360) + 360) % 360,
            ),
        };
        const key = JSON.stringify(where);

        if (key !== walker.saidAt) {
            walker.said = now;
            walker.saidAt = key;
            events.where(where);
            keepView();
        }
    };

    /** Whether a door stands open of itself now: one open by day, in the day. */
    const dayOpen = (door: { dayOpen?: boolean }) =>
        !!door.dayOpen && props.time >= 8 && props.time < 18;

    /** Doors open as a walker comes near and shut behind; answers whether any moved. */
    const swingDoors = (dt: number): boolean => {
        if (!model) {
            return false;
        }

        let moved = false;

        for (const door of model.doors) {
            const near =
                walking.value &&
                door.storey === walkStorey.value &&
                Math.hypot(
                    door.centre.x - walker.at.x,
                    door.centre.y - walker.at.y,
                ) < DOOR_REACH;
            const goal = near || dayOpen(door) ? 1 : 0;

            if (door.amount !== goal) {
                const by = dt * 1.6;
                door.open(
                    goal > door.amount
                        ? Math.min(goal, door.amount + by)
                        : Math.max(goal, door.amount - by),
                );
                moved = true;
            }
        }

        return moved;
    };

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
    const picture = (): Promise<Blob> =>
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
            door.open(dayOpen(door) ? 1 : 0);
        }

        showWhat();
        renderer.render(scene, camera);

        return renderer.domElement.toDataURL('image/jpeg', 0.86);
    };

    /** The house as a binary glTF: metres, y up, each part named; the lawn and lights left out. */
    const exportGlb = async (): Promise<Blob> => {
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
    };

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
