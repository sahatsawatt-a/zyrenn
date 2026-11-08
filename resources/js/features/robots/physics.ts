// A robot in a physics world (#145), on Rapier: each body a rigid body made
// of its parts' convex hulls, weighed by their volume; each joint a revolute
// (hinge, wheel) or prismatic (slide) joint driven by its motor -- a servo
// holding an angle, a DC motor turning at a speed -- no stronger than its
// torque says. Gravity pulls, wheels grip the floor, walls stop it, blocks
// are pushed, picked up and carried (#154). Sensors read the world: a
// distance by a ray, a line by the floor under it, a touch by contact, light
// by the way it faces the lamp; and the robot itself (#154): its lean and
// the way it faces, as an IMU does, and a joint's angle, as an encoder does.
//
// Metres and seconds inside; the design's units and degrees outside.
import RAPIER from '@dimforge/rapier3d-compat';
import type {
    Collider,
    ImpulseJoint,
    RigidBody,
    World as Physics,
} from '@dimforge/rapier3d-compat';
import type { MeshData } from '@/features/designs/engine/build';
import type { Rig, RigJoint, Vec3 } from './rig';
import { leanOf } from './kinematics';
import { axisOf, restOf, within } from './rig';
import type { World } from './worlds';
import { onLine } from './worlds';

/** One of a body's parts, as built: its mesh, and whether it slides (a ball caster). */
export type BodyPart = { name: string; mesh: MeshData; slippery?: boolean };

export type BodyParts = Record<string, BodyPart[]>;

/** Where a body is: its place in metres and its turn as a quaternion x, y, z, w. */
export type Placed = { p: Vec3; q: [number, number, number, number] };

/** Steps a second: small enough that a servo's arm doesn't shake. */
export const STEP = 1 / 240;
/**
 * Most steps for one frame, a twentieth of a second's: a slower page plays
 * slower than real time rather than let a program or an autopilot, which
 * look once a frame, go too long between looks (a balancer falls).
 */
const MOST_STEPS = 12;
/**
 * The most time one frame moves on, in seconds: the physics's, and so every
 * clock the page keeps beside it -- a move's keys, a program's waits -- so on
 * a slow page they all slow together and never run ahead of the robot.
 */
export const MOST_FRAME = STEP * MOST_STEPS;
/** About a printed part's weight, its walls and infill and the screws in it, kg/m³. */
export const DENSITY = 600;
const KG_CM = 9.81 / 100;

// Who touches whom: the world everything; the robot's own bodies not each
// other (joints sit inside each other), only the world -- and the things
// that move about in it, which are the world's
const WORLD_GROUP = 0x0001;
const ROBOT_GROUP = 0x0002;
const groups = (member: number, filter: number) => (member << 16) | filter;
const WORLD_ONLY = groups(WORLD_GROUP, WORLD_GROUP);

let loaded: Promise<void> | null = null;

/** Rapier's WebAssembly, loaded once for the page. */
export const loadPhysics = () => (loaded ??= RAPIER.init());

type Driven = {
    joint: RigJoint;
    handle: ImpulseJoint;
    parent: RigidBody;
    child: RigidBody;
    /** A servo's target as it travels at its speed toward what was set. */
    now: number;
    /** A wheel's angle, unwound. */
    turned: number;
    last: number;
    /** What turns with it, about its axis (kg·m²), or slides with it (kg). */
    inertia: number;
};

type Quat = { x: number; y: number; z: number; w: number };
const conj = (q: Quat): Quat => ({ x: -q.x, y: -q.y, z: -q.z, w: q.w });
const mul = (a: Quat, b: Quat): Quat => ({
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
});
const rotate = (q: Quat, [x, y, z]: Vec3): Vec3 => {
    const v = mul(mul(q, { x, y, z, w: 0 }), conj(q));

    return [v.x, v.y, v.z];
};
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** To a hundredth, as a reading is told. */
const hundredths = (n: number) => Math.round(n * 100) / 100;

/** A turn about y by `pitch` degrees: a ramp's. */
export const pitched = (pitch: number): Quat => ({
    x: 0,
    y: Math.sin((pitch * Math.PI) / 360),
    z: 0,
    w: Math.cos((pitch * Math.PI) / 360),
});

/**
 * A mesh's pieces that don't touch each other -- a part repeated, four
 * posts -- each its own hull, so the hull doesn't bridge the gaps.
 */
export function piecesOf(mesh: MeshData, most = 32): Float32Array[] {
    const count = mesh.positions.length / 3;
    const root = Array.from({ length: count }, (_, i) => i);
    const find = (i: number): number => {
        while (root[i] !== i) {
            root[i] = root[root[i]];
            i = root[i];
        }

        return i;
    };

    for (let t = 0; t < mesh.index.length; t += 3) {
        const a = find(mesh.index[t]);
        root[find(mesh.index[t + 1])] = a;
        root[find(mesh.index[t + 2])] = a;
    }

    const groups = new Map<number, number[]>();

    for (let i = 0; i < count; i++) {
        const at = find(i);
        // Pushed onto, never copied: a holder of cells has 34,000 corners
        const group = groups.get(at);

        if (group) {
            group.push(i);
        } else {
            groups.set(at, [i]);
        }
    }

    if (groups.size > most) {
        return [mesh.positions];
    }

    return [...groups.values()].map((list) => {
        const points = new Float32Array(list.length * 3);
        list.forEach((i, at) =>
            points.set(mesh.positions.subarray(i * 3, i * 3 + 3), at * 3),
        );

        return points;
    });
}

export class RobotWorld {
    readonly bodies = new Map<string, RigidBody>();
    /** The world's blocks that move, in the order the world lists them. */
    private readonly movable: RigidBody[] = [];
    private readonly driven: Driven[] = [];
    private readonly robotColliders = new Set<number>();
    private set: Record<string, number>;
    /** What each joint was set to as the last frame ended (#154). */
    private was: Record<string, number>;
    private left = 0;
    /** How far it has been lifted so its lowest point is on the floor, m. */
    private lift = 0;
    private readonly scale: number;

    readonly rig: Rig;
    readonly world: World;
    readonly physics: Physics;

    private constructor(rig: Rig, world: World, physics: Physics) {
        this.rig = rig;
        this.world = world;
        this.physics = physics;
        this.scale = rig.mm / 1000;
        this.set = restOf(rig);
        this.was = { ...this.set };
    }

    /** A robot made of its bodies' parts, standing in a world. */
    static async make(
        rig: Rig,
        parts: BodyParts,
        world: World,
    ): Promise<RobotWorld> {
        await loadPhysics();
        const physics = new RAPIER.World({ x: 0, y: 0, z: -9.81 });
        physics.timestep = STEP;
        const settings = physics.integrationParameters;
        // Enough rounds that four legs on the floor, each held by its
        // servos, settle rather than creep (#154)
        settings.numSolverIterations = 24;
        // A robot is centimetres, not metres (#154): Rapier keeps a pair's
        // contacts as they were until the two have moved apart by 5% of
        // this (at 1 m, a finger closing 13 mm on a block passed through
        // it, and a block on spinning rollers rode back and forth); the
        // sinking it lets be, as it was, half a millimetre
        settings.lengthUnit = 0.01;
        settings.normalizedAllowedLinearError = 0.05;
        // Contacts as stiff as a finger's squeeze needs: at Rapier's own 30
        // Hz a light finger pressed by a servo sinks into a block, and slips
        settings.contact_natural_frequency = 120;
        const made = new RobotWorld(rig, world, physics);
        made.build(parts);

        return made;
    }

    private m = (v: Vec3): Vec3 => [
        v[0] * this.scale,
        v[1] * this.scale,
        v[2] * this.scale,
    ];

    private build(parts: BodyParts) {
        const { physics, rig, world } = this;

        // The floor, its top at z 0, and what stands on it
        const ground = physics.createRigidBody(RAPIER.RigidBodyDesc.fixed());
        physics.createCollider(
            RAPIER.ColliderDesc.cuboid(world.floor, world.floor, 0.05)
                .setTranslation(0, 0, -0.05)
                .setFriction(0.8)
                .setCollisionGroups(groups(WORLD_GROUP, 0xffff)),
            ground,
        );

        for (const block of world.blocks) {
            physics.createCollider(
                RAPIER.ColliderDesc.cuboid(
                    ...(block.size.map((s) => s / 2) as Vec3),
                )
                    .setTranslation(...block.at)
                    .setRotation(pitched(block.pitch ?? 0))
                    .setFriction(0.6)
                    .setCollisionGroups(groups(WORLD_GROUP, 0xffff)),
                ground,
            );
        }

        // Lifted so its lowest point stands on the floor
        let lowest = Infinity;

        for (const list of Object.values(parts)) {
            for (const part of list) {
                for (let i = 2; i < part.mesh.positions.length; i += 3) {
                    lowest = Math.min(
                        lowest,
                        part.mesh.positions[i] * this.scale,
                    );
                }
            }
        }

        this.lift = Number.isFinite(lowest) ? 0.0005 - lowest : 0;
        const free = rig.base === 'free';
        const { x, y, heading } = free
            ? world.start
            : { x: 0, y: 0, heading: 0 };
        const turn = {
            x: 0,
            y: 0,
            z: Math.sin(heading / 2),
            w: Math.cos(heading / 2),
        };

        for (const body of rig.bodies) {
            const desc =
                body.key === '' && !free
                    ? RAPIER.RigidBodyDesc.fixed()
                    : RAPIER.RigidBodyDesc.dynamic()
                          .setLinearDamping(0.05)
                          .setAngularDamping(0.05)
                          .setCanSleep(false);
            const rigid = physics.createRigidBody(
                desc.setTranslation(x, y, this.lift).setRotation(turn),
            );
            this.bodies.set(body.key, rigid);
            const wheel =
                rig.joints.find((joint) => joint.name === body.key)?.kind ===
                'wheel';

            for (const part of parts[body.key] ?? []) {
                for (const piece of piecesOf(part.mesh)) {
                    const points = piece.map((n) => n * this.scale);
                    const hull = RAPIER.ColliderDesc.convexHull(points);

                    if (!hull) {
                        continue;
                    }

                    // A flat sliver of a part (a gear's tooth edge, say) makes no solid: Rapier
                    // throws on it rather than answering null; the rest of the part still weighs
                    let collider: RAPIER.Collider;

                    try {
                        collider = physics.createCollider(
                            hull
                                .setDensity(DENSITY)
                                .setFriction(
                                    part.slippery ? 0.02 : wheel ? 1.2 : 0.6,
                                )
                                .setFrictionCombineRule(
                                    part.slippery
                                        ? RAPIER.CoefficientCombineRule.Min
                                        : RAPIER.CoefficientCombineRule.Average,
                                )
                                .setCollisionGroups(
                                    groups(ROBOT_GROUP, WORLD_GROUP),
                                ),
                            rigid,
                        );
                    } catch {
                        continue;
                    }

                    this.robotColliders.add(collider.handle);
                }
            }

            // A body with nothing to weigh still needs a weight to move
            if (rigid.isDynamic() && rigid.mass() === 0) {
                rigid.setAdditionalMass(0.005, true);
            }
        }

        for (const joint of rig.joints) {
            const parent = this.bodies.get(joint.parent ?? '')!;
            const child = this.bodies.get(joint.name)!;
            const anchor = this.m(joint.at);
            const at = { x: anchor[0], y: anchor[1], z: anchor[2] };
            const [ax, ay, az] = axisOf(joint.axis);
            const axis = { x: ax, y: ay, z: az };
            const data =
                joint.kind === 'slide'
                    ? RAPIER.JointData.prismatic(at, at, axis)
                    : RAPIER.JointData.revolute(at, at, axis);

            if (joint.kind !== 'wheel') {
                data.limitsEnabled = true;
                data.limits =
                    joint.kind === 'slide'
                        ? [joint.from * this.scale, joint.to * this.scale]
                        : [
                              (joint.from * Math.PI) / 180,
                              (joint.to * Math.PI) / 180,
                          ];
            }

            const handle = physics.createImpulseJoint(
                data,
                parent,
                child,
                true,
            );
            handle.setContactsEnabled(false);
            const rest = this.set[joint.name] ?? 0;
            (
                handle as ImpulseJoint & {
                    configureMotorModel: (model: number) => void;
                }
            ).configureMotorModel(RAPIER.MotorModel.ForceBased);
            this.driven.push({
                joint,
                handle,
                parent,
                child,
                now: rest,
                turned: 0,
                last: 0,
                inertia: 0,
            });
        }

        for (const each of this.driven) {
            each.inertia = this.inertiaOf(each.joint);
        }

        // The world's blocks that move
        for (const thing of world.things) {
            const rigid = physics.createRigidBody(
                RAPIER.RigidBodyDesc.dynamic()
                    .setTranslation(...thing.at)
                    .setCanSleep(false)
                    .setLinearDamping(0.05)
                    .setAngularDamping(0.05),
            );
            const [sx, sy, sz] = thing.size;
            physics.createCollider(
                RAPIER.ColliderDesc.cuboid(sx / 2, sy / 2, sz / 2)
                    .setMass(thing.grams / 1000)
                    .setFriction(0.7)
                    .setCollisionGroups(groups(WORLD_GROUP, 0xffff)),
                rigid,
            );
            this.movable.push(rigid);
        }

        this.drive(0);
        // Once, so the colliders are where queries find them: sensors read
        // before the first frame
        this.physics.step();
    }

    /** The bodies a joint moves: its own and every one hanging from it. */
    private carried(joint: RigJoint): string[] {
        const below = this.rig.joints
            .filter((each) => each.parent === joint.name)
            .flatMap((each) => this.carried(each));

        return [joint.name, ...below];
    }

    /**
     * What a joint's motor moves: for a slide their mass; for a hinge their
     * inertia about its axis, each body's own and its mass out from the axis.
     */
    private inertiaOf(joint: RigJoint): number {
        const at = this.m(joint.at);
        const axis = axisOf(joint.axis);
        let sum = 0;

        for (const key of this.carried(joint)) {
            const body = this.bodies.get(key);

            if (!body) {
                continue;
            }

            const mass = body.mass();

            if (joint.kind === 'slide') {
                sum += mass;
                continue;
            }

            const c = body.localCom();
            const out: Vec3 = [c.x - at[0], c.y - at[1], c.z - at[2]];
            const along = dot(out, axis);
            const away = dot(out, out) - along * along;
            const own = body.principalInertia();
            sum += mass * away + (own.x + own.y + own.z) / 3;
        }

        return Math.max(sum, 1e-7);
    }

    /** Set joints: a hinge's angle, a slide's distance, a wheel's speed -1 to 1. */
    setJoints(values: Record<string, number>) {
        for (const [name, value] of Object.entries(values)) {
            const joint = this.rig.joints.find((each) => each.name === name);

            if (joint && Number.isFinite(value)) {
                this.set[name] = within(joint, value);
            }
        }
    }

    /** What each joint was set to. */
    targets(): Record<string, number> {
        return { ...this.set };
    }

    /**
     * Where a servo is set to `along` the way through a frame: a page sets
     * a move's next pose once a frame, but a servo hears it every step, as
     * a real one hears its pulses -- so a slow page doesn't jerk a held
     * block out of its fingers (#154). A motor's speed changes at once.
     */
    private goal(name: string, along: number) {
        const to = this.set[name] ?? 0;
        const from = this.was[name] ?? to;

        return from + (to - from) * along;
    }

    /** Each motor told what to do now, for a step of `dt` seconds, `along` the way through the frame. */
    private drive(dt: number, along = 1) {
        for (const each of this.driven) {
            const { joint } = each;
            const motor = each.handle as ImpulseJoint & {
                configureMotorPosition: (
                    target: number,
                    stiffness: number,
                    damping: number,
                ) => void;
                configureMotorVelocity: (
                    velocity: number,
                    factor: number,
                ) => void;
                setMotorMaxForce: (force: number) => void;
            };
            const strength =
                joint.kind === 'slide'
                    ? joint.torque * 9.81
                    : joint.torque * KG_CM;

            if (joint.motor === 'none') {
                motor.configureMotorVelocity(0, 0.0005);
                motor.setMotorMaxForce(0.0005);
                continue;
            }

            motor.setMotorMaxForce(strength);

            // A DC motor: its torque falls from its stall torque at rest to
            // none at its top speed, as a real one's does
            if (joint.kind === 'wheel' || joint.motor === 'dc') {
                const top =
                    joint.kind === 'slide'
                        ? joint.speed * this.scale
                        : (joint.speed * Math.PI) / 180;
                const speed =
                    joint.kind === 'wheel'
                        ? (this.set[joint.name] ?? 0) * top
                        : Math.sign(
                              (this.set[joint.name] ?? 0) - this.value(each),
                          ) * top;
                motor.configureMotorVelocity(speed, strength / (top || 1));
                continue;
            }

            // A servo travels at its speed toward what it was set to
            const goal = this.goal(joint.name, along);
            const most = joint.speed * dt;
            each.now += Math.max(-most, Math.min(most, goal - each.now));
            const target =
                joint.kind === 'slide'
                    ? each.now * this.scale
                    : (each.now * Math.PI) / 180;
            // A servo pushes with all it has once a few degrees off (a
            // slide's few mm), as a real one's controller does; it rings
            // no more than a real one, damped near critically
            const off =
                joint.kind === 'slide' ? 2 * this.scale : (3 * Math.PI) / 180;
            let stiffness = Math.max(each.inertia * 40 * 40, strength / off);

            // A hinge no stiffer than a step can follow: a light shin held
            // stiffer by a strong servo, its foot on the floor, makes the
            // solver walk the whole robot slowly across it (#154)
            if (joint.kind === 'hinge') {
                stiffness = Math.min(stiffness, each.inertia / (STEP * STEP));
            }

            const damping = 1.4 * Math.sqrt(stiffness * each.inertia);
            motor.configureMotorPosition(target, stiffness, damping);
        }
    }

    /** Where a joint is now: a hinge's angle, a slide's distance; a wheel's angle turned. */
    private value(each: Driven): number {
        const a = each.parent.rotation();
        const b = each.child.rotation();
        const axis = axisOf(each.joint.axis);

        if (each.joint.kind === 'slide') {
            const at = this.m(each.joint.at);
            const pa = each.parent.translation();
            const pb = each.child.translation();
            const ra = rotate(a, at);
            const rb = rotate(b, at);
            const apart: Vec3 = [
                pb.x + rb[0] - (pa.x + ra[0]),
                pb.y + rb[1] - (pa.y + ra[1]),
                pb.z + rb[2] - (pa.z + ra[2]),
            ];

            return dot(rotate(conj(a), apart), axis) / this.scale;
        }

        const rel = mul(conj(a), b);
        const angle = 2 * Math.atan2(dot([rel.x, rel.y, rel.z], axis), rel.w);
        let degrees = (angle * 180) / Math.PI;

        if (degrees > 180) {
            degrees -= 360;
        }

        return degrees;
    }

    /** How fast a joint turns now, degrees a second (a slide's units a second). */
    private rate(each: Driven): number {
        const a = each.parent.rotation();
        const axis = rotate(a, axisOf(each.joint.axis));

        if (each.joint.kind === 'slide') {
            const va = each.parent.linvel();
            const vb = each.child.linvel();

            return (
                dot([vb.x - va.x, vb.y - va.y, vb.z - va.z], axis) / this.scale
            );
        }

        const wa = each.parent.angvel();
        const wb = each.child.angvel();

        return (
            (dot([wb.x - wa.x, wb.y - wa.y, wb.z - wa.z], axis) * 180) / Math.PI
        );
    }

    /** Run the world on by `dt` seconds of the page's time. */
    advance(dt: number) {
        this.left = Math.min(this.left + dt, STEP * MOST_STEPS);
        let into = 0;

        while (this.left >= STEP) {
            into += STEP;
            this.drive(STEP, Math.min(1, into / Math.max(dt, STEP)));
            this.physics.step();
            this.left -= STEP;
        }

        if (into) {
            this.was = { ...this.set };
        }

        for (const each of this.driven) {
            if (each.joint.kind === 'wheel') {
                const angle = this.value(each);
                let by = angle - each.last;
                by -= 360 * Math.round(by / 360);
                each.turned += by;
                each.last = angle;
            }
        }
    }

    /** Where every body is now, by its key. */
    placed(): Map<string, Placed> {
        const out = new Map<string, Placed>();

        for (const [key, body] of this.bodies) {
            const p = body.translation();
            const q = body.rotation();
            out.set(key, { p: [p.x, p.y, p.z], q: [q.x, q.y, q.z, q.w] });
        }

        return out;
    }

    /**
     * Where each joint is, as `set` measures it: a hinge's angle, a slide's
     * distance, a wheel's speed as a share of its top speed.
     */
    joints(): Record<string, number> {
        return Object.fromEntries(
            this.driven.map((each) => [
                each.joint.name,
                each.joint.kind === 'wheel'
                    ? this.rate(each) / (each.joint.speed || 1)
                    : this.value(each),
            ]),
        );
    }

    /** Where each of the world's blocks that move is now, in the world's order. */
    things(): Placed[] {
        return this.movable.map((body) => {
            const p = body.translation();
            const q = body.rotation();

            return { p: [p.x, p.y, p.z], q: [q.x, q.y, q.z, q.w] };
        });
    }

    /**
     * A shove, as a hand gives it: the base set moving at `speed` m/s more
     * along the way it faces (- backward), the rest of it following.
     */
    push(speed: number) {
        const base = this.bodies.get('');

        if (!base?.isDynamic()) {
            return;
        }

        const [x, y] = rotate(base.rotation(), [1, 0, 0]);
        const level = Math.hypot(x, y) || 1;
        const v = base.linvel();
        base.setLinvel(
            {
                x: v.x + (x / level) * speed,
                y: v.y + (y / level) * speed,
                z: v.z,
            },
            true,
        );
    }

    /** How far round each wheel has turned, degrees. */
    turned(): Record<string, number> {
        return Object.fromEntries(
            this.driven
                .filter((each) => each.joint.kind === 'wheel')
                .map((each) => [each.joint.name, each.turned]),
        );
    }

    /** A sensor's point and way, in the world, metres. */
    sensorRay(name: string): { from: Vec3; way: Vec3 } | null {
        const sensor = this.rig.sensors.find((each) => each.name === name);
        const body = sensor && this.bodies.get(sensor.on ?? '');

        if (!sensor || !body) {
            return null;
        }

        const q = body.rotation();
        const t = body.translation();
        const at = rotate(q, this.m(sensor.at));

        return {
            from: [t.x + at[0], t.y + at[1], t.z + at[2]],
            way: rotate(q, sensor.facing),
        };
    }

    private notRobot = (collider: Collider) =>
        !this.robotColliders.has(collider.handle);

    /**
     * Each sensor's reading: a distance in cm (as far as it sees when
     * nothing is nearer), a line 1 over the dark line, a touch 1 against
     * something, light 0 to 1 as it faces the lamp; a tilt and a heading in
     * degrees, of the body it is on (`leanOf`); an angle, of the joint it is
     * on, as `joints()` says it -- a wheel's how far round it has turned.
     */
    sensors(): Record<string, number> {
        const out: Record<string, number> = {};

        for (const sensor of this.rig.sensors) {
            if (sensor.kind === 'angle') {
                const each = this.driven.find(
                    (driven) => driven.joint.name === sensor.on,
                );
                out[sensor.name] = each
                    ? hundredths(
                          each.joint.kind === 'wheel'
                              ? each.turned
                              : this.value(each),
                      )
                    : 0;
                continue;
            }

            if (sensor.kind === 'tilt' || sensor.kind === 'heading') {
                const body = this.bodies.get(sensor.on ?? '');
                out[sensor.name] = body
                    ? hundredths(
                          leanOf(rotate(body.rotation(), [1, 0, 0]))[
                              sensor.kind
                          ],
                      )
                    : 0;
                continue;
            }

            const ray = this.sensorRay(sensor.name);

            if (!ray) {
                continue;
            }

            const [x, y, z] = ray.from;

            if (sensor.kind === 'distance') {
                const most = sensor.to / 100;
                const hit = this.physics.castRay(
                    new RAPIER.Ray(
                        { x, y, z },
                        { x: ray.way[0], y: ray.way[1], z: ray.way[2] },
                    ),
                    most,
                    true,
                    undefined,
                    WORLD_ONLY,
                    undefined,
                    undefined,
                    this.notRobot,
                );
                out[sensor.name] =
                    Math.round((hit ? hit.timeOfImpact : most) * 1000) / 10;
            } else if (sensor.kind === 'line') {
                // Close over the floor, as an IR line sensor must be
                out[sensor.name] =
                    z < sensor.to / 100 && onLine(this.world, x, y) ? 1 : 0;
            } else if (sensor.kind === 'touch') {
                const near = this.physics.intersectionWithShape(
                    { x, y, z },
                    { x: 0, y: 0, z: 0, w: 1 },
                    new RAPIER.Ball(0.004),
                    undefined,
                    WORLD_ONLY,
                    undefined,
                    undefined,
                    this.notRobot,
                );
                // The floor is no touch
                out[sensor.name] = near && z > 0.006 ? 1 : 0;
            } else {
                const [lx, ly, lz] = this.world.lamp;
                const to: Vec3 = [lx - x, ly - y, lz - z];
                const far = Math.hypot(...to) || 1;
                const facing = dot(ray.way, to) / far;
                out[sensor.name] = Math.round(Math.max(0, facing) * 100) / 100;
            }
        }

        return out;
    }

    /** Back where it started, at rest, its joints at rest. */
    reset() {
        const free = this.rig.base === 'free';
        const { x, y, heading } = free
            ? this.world.start
            : { x: 0, y: 0, heading: 0 };
        const turn = {
            x: 0,
            y: 0,
            z: Math.sin(heading / 2),
            w: Math.cos(heading / 2),
        };
        this.set = restOf(this.rig);
        this.was = { ...this.set };

        for (const body of this.bodies.values()) {
            body.setTranslation({ x, y, z: this.lift }, true);
            body.setRotation(turn, true);
            body.setLinvel({ x: 0, y: 0, z: 0 }, true);
            body.setAngvel({ x: 0, y: 0, z: 0 }, true);
        }

        for (const each of this.driven) {
            each.now = this.set[each.joint.name] ?? 0;
            each.turned = 0;
            each.last = 0;
        }

        // The blocks back where they were, still
        this.world.things.forEach((thing, i) => {
            const body = this.movable[i];
            body.setTranslation(
                { x: thing.at[0], y: thing.at[1], z: thing.at[2] },
                true,
            );
            body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
            body.setLinvel({ x: 0, y: 0, z: 0 }, true);
            body.setAngvel({ x: 0, y: 0, z: 0 }, true);
        });

        this.left = 0;
    }

    dispose() {
        this.physics.free();
    }
}
