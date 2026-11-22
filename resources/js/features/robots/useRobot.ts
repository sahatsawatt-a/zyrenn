// A design tried as the robot it is (#144, #145): posed by its joints alone,
// or run in the physics, its moves played, driven by keys, and talked to
// through a Link like the real one -- so the twin, a thing over MQTT (#147)
// and a board on USB (#148) are driven the same way.
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import type { Ref } from 'vue';
import { Quaternion } from 'three';
import type { Matrix4 } from 'three';
import { pose as poseOf } from '@/features/animation/timeline';
import type { Components } from '@/features/designs/engine/build';
import type { Worked } from '@/features/designs/lang/evaluate';
import type { DesignText } from '@/features/designs/lang/parse';
import type { FromRobot, Link, ToRobot } from '@/features/things/link';
import type { Bodies } from './bodies';
import { buildBodies } from './bodies';
import type { Reach } from './ik';
import { chainOf, reach } from './ik';
import { poseBodies, poseSensors } from './kinematics';
import { MOST_FRAME } from './clock';
import type { Placed, RobotWorld } from './physics';
import type { Rig, RigMove } from './rig';
import { driveOf, restOf, rigOf, within } from './rig';
import type { WorldKey } from './worlds';
import { WORLDS } from './worlds';

export type RobotMode = 'pose' | 'physics';

/** How often what the robot reads is told to whoever listens, a second. */
const TELL_HZ = 10;

export function useRobot(
    read: Ref<DesignText>,
    worked: Ref<Worked>,
    components: Ref<Components>,
    /** Whether it is being tried now: the loop runs only then. */
    on: Ref<boolean>,
) {
    const rig = computed<Rig>(() => rigOf(read.value, worked.value));
    const mode = ref<RobotMode>('physics');
    const worldKey = ref<WorldKey>(
        read.value.robot.base === 'free' ? 'box' : 'floor',
    );
    const world = computed(() => WORLDS[worldKey.value]);
    // A car rolls about in the walled box, an arm stands on the floor: as
    // its text says, once it is read (a twin's design comes in later)
    watch(
        () => read.value.robot.base,
        (base) => (worldKey.value = base === 'free' ? 'box' : 'floor'),
    );

    const bodies = shallowRef<Bodies | null>(null);
    const building = ref(false);
    const problem = ref('');
    let physics: RobotWorld | null = null;

    /** What each joint was set to; where each is now; what each sensor reads. */
    const targets = ref<Record<string, number>>({});
    const joints = ref<Record<string, number>>({});
    const sensors = ref<Record<string, number>>({});
    /** Where each body is now, metres, as the view draws it. */
    const placed = shallowRef<Map<string, Placed>>(new Map());
    /** Where each of the world's blocks that move is now (#154); none posed. */
    const things = shallowRef<Placed[]>([]);
    /** A sensor's ray as it is now, metres, to draw. */
    const rays = shallowRef<{ name: string; from: number[]; to: number[] }[]>(
        [],
    );

    // ---- built, and put in the world ----

    // Built again only when what is built changes, not a joint's numbers
    const shapeKey = computed(() =>
        JSON.stringify([
            rig.value.bodies,
            rig.value.mm,
            rig.value.base,
            worked.value.parts,
        ]),
    );

    let building$ = 0;
    const rebuild = async () => {
        if (!on.value) {
            return;
        }

        const ticket = ++building$;
        building.value = true;

        try {
            const made = await buildBodies(
                rig.value,
                worked.value.parts,
                components.value,
            );

            if (ticket !== building$) {
                return;
            }

            bodies.value = made;
            problem.value = '';
            await remake();
        } catch (error) {
            problem.value =
                (error as Error).message || 'Couldn’t build its bodies.';
        } finally {
            if (ticket === building$) {
                building.value = false;
            }
        }
    };

    /** The physics made again: a new world, or the robot rebuilt. */
    const remake = async () => {
        physics?.dispose();
        physics = null;

        if (mode.value === 'physics' && bodies.value) {
            // The engine (Rapier) comes when a robot is first run
            const engine = await import('./physics');
            physics = await engine.RobotWorld.make(
                rig.value,
                bodies.value.parts,
                world.value,
            );
        }

        reset();
    };

    watch([on, shapeKey], () => void rebuild(), { immediate: true });
    watch([mode, worldKey], () => void remake());
    // The joints' ends and strengths: the physics takes them as it is made
    watch(
        () => JSON.stringify(rig.value.joints),
        () => void remake(),
    );

    // ---- set, played, driven ----

    /** Joints set: a hinge's angle, a slide's distance, a wheel's speed -1 to 1. */
    const setJoints = (values: Record<string, number>) => {
        const next = { ...targets.value };

        for (const [name, value] of Object.entries(values)) {
            const joint = rig.value.joints.find((each) => each.name === name);

            if (joint && Number.isFinite(value)) {
                next[name] = within(joint, value);
            }
        }

        targets.value = next;
        physics?.setJoints(next);
    };

    /**
     * A tip brought to a place (#164), in the design's units: the joints
     * that carry it set, from where they were set to, so a tip moved a
     * little moves the arm a little. What came of it: whether it got there.
     */
    /** Where a tip was last sent, and what came of it: shown beside its three. */
    const tipGoal = ref<{
        name: string;
        at: [number, number, number];
        reached: boolean;
        off: number;
    } | null>(null);

    const reachTip = (
        name: string,
        at: [number, number, number],
    ): Reach | null => {
        const tip = rig.value.tips.find((each) => each.name === name);

        if (!tip) {
            return null;
        }

        const got = reach(rig.value, tip, at, {
            ...restOf(rig.value),
            ...targets.value,
        });
        setJoints(
            Object.fromEntries(
                chainOf(rig.value, tip.on).map((joint) => [
                    joint.name,
                    got.values[joint.name] ?? 0,
                ]),
            ),
        );
        tipGoal.value = { name, at, reached: got.reached, off: got.off };

        return got;
    };

    const playing = ref<RigMove | null>(null);
    const time = ref(0);
    const looping = ref(false);

    const play = (name: string) => {
        playing.value =
            rig.value.moves.find((move) => move.name === name) ?? null;
        time.value = 0;
    };
    const stop = () => (playing.value = null);

    /** Keys held to drive a car: ahead and turning. */
    const driving = ref({ ahead: 0, turn: 0 });
    const drive = (ahead: number, turn: number) => {
        driving.value = { ahead, turn };
        setJoints(driveOf(rig.value, ahead, turn));
    };

    /** A shove (#154): its base set moving at `speed` m/s along the way it faces. */
    const push = (speed: number) => physics?.push(speed);

    // ---- each frame ----

    /** A wheel's angle turned, in pose mode, where nothing rolls. */
    const turned: Record<string, number> = {};
    /** Where each joint is in pose mode: on its way to what was set, at its speed. */
    let shown: Record<string, number> = {};

    const reset = () => {
        const rest = restOf(rig.value);
        targets.value = rest;
        shown = { ...rest };
        Object.keys(turned).forEach((key) => delete turned[key]);
        playing.value = null;
        tipGoal.value = null;
        driving.value = { ahead: 0, turn: 0 };
        physics?.reset();
        frame(0);
    };

    const scale = () => rig.value.mm / 1000;
    const kinematic = (dt: number) => {
        for (const joint of rig.value.joints) {
            const goal = targets.value[joint.name] ?? 0;

            if (joint.kind === 'wheel') {
                turned[joint.name] =
                    (turned[joint.name] ?? 0) + goal * joint.speed * dt;
                shown[joint.name] = goal;
                continue;
            }

            const now = shown[joint.name] ?? 0;
            const most = joint.speed * dt;
            shown[joint.name] =
                now + Math.max(-most, Math.min(most, goal - now));
        }

        const at: Record<string, number> = { ...shown, ...turned };
        const posed = poseBodies(rig.value, at);
        // Stood on the floor: lifted by its lowest point at rest
        const lift =
            (bodies.value ? lowest(bodies.value) : 0) * -scale() + 0.0005;
        const out = new Map<string, Placed>();

        for (const [key, matrix] of posed) {
            out.set(key, placedOf(matrix, scale(), lift));
        }

        placed.value = out;
        joints.value = { ...shown };
        // Only what it reads of itself: its joints' angles, its lean
        sensors.value = poseSensors(rig.value, posed, at);
        things.value = [];
        rays.value = [];
    };

    const frame = (dt: number) => {
        if (playing.value) {
            time.value += dt;

            if (time.value > playing.value.length) {
                if (looping.value) {
                    time.value = 0;
                } else {
                    time.value = playing.value.length;
                    setJoints(poseOf(playing.value.tracks, time.value));
                    playing.value = null;
                }
            }

            if (playing.value) {
                setJoints(poseOf(playing.value.tracks, time.value));
            }
        }

        if (physics) {
            physics.advance(dt);
            placed.value = physics.placed();
            things.value = physics.things();
            joints.value = physics.joints();
            sensors.value = physics.sensors();
            rays.value = rig.value.sensors.flatMap((sensor) => {
                const ray = physics?.sensorRay(sensor.name);

                if (!ray || sensor.kind !== 'distance') {
                    return [];
                }

                const far = (sensors.value[sensor.name] ?? sensor.to) / 100;

                return [
                    {
                        name: sensor.name,
                        from: ray.from,
                        to: ray.from.map((each, i) => each + ray.way[i] * far),
                    },
                ];
            });
        } else {
            kinematic(dt);
        }

        tell(dt);
    };

    let raf = 0;
    let last = 0;
    const loop = (now: number) => {
        // No more a frame than the physics takes: a move's keys keep step with the robot
        const dt = last ? Math.min((now - last) / 1000, MOST_FRAME) : 0;
        last = now;
        frame(dt);
        raf = requestAnimationFrame(loop);
    };

    watch(
        on,
        (running) => {
            cancelAnimationFrame(raf);
            last = 0;

            if (running) {
                raf = requestAnimationFrame(loop);
            } else {
                // Its world let go while it isn't tried: WebAssembly memory
                physics?.dispose();
                physics = null;
                bodies.value = null;
            }
        },
        { immediate: true },
    );

    onBeforeUnmount(() => {
        cancelAnimationFrame(raf);
        physics?.dispose();
        physics = null;
    });

    // ---- talked to as a robot is ----

    const hearers = new Set<(message: FromRobot) => void>();
    let since = 0;
    const tell = (dt: number) => {
        since += dt;

        if (since < 1 / TELL_HZ || !hearers.size) {
            return;
        }

        since = 0;
        const message: FromRobot = {
            joints: { ...joints.value },
            sensors: { ...sensors.value },
        };
        hearers.forEach((hear) => hear(message));
    };

    /** The twin as a Link: what the panel sends a real robot, it does. */
    const twin: Link = {
        kind: 'twin',
        state: ref('open'),
        problem: ref(''),
        send: (message: ToRobot) => {
            if (message.set) {
                setJoints(message.set);
            }
        },
        listen: (hear) => {
            hearers.add(hear);

            return () => hearers.delete(hear);
        },
        close: () => {},
    };

    return {
        rig,
        mode,
        worldKey,
        world,
        bodies,
        building,
        problem,
        targets,
        joints,
        sensors,
        placed,
        things,
        rays,
        setJoints,
        reachTip,
        tipGoal,
        playing,
        time,
        looping,
        play,
        stop,
        driving,
        drive,
        push,
        reset,
        twin,
    };
}

export type Robot = ReturnType<typeof useRobot>;

/** The lowest point of all its bodies at rest, in the design's units. */
function lowest(bodies: Bodies): number {
    let low = Infinity;

    for (const built of bodies.built.values()) {
        if (built.box) {
            low = Math.min(low, built.box.min[2]);
        }
    }

    return Number.isFinite(low) ? low : 0;
}

/** A body's place from its matrix in the design's units, as metres. */
function placedOf(matrix: Matrix4, scale: number, lift: number): Placed {
    const e = matrix.elements;
    const q = new Quaternion().setFromRotationMatrix(matrix);

    return {
        p: [e[12] * scale, e[13] * scale, e[14] * scale + lift],
        q: [q.x, q.y, q.z, q.w],
    };
}
