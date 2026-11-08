<script setup lang="ts">
import { useMutationObserver } from '@vueuse/core';
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import {
    BoxGeometry,
    BufferAttribute,
    BufferGeometry,
    Group,
    LineBasicMaterial,
    LineSegments,
    Mesh,
    MeshStandardMaterial,
    Plane,
    PlaneGeometry,
    Quaternion,
    Raycaster,
    SphereGeometry,
    Vector2,
    Vector3,
} from 'three';
import { useModelStage } from '@/components/model/useModelStage';
import { addPieces, letGo } from '@/features/designs/engine/meshes';
import type { Robot } from './useRobot';
import type { World } from './worlds';

// A robot in its world (#145): the floor, its walls, blocks and ramps, the
// dark line to follow, the blocks that move (#154), and the robot's bodies
// where the physics (or its joints alone) put them, each frame. A distance
// sensor's ray is drawn as far as it sees. Z up, metres, as the physics has
// it.
/** What the view draws: a robot being tried, or a challenge's trial (#165). */
export type RobotShown = Pick<
    Robot,
    | 'rig'
    | 'bodies'
    | 'placed'
    | 'things'
    | 'rays'
    | 'world'
    | 'joints'
    | 'sensors'
    | 'reachTip'
>;

const props = defineProps<{ robot: RobotShown; color?: string | null }>();

const host = ref<HTMLElement>();
// Turned by a drag, unless the drag is a tip's
const turnable = ref(true);
const stage = useModelStage(host, turnable);

// Three.js stands on Y: the world turned to stand on Z
const root = new Group();
root.rotation.x = -Math.PI / 2;
const floorGroup = new Group();
floorGroup.rotation.x = -Math.PI / 2;
stage.scene.add(floorGroup);

// The walls and the line stand with the floor, out of what is framed: the
// view is framed on the robot, and a car's room to drive round it
const arena = new Group();
// The blocks that move, each a mesh in the world's order
const movable = new Group();
floorGroup.add(arena, movable);
const robotGroup = new Group();
const room = new Mesh(
    new BoxGeometry(0.8, 0.8, 0.2),
    new MeshStandardMaterial({ visible: false }),
);
room.userData.unpictured = true;
root.add(robotGroup, room);

/** Each body: an outer group placed by the physics, its meshes inside in the design's units. */
let bodyGroups = new Map<string, Group>();
/** How many bodies are drawn: for a check to see the robot is there. */
const drawn = ref(0);
const raysGeometry = new BufferGeometry();
const rayLines = new LineSegments(
    raysGeometry,
    new LineBasicMaterial({ color: '#ef4444' }),
);
rayLines.userData.unpictured = true;
root.add(rayLines);

// The floor follows the page's theme, as the stage's background does: a
// light floor in a dark page glares
const dark = ref(document.documentElement.classList.contains('dark'));
useMutationObserver(
    document.documentElement,
    () => (dark.value = document.documentElement.classList.contains('dark')),
    { attributes: true, attributeFilter: ['class'] },
);
const floorColour = () => (dark.value ? '#52525b' : '#e7e5e4');

const drawWorld = (world: World) => {
    // A copy: the list shrinks as they go
    for (const child of floorGroup.children.slice()) {
        if (child !== arena && child !== movable) {
            letGo(child);
            floorGroup.remove(child);
        }
    }

    letGo(arena);
    arena.clear();
    letGo(movable);
    movable.clear();

    const floor = new Mesh(
        new PlaneGeometry(world.floor * 2, world.floor * 2),
        new MeshStandardMaterial({ color: floorColour(), roughness: 0.95 }),
    );
    floor.position.z = -0.0005;
    floorGroup.add(floor);

    for (const block of world.blocks) {
        const mesh = new Mesh(
            new BoxGeometry(...block.size),
            new MeshStandardMaterial({ color: block.color, roughness: 0.8 }),
        );
        mesh.position.set(...block.at);
        mesh.rotation.y = ((block.pitch ?? 0) * Math.PI) / 180;
        arena.add(mesh);
    }

    for (const thing of world.things) {
        const mesh = new Mesh(
            new BoxGeometry(...thing.size),
            new MeshStandardMaterial({ color: thing.color, roughness: 0.7 }),
        );
        mesh.position.set(...thing.at);
        movable.add(mesh);
    }

    if (world.line) {
        // A strip along the loop, as wide as the tape
        const { points, width } = world.line;
        const positions: number[] = [];
        const index: number[] = [];

        points.forEach(([x, y], i) => {
            const [nx, ny] = points[(i + 1) % points.length];
            const [px, py] = points[(i - 1 + points.length) % points.length];
            const [dx, dy] = [nx - px, ny - py];
            const long = Math.hypot(dx, dy) || 1;
            const [ox, oy] = [
                (-dy / long) * (width / 2),
                (dx / long) * (width / 2),
            ];
            positions.push(x + ox, y + oy, 0.0004, x - ox, y - oy, 0.0004);
            const a = i * 2;
            const b = ((i + 1) % points.length) * 2;
            index.push(a, a + 1, b, b, a + 1, b + 1);
        });

        const geometry = new BufferGeometry();
        geometry.setAttribute(
            'position',
            new BufferAttribute(new Float32Array(positions), 3),
        );
        geometry.setIndex(index);
        geometry.computeVertexNormals();
        arena.add(
            new Mesh(
                geometry,
                new MeshStandardMaterial({ color: '#111827', roughness: 0.9 }),
            ),
        );
    }
};

const drawRobot = () => {
    const bodies = props.robot.bodies.value;

    for (const group of bodyGroups.values()) {
        letGo(group);
    }

    robotGroup.clear();
    bodyGroups = new Map();
    drawn.value = 0;

    if (!bodies) {
        return;
    }

    const scale = props.robot.rig.value.mm / 1000;

    for (const [key, built] of bodies.built) {
        const outer = new Group();
        const inner = new Group();
        inner.scale.setScalar(scale);
        addPieces(inner, built, props.color ?? null);
        outer.add(inner);
        outer.userData.body = key;
        robotGroup.add(outer);
        bodyGroups.set(key, outer);
    }

    drawn.value = bodyGroups.size;
};

// ---- a tip, dragged (#164) ----

/** Each tip's point: on its body, so it goes where the body goes. */
let tipMarks = new Map<string, Mesh>();

const drawTips = () => {
    for (const mark of tipMarks.values()) {
        mark.removeFromParent();
        letGo(mark);
    }

    tipMarks = new Map();
    const mm = props.robot.rig.value.mm || 1;

    for (const tip of props.robot.rig.value.tips) {
        const inner = bodyGroups.get(tip.on ?? '')?.children[0];

        if (!inner) {
            continue;
        }

        // Seen through the arm, about a centimetre across
        const mark = new Mesh(
            new SphereGeometry(6 / mm, 20, 14),
            new MeshStandardMaterial({
                color: '#f97316',
                emissive: '#f97316',
                emissiveIntensity: 0.4,
                depthTest: false,
                transparent: true,
                opacity: 0.9,
            }),
        );
        mark.renderOrder = 10;
        mark.position.set(...tip.at);
        mark.userData.unpictured = true;
        mark.userData.tip = tip.name;
        inner.add(mark);
        tipMarks.set(tip.name, mark);
    }

    stage.draw();
};

const raycaster = new Raycaster();
const pointer = new Vector2();
const dragPlane = new Plane();
const hit = new Vector3();
let dragging: string | null = null;
/** Where each tip is on the screen, px from the view's corner: for a check to find it by. */
const tipsOnScreen = ref<Record<string, [number, number]>>({});
/** Where the camera is, mm: for a check that a tip's drag didn't turn the view. */
const cameraAt = ref('');
const seen = new Vector3();
const findTips = () => {
    const box = host.value?.getBoundingClientRect();

    if (!box) {
        return;
    }

    const out: Record<string, [number, number]> = {};

    for (const [name, mark] of tipMarks) {
        mark.getWorldPosition(seen).project(stage.camera);
        out[name] = [
            Math.round(((seen.x + 1) / 2) * box.width),
            Math.round(((1 - seen.y) / 2) * box.height),
        ];
    }

    tipsOnScreen.value = out;
    cameraAt.value = stage.camera.position
        .toArray()
        .map((n) => Math.round(n * 1000))
        .join(',');
};
let pending: [number, number, number] | null = null;
let raf = 0;

/** The tip under the pointer, and where on it. */
const tipUnder = (event: PointerEvent) => {
    const box = host.value?.getBoundingClientRect();

    if (!box || !tipMarks.size) {
        return null;
    }

    pointer.set(
        ((event.clientX - box.left) / box.width) * 2 - 1,
        -((event.clientY - box.top) / box.height) * 2 + 1,
    );
    raycaster.setFromCamera(pointer, stage.camera);
    const [first] = raycaster.intersectObjects([...tipMarks.values()], false);

    return first
        ? { name: first.object.userData.tip as string, point: first.point }
        : null;
};

/** A point of the scene in the design's units, as the base has them. */
const inDesign = (point: Vector3): [number, number, number] | null => {
    const base = bodyGroups.get('')?.children[0];

    if (!base) {
        return null;
    }

    const local = base.worldToLocal(point.clone());

    return [local.x, local.y, local.z];
};

const onDown = (event: PointerEvent) => {
    const under = tipUnder(event);

    if (!under) {
        return;
    }

    // The tip's, not the view's: it isn't turned by this drag
    event.stopPropagation();
    event.preventDefault();
    dragging = under.name;
    turnable.value = false;
    dragPlane.setFromNormalAndCoplanarPoint(
        stage.camera.getWorldDirection(new Vector3()).negate(),
        under.point,
    );
    host.value?.setPointerCapture(event.pointerId);
};

const onMove = (event: PointerEvent) => {
    if (!dragging) {
        if (host.value) {
            host.value.style.cursor = tipUnder(event) ? 'grab' : '';
        }

        return;
    }

    event.stopPropagation();
    const box = host.value!.getBoundingClientRect();
    pointer.set(
        ((event.clientX - box.left) / box.width) * 2 - 1,
        -((event.clientY - box.top) / box.height) * 2 + 1,
    );
    raycaster.setFromCamera(pointer, stage.camera);

    if (!raycaster.ray.intersectPlane(dragPlane, hit)) {
        return;
    }

    pending = inDesign(hit);

    // Worked out once a frame, however fast the pointer moves
    if (!raf && pending) {
        raf = requestAnimationFrame(() => {
            raf = 0;

            if (dragging && pending) {
                props.robot.reachTip(dragging, pending);
            }
        });
    }
};

const onUp = (event: PointerEvent) => {
    if (!dragging) {
        return;
    }

    event.stopPropagation();
    dragging = null;
    turnable.value = true;
    host.value?.releasePointerCapture(event.pointerId);
};

const quaternion = new Quaternion();
const place = () => {
    for (const [key, at] of props.robot.placed.value) {
        const group = bodyGroups.get(key);

        if (group) {
            group.position.set(...at.p);
            group.quaternion.copy(quaternion.set(...at.q));
        }
    }

    // A car is followed: the world slides under it, so it stays in sight
    // however far it drives (Three.js's y is the world's z, its z the -y)
    const base = props.robot.placed.value.get('');

    if (base && props.robot.rig.value.base === 'free') {
        const { start } = props.robot.world.value;
        const dx = base.p[0] - start.x;
        const dy = base.p[1] - start.y;
        // Turned to be seen from behind (turn()): the world's +x away from the camera
        root.position.set(dx, 0, -dy);
        floorGroup.position.set(dx, 0, -dy);
    } else {
        root.position.set(0, 0, 0);
        floorGroup.position.set(0, 0, 0);
    }

    // Where the physics has them; posed without it, where they start
    const things = props.robot.things.value;
    props.robot.world.value.things.forEach((thing, i) => {
        const mesh = movable.children[i];
        const at = things[i];

        if (mesh) {
            mesh.position.set(...(at?.p ?? thing.at));
            mesh.quaternion.copy(quaternion.set(...(at?.q ?? [0, 0, 0, 1])));
        }
    });

    const rays = props.robot.rays.value;
    raysGeometry.setAttribute(
        'position',
        new BufferAttribute(
            new Float32Array(rays.flatMap((ray) => [...ray.from, ...ray.to])),
            3,
        ),
    );
    raysGeometry.computeBoundingSphere();
    stage.draw();
    findTips();
};

/**
 * A robot that rolls about is seen from behind, as one drives it: what it
 * drives at is ahead of it, never between it and the camera. An arm is seen
 * from its front.
 */
const turn = () => {
    const behind = props.robot.rig.value.base === 'free' ? Math.PI : 0;
    root.rotation.z = behind;
    floorGroup.rotation.z = behind;
};

/** Framed on the robot and what is round it. */
const frame = () => {
    turn();
    const world = props.robot.world.value;
    const free = props.robot.rig.value.base === 'free';
    // A car is framed with room to drive; an arm on itself
    room.visible = false;
    room.scale.setScalar(free ? 1 : 0.0001);
    room.position.set(free ? world.start.x : 0, free ? world.start.y : 0, 0.1);
    root.updateMatrixWorld(true);
    stage.show(root, { centre: false, reframe: true });
};

watch(
    props.robot.world,
    (world) => {
        drawWorld(world);
        frame();
    },
    { immediate: true },
);
// The theme changed: the floor in its colour, the view where it was
watch(dark, () => {
    drawWorld(props.robot.world.value);
    stage.draw();
});
watch(props.robot.bodies, () => {
    drawRobot();
    drawTips();
    place();
    frame();
});
watch(() => JSON.stringify(props.robot.rig.value.tips), drawTips);
// Shown after its robot was built (the twin's pane, opened later): drawn now
onMounted(() => {
    if (props.robot.bodies.value) {
        drawRobot();
        drawTips();
        place();
        frame();
    }
});
watch([props.robot.placed, props.robot.rays, props.robot.things], place);

onBeforeUnmount(() => {
    cancelAnimationFrame(raf);
    letGo(root);
    letGo(floorGroup);
});

defineExpose({ frame, picture: (width: number) => stage.picture(width) });
</script>

<template>
    <div
        ref="host"
        class="robot-view relative min-h-0 flex-1 touch-none"
        data-test="robot-view"
        @pointerdown.capture="onDown"
        @pointermove.capture="onMove"
        @pointerup.capture="onUp"
        @pointercancel.capture="onUp"
        :data-sensors="JSON.stringify(robot.sensors.value)"
        :data-tips="JSON.stringify(tipsOnScreen)"
        :data-camera="cameraAt"
        :data-drawn="drawn"
        :data-things="
            JSON.stringify(
                robot.things.value.map((thing) =>
                    thing.p.map((each) => Math.round(each * 1000)),
                ),
            )
        "
        :data-base="
            JSON.stringify(
                (robot.placed.value.get('')?.p ?? [0, 0, 0]).map((each) =>
                    Math.round(each * 1000),
                ),
            )
        "
        :data-joints="
            JSON.stringify(
                Object.fromEntries(
                    Object.entries(robot.joints.value).map(([k, v]) => [
                        k,
                        Math.round(v * 10) / 10,
                    ]),
                ),
            )
        "
    >
        <slot />
    </div>
</template>

<style scoped>
/* The canvas fits its box: its drawing is sized for the screen's pixels,
   which on a phone are two or three to a CSS pixel */
.robot-view {
    overflow: hidden;
}
.robot-view :deep(.model-canvas) {
    display: block;
    width: 100%;
    height: 100%;
}
</style>
