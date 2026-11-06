import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Mouth } from '@/features/animation/timeline';

// A lifelike person (#141): a MakeHuman character (CC0) with an Unreal-style
// game rig and Meta mouth shapes, made in Blender with MPFB and loaded as one
// GLB. The same keys that turn a drawn figure's joints turn its bones, so a
// timeline drives either.

/** Joint angles in degrees, named as the timeline names them. */
export type Joints = Record<string, number>;

/** What makes the person behave like a body, each of which can be turned off. */
export interface BodyRules {
    /** Arms can't go into the body. */
    guard: boolean;
    /** The collarbone rises and comes forward with the arm. */
    rhythm: boolean;
    /** How curled a resting hand is, 0 (straight) to 100 (relaxed). */
    curl: number;
    /** Joints kept within a body's real ranges; off, they turn anywhere. */
    limits: boolean;
}

export interface Person {
    /** The rules it moves by; change them and pose again. */
    rules: BodyRules;
    /**
     * A hand or foot sent to a place on the body ("chin", "chest", "waist",
     * "hipL", "hipR", "elbowL", "elbowR") or a point: that limb's keys, and
     * how far off it ended, in metres.
     */
    reach: (
        limb: 'arm' | 'leg',
        side: 'L' | 'R',
        where: string | THREE.Vector3,
        joints: Joints,
        quick?: boolean,
    ) => { joints: Joints; off: number };
    root: THREE.Object3D;
    /** A bone by its name in the rig, e.g. "hand_l". */
    bone: (name: string) => THREE.Object3D | undefined;
    /** How many points of an arm are inside the torso (0 once posed). */
    inside: (side: 'l' | 'r') => number;
    /** Turns the bones to these joints; `breath` in seconds keeps it alive. */
    pose: (joints: Joints, breath?: number) => void;
    /** A mouth shape, eyes open (1) to shut (0), a smile from 0 to 1, and a jaw and brows as a face reads them. */
    face: (
        mouth: Mouth,
        eyes: number,
        smile?: number,
        more?: { jaw?: number; brows?: number },
    ) => void;
}

// Each mouth as a mix of Meta visemes
const MOUTH_SHAPES: Record<Mouth, Record<string, number>> = {
    closed: {},
    small: { viseme_E: 0.55, viseme_I: 0.2 },
    open: { viseme_aa: 0.6, viseme_O: 0.25 },
    wide: { viseme_aa: 1 },
};

const VISEMES = ['viseme_aa', 'viseme_E', 'viseme_I', 'viseme_O'];
const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);
const rad = (degrees: number) => (degrees * Math.PI) / 180;

// Hair, brows and lashes are cut from pictures: their clear parts are cut
// away, not blended, so they sort right. Everything else is solid.
const CUT_OUT = /eyebrow|eyelash|short|hair/i;

const dress = (mesh: THREE.Mesh) => {
    const materials = Array.isArray(mesh.material)
        ? mesh.material
        : [mesh.material];

    for (const material of materials as THREE.MeshStandardMaterial[]) {
        const name = material.name;

        material.transparent = false;
        material.depthWrite = true;
        material.metalness = 0;

        if (CUT_OUT.test(name)) {
            material.alphaTest = 0.4;
            material.alphaToCoverage = true;
            material.side = THREE.DoubleSide;
            material.roughness = 0.65;
        } else {
            material.side = THREE.FrontSide;
            material.roughness = /high-poly/.test(name)
                ? 0.08
                : /body|teeth/.test(name)
                  ? 0.55
                  : 0.85;
        }

        material.needsUpdate = true;
    }

    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
};

/**
 * A bone turned about an axis as the world saw it in the rest pose, carried
 * along by its parents: its rest turn, then that axis in its own frame.
 */
const turner = (bone: THREE.Bone) => {
    const rest = bone.quaternion.clone();
    const world = bone.getWorldQuaternion(new THREE.Quaternion());
    const inverse = world.clone().invert();
    const local = new THREE.Quaternion();

    return (rotation: THREE.Quaternion) => {
        local.copy(inverse).multiply(rotation).multiply(world);
        bone.quaternion.copy(rest).multiply(local);
    };
};

const about = (axis: THREE.Vector3, degrees: number) =>
    new THREE.Quaternion().setFromAxisAngle(axis, rad(degrees));

// How far from hanging straight down a bone points in the front view, the
// figure's own left (+x) positive
const sideAngle = (bone: THREE.Bone, child: THREE.Bone) => {
    const from = bone.getWorldPosition(new THREE.Vector3());
    const to = child.getWorldPosition(new THREE.Vector3());

    return (Math.atan2(to.x - from.x, from.y - to.y) * 180) / Math.PI;
};

/**
 * How far a body really moves, in the timeline's terms (the left side keyed
 * mirrored, as the drawn figure is). Normal adult ranges of motion, as a
 * goniometer reads them (AAOS): shoulder 180 forward and 60 back, 180 out
 * to the side, turned 90 outward and 70 inward, elbow 150
 * and no further than straight, hip 120 forward and 30 back, knee 135, the
 * neck 45 and the trunk 30 to either side.
 */
export const REACH = {
    lean: [-30, 30],
    // The pelvis in a walk: tipped forward, one side dropped, turned
    hipsTilt: [-15, 15],
    hipsDrop: [-10, 10],
    hipsTurn: [-15, 15],
    head: [-45, 45],
    armL: [-180, 60],
    elbowL: [-150, 0],
    armR: [-60, 180],
    elbowR: [0, 150],
    // Out to the side (abduction 180, across the front 30) and turned about
    // the arm's own length (outward 90, inward 70), the same on both sides
    outL: [-30, 180],
    outR: [-30, 180],
    twistL: [-70, 90],
    twistR: [-70, 90],
    // The forearm turned palm up (supination) or down, 80 each way
    palmL: [-80, 80],
    palmR: [-80, 80],
    // How open the hand is, from at rest (0) to open (100)
    openL: [0, 100],
    openR: [0, 100],
    legL: [-30, 120],
    // A leg out to the side (abduction 45) or across (adduction 30)
    legOutL: [-30, 45],
    legOutR: [-30, 45],
    // A thigh turned about its length: toes out (+) or in, 45 each way
    legTwistL: [-45, 45],
    legTwistR: [-45, 45],
    // A foot rolled: the sole turned in (inversion, +) 35, out 15
    footRollL: [-15, 35],
    footRollR: [-15, 35],
    // The toes bent up (+) 70, down 40
    toesL: [-40, 70],
    toesR: [-40, 70],
    kneeL: [0, 135],
    legR: [-30, 120],
    kneeR: [0, 135],
} as const;

const within = (value: number, [low, high]: readonly [number, number]) =>
    Math.min(high, Math.max(low, value));
const clamp = (value: number, [low, high]: readonly [number, number]) =>
    Math.min(high, Math.max(low, value));

/**
 * One side's limb angles in degrees, forward or bent positive, kept to what a
 * body can do: a straight leg lifts only to 90 (the hamstrings hold it), more
 * as the knee bends, and the ankle keeps the foot level only within its own
 * 20 up and 50 down.
 */
export const bend = (
    shoulder: number,
    elbow: number,
    hip: number,
    knee: number,
    // The foot's tilt against the ground, toes down positive (a walk's roll)
    toe = 0,
    // Off, the joints turn anywhere (an expert's choice, or a creature)
    limits = true,
) => {
    const clamp = (value: number, range: readonly [number, number]) =>
        limits ? within(value, range) : value;
    const kneeBent = clamp(knee, REACH.kneeR);
    const hipMost = Math.min(120, 90 + (30 * kneeBent) / 90);
    const hipTurned = clamp(hip, [-30, hipMost]);

    return {
        shoulder: clamp(shoulder, [-60, 180]),
        elbow: clamp(elbow, [0, 150]),
        hip: hipTurned,
        knee: kneeBent,
        // Level with the ground (undoing the shin's slope), then tilted;
        // down (plantar) positive, within the ankle's own 20 up and 50 down
        ankle: clamp(hipTurned - kneeBent + toe, [-20, 50]),
    };
};

/** Loads the person and readies its bones and face. */
export const loadPerson = async (url: string): Promise<Person> => {
    const gltf = await new GLTFLoader().loadAsync(url);
    const root = gltf.scene;
    const bones: Record<string, THREE.Bone> = {};
    const faces: THREE.Mesh[] = [];

    root.updateMatrixWorld(true);
    root.traverse((node) => {
        if ((node as THREE.Bone).isBone) {
            bones[node.name] = node as THREE.Bone;
        }

        if ((node as THREE.Mesh).isMesh) {
            const mesh = node as THREE.Mesh;

            dress(mesh);

            if (mesh.morphTargetDictionary) {
                faces.push(mesh);
            }
        }
    });

    const rules: BodyRules = {
        guard: true,
        rhythm: true,
        curl: 100,
        limits: true,
    };
    // A joint kept to its range while the real limits are on
    const keep = (value: number, range: readonly [number, number]) =>
        rules.limits ? clamp(value, range) : value;
    const turners = Object.fromEntries(
        Object.entries(bones).map(([name, bone]) => [name, turner(bone)]),
    );
    // The rig rests in an A-pose: how far each arm is already out
    const restOut = {
        l: sideAngle(bones.upperarm_l, bones.lowerarm_l),
        r: -sideAngle(bones.upperarm_r, bones.lowerarm_r),
    };
    // Arms a little away from the body when they hang
    const OUT = 7;
    const at = (bone: THREE.Bone) => bone.getWorldPosition(new THREE.Vector3());
    // Each upper arm's length as it rests, to turn it about
    // Each thigh's and foot's length at rest: a thigh turns about its own
    // length, a foot rolls about its own
    const thighAxis = {
        l: at(bones.calf_l).sub(at(bones.thigh_l)).normalize(),
        r: at(bones.calf_r).sub(at(bones.thigh_r)).normalize(),
    };
    const footAxis = {
        l: at(bones.ball_l).sub(at(bones.foot_l)).normalize(),
        r: at(bones.ball_r).sub(at(bones.foot_r)).normalize(),
    };
    const armAxis = {
        l: at(bones.lowerarm_l).sub(at(bones.upperarm_l)).normalize(),
        r: at(bones.lowerarm_r).sub(at(bones.upperarm_r)).normalize(),
    };
    // Each elbow's hinge, square to its forearm and to forward, so it bends
    // the forearm forward whatever the A-pose left it at
    const FORWARD = new THREE.Vector3(0, 0, 1);
    const hinge = {
        l: new THREE.Vector3()
            .crossVectors(at(bones.hand_l).sub(at(bones.lowerarm_l)), FORWARD)
            .normalize(),
        r: new THREE.Vector3()
            .crossVectors(at(bones.hand_r).sub(at(bones.lowerarm_r)), FORWARD)
            .normalize(),
    };
    // A hand at rest: fingers drawn together from the model's splayed rest
    // pose and curled toward the palm a little more from the index to the
    // little finger, the thumb laid in by the index. "Open" straightens them
    // and lets them spread a little (a present, a wave)
    const CURL: Record<string, [number, number, number]> = {
        index: [10, 16, 8],
        middle: [14, 22, 10],
        ring: [18, 26, 12],
        pinky: [22, 30, 14],
    };
    const fingers: {
        name: string;
        curl: THREE.Vector3;
        bend: number;
        palm?: THREE.Vector3;
        spread?: number;
    }[] = [];
    // Each forearm's length, and how far to turn it so a hanging hand's palm
    // faces the thigh
    const forearm: Record<'l' | 'r', THREE.Vector3> = {
        l: new THREE.Vector3(),
        r: new THREE.Vector3(),
    };
    const neutral = { l: 0, r: 0 };
    // How bent each elbow already is in the rig's rest pose: taken off, so
    // an elbow keyed 0 is a straight arm and 20 a real 20 degrees
    const restBend = { l: 0, r: 0 };
    // The signed angle about an axis from one direction to another
    const turnAbout = (
        axis: THREE.Vector3,
        from: THREE.Vector3,
        to: THREE.Vector3,
    ) => {
        const a = from.clone().projectOnPlane(axis).normalize();
        const b = to.clone().projectOnPlane(axis).normalize();

        return (
            Math.atan2(a.clone().cross(b).dot(axis), a.dot(b)) * (180 / Math.PI)
        );
    };

    for (const [side, sign] of [
        ['l', 1],
        ['r', -1],
    ] as const) {
        const hand = at(bones[`hand_${side}`]);
        // Out of the palm
        const palm = new THREE.Vector3()
            .crossVectors(
                at(bones[`middle_01_${side}`]).sub(hand),
                at(bones[`index_01_${side}`]).sub(
                    at(bones[`pinky_01_${side}`]),
                ),
            )
            .normalize()
            .multiplyScalar(sign);
        const dir = (name: string, next: string) =>
            at(bones[`${next}_${side}`]).sub(at(bones[`${name}_${side}`]));
        const middle = dir('middle_01', 'middle_02');

        for (const finger of Object.keys(CURL)) {
            for (const i of [0, 1, 2]) {
                const name = `${finger}_0${i + 1}`;
                const along =
                    i < 2
                        ? dir(name, `${finger}_0${i + 2}`)
                        : dir(`${finger}_02`, name);

                fingers.push({
                    name: `${name}_${side}`,
                    curl: along.clone().cross(palm).normalize(),
                    bend: CURL[finger][i],
                    // At the knuckle, drawn toward the middle finger
                    ...(i === 0
                        ? {
                              palm,
                              spread: turnAbout(palm, along, middle),
                          }
                        : {}),
                });
            }
        }

        // The thumb: laid in toward the index, its joints a little bent
        const thumb = dir('thumb_01', 'thumb_02');

        fingers.push({
            name: `thumb_01_${side}`,
            curl: thumb.clone().cross(palm).normalize(),
            bend: 12,
            palm,
            spread: turnAbout(palm, thumb, dir('index_01', 'index_02')) * 0.5,
        });

        for (const name of ['thumb_02', 'thumb_03']) {
            fingers.push({
                name: `${name}_${side}`,
                curl: dir('thumb_02', 'thumb_03').cross(palm).normalize(),
                bend: name === 'thumb_02' ? 8 : 14,
            });
        }

        // The forearm turned so the palm faces in, toward the thigh, once the
        // arm hangs (the A-pose turned down by HANG)
        const length = at(bones[`hand_${side}`])
            .sub(at(bones[`lowerarm_${side}`]))
            .normalize();
        const hung = sign * (OUT - restOut[side]);
        const inward = new THREE.Vector3(-sign, 0, 0).applyAxisAngle(
            Z,
            -rad(hung),
        );

        forearm[side] = length;
        neutral[side] = turnAbout(length, palm, inward);
    }

    // The torso as it really is, body and shirt, measured from the model at
    // rest in slabs 3 cm high, crotch to the top of the head (hair too): how far across, front and
    // back. An arm posed into it is moved out of it
    const SLAB = 0.03;
    const SECTORS = 16;
    // Skin may meet skin (a hand on the belly, at the chin) and press a
    // little, as skin and cloth give where they rest; past that it would be
    // going into the body
    const TOUCH = 0.015;
    const crotch = at(bones.thigh_l).y - 0.06;
    const armpit = at(bones.upperarm_l).y - 0.12;
    const shoulders = at(bones.upperarm_l).y + 0.02;
    // Narrower above the armpits, so the arms resting out at the sides aren't
    // taken for chest, and narrower again above the shoulders: neck and head
    const across = (y: number) =>
        y < armpit ? 0.2 : y < shoulders ? 0.15 : 0.11;
    const point = new THREE.Vector3();
    const kept: Map<number, THREE.Vector3[]> = new Map();

    root.traverse((node) => {
        const mesh = node as THREE.Mesh;

        if (!mesh.isMesh || !/body|suit|short/i.test(mesh.name)) {
            return;
        }

        const positions = mesh.geometry.attributes.position;

        for (let i = 0; i < positions.count; i++) {
            point
                .fromBufferAttribute(positions, i)
                .applyMatrix4(mesh.matrixWorld);

            if (point.y < crotch || Math.abs(point.x) > across(point.y)) {
                continue;
            }

            const key = Math.floor(point.y / SLAB);

            kept.set(key, [...(kept.get(key) ?? []), point.clone()]);
        }
    });

    // Each slab's outline: its middle, and how far out the body goes in each
    // of 16 directions round it
    const slabs = new Map<number, { x: number; z: number; reach: number[] }>();

    for (const [key, points] of kept) {
        const z =
            (Math.max(...points.map((one) => one.z)) +
                Math.min(...points.map((one) => one.z))) /
            2;
        const reach = Array.from({ length: SECTORS }, () => 0);

        for (const one of points) {
            const angle = Math.atan2(one.z - z, one.x);
            const sector =
                Math.round(((angle + Math.PI) / (2 * Math.PI)) * SECTORS) %
                SECTORS;

            reach[sector] = Math.max(
                reach[sector],
                Math.hypot(one.x, one.z - z),
            );
        }

        // A direction with no point of its own takes its neighbours'
        for (let i = 0; i < SECTORS; i++) {
            if (!reach[i]) {
                reach[i] = Math.max(
                    reach[(i + SECTORS - 1) % SECTORS],
                    reach[(i + 1) % SECTORS],
                );
            }
        }

        slabs.set(key, { x: 0, z, reach });
    }

    /** How far a point (in the world) is inside the body; below 0 is outside. */
    const depthIn = (where: THREE.Vector3, thick = 0) => {
        const local = root.worldToLocal(where.clone());
        const slab = slabs.get(Math.floor(local.y / SLAB));

        if (!slab) {
            return -1;
        }

        const angle = Math.atan2(local.z - slab.z, local.x - slab.x);
        const place = ((angle + Math.PI) / (2 * Math.PI)) * SECTORS;
        const [i, j] = [
            Math.floor(place) % SECTORS,
            Math.ceil(place) % SECTORS,
        ];
        const edge =
            slab.reach[i] + (slab.reach[j] - slab.reach[i]) * (place % 1);

        return (
            edge +
            thick -
            TOUCH -
            Math.hypot(local.x - slab.x, local.z - slab.z)
        );
    };

    // Along the upper arm, the elbow, along the forearm, the wrist and the
    // fingertips, each with how thick the arm is there
    const armPoints = (side: 'l' | 'r'): [THREE.Vector3, number][] => {
        const shoulder = at(bones[`upperarm_${side}`]);
        const elbow = at(bones[`lowerarm_${side}`]);
        const wrist = at(bones[`hand_${side}`]);

        return [
            // Near the shoulder an arm lies against the chest as a matter of
            // course: only its lower part is held off
            [shoulder.clone().lerp(elbow, 0.85), 0.03],
            [elbow, 0.03],
            [elbow.clone().lerp(wrist, 0.33), 0.034],
            [elbow.clone().lerp(wrist, 0.66), 0.03],
            [wrist, 0.025],
            [at(bones[`middle_01_${side}`]), 0.015],
            [at(bones[`middle_03_${side}`]), 0.008],
            [at(bones[`index_03_${side}`]), 0.008],
            [at(bones[`thumb_03_${side}`]), 0.009],
        ];
    };

    /** How many arm points are inside the body now (for the checks). */
    const inside = (side: 'l' | 'r') =>
        armPoints(side).filter(([where, thick]) => depthIn(where, thick) > 0)
            .length;

    const pose = (joints: Joints, breath = 0) => {
        const upper: Record<
            string,
            (nudge?: {
                forward?: number;
                turned?: number;
                outward?: number;
            }) => void
        > = {};
        const lower: Record<string, (less?: number) => void> = {};

        const get = (key: string) => joints[key] ?? 0;
        const breathing = Math.sin(breath * 1.6) * 1.2;

        // The pelvis: tipped forward, dropped on one side, turned -- as it
        // moves in a walk. The legs hang from it, so their angles are
        // against it; the spine turns back by as much, the chest kept steady
        const hips = about(Y, -keep(get('hipsTurn'), REACH.hipsTurn))
            .multiply(about(Z, -keep(get('hipsDrop'), REACH.hipsDrop)))
            .multiply(about(X, keep(get('hipsTilt'), REACH.hipsTilt)));

        turners.pelvis?.(hips);

        for (const name of ['spine_01', 'spine_02', 'spine_03'] as const) {
            const own = about(Z, -keep(get('lean'), REACH.lean) / 3).multiply(
                about(X, name === 'spine_03' ? -breathing : 0),
            );

            turners[name]?.(
                name === 'spine_01' ? hips.clone().invert().multiply(own) : own,
            );
        }

        const tilt = keep(get('head'), REACH.head);

        turners.neck_01?.(about(Z, -tilt * 0.4));
        turners.head?.(about(Z, -tilt * 0.6));

        // Keyed as the drawn figure is, its left side mirrored: a left arm
        // raised forward is negative, a right one positive
        for (const [side, sign] of [
            ['l', 1],
            ['r', -1],
        ] as const) {
            const joint = side === 'l' ? 'L' : 'R';
            const out =
                sign *
                (OUT + keep(get(`out${joint}`), REACH.outL) - restOut[side]);
            const twist = keep(get(`twist${joint}`), REACH.twistL);
            const { shoulder, elbow, hip, knee, ankle } = bend(
                sign * -get(`arm${joint}`),
                sign * -get(`elbow${joint}`),
                get(`leg${joint}`),
                get(`knee${joint}`),
                get(`ankle${joint}`),
                rules.limits,
            );

            // A nudge moves it forward, turns it outward or takes it out to
            // the side, clear of the body
            upper[side] = ({ forward = 0, turned = 0, outward = 0 } = {}) => {
                const arm = about(X, -Math.min(180, shoulder + forward))
                    .multiply(about(Z, out + sign * outward))
                    .multiply(
                        about(
                            armAxis[side],
                            -sign * keep(twist + turned, REACH.twistL),
                        ),
                    );
                // The collarbone takes part, as in a body: past 30 degrees
                // up, a degree of every three is the shoulder rising, and
                // reaching forward brings the shoulder forward a little
                const going = armAxis[side].clone().applyQuaternion(arm);
                const raised =
                    (Math.acos(Math.max(-1, Math.min(1, -going.y))) * 180) /
                    Math.PI;
                const collar = rules.rhythm
                    ? about(
                          Z,
                          sign * clamp((raised - 30) / 3, [0, 30]),
                      ).multiply(about(Y, -sign * clamp(going.z * 12, [0, 12])))
                    : new THREE.Quaternion();

                turners[`clavicle_${side}`]?.(collar);
                // The arm keeps its own way: what the collarbone turned, taken back
                turners[`upperarm_${side}`]?.(
                    collar.clone().invert().multiply(arm),
                );
            };
            upper[side]();
            // Bent at the elbow, and turned about its length: palm in, then
            // up (supination, positive) or down
            // (`less` straightens it a little, clear of the body)
            lower[side] = (less = 0) =>
                turners[`lowerarm_${side}`]?.(
                    about(
                        hinge[side],
                        Math.max(0, elbow - less) - restBend[side],
                    ).multiply(
                        about(
                            forearm[side],
                            neutral[side] -
                                sign * keep(get(`palm${joint}`), REACH.palmL),
                        ),
                    ),
                );
            lower[side]();
            // Forward at the hip, and out to the side (or across): what keeps
            // a foot under the body when the pelvis drops in a walk
            // ... and turned about its own length (the toes out, +)
            turners[`thigh_${side}`]?.(
                about(X, -hip)
                    .multiply(
                        about(
                            Z,
                            sign * keep(get(`legOut${joint}`), REACH.legOutL),
                        ),
                    )
                    .multiply(
                        about(
                            thighAxis[side],
                            -sign *
                                keep(get(`legTwist${joint}`), REACH.legTwistL),
                        ),
                    ),
            );
            turners[`calf_${side}`]?.(about(X, knee));
            // The foot tipped up or down, and rolled onto its outer edge (+,
            // the sole turned in)
            turners[`foot_${side}`]?.(
                about(X, ankle).multiply(
                    about(
                        footAxis[side],
                        -sign * keep(get(`footRoll${joint}`), REACH.footRollL),
                    ),
                ),
            );
            // The toes bent up (+) as the foot rolls over them
            turners[`ball_${side}`]?.(
                about(X, -keep(get(`toes${joint}`), REACH.toesL)),
            );
        }

        for (const finger of fingers) {
            const side = finger.name.endsWith('_l') ? 'L' : 'R';
            const open = clamp(get(`open${side}`), REACH.openL) / 100;
            const spreading = finger.palm
                ? about(finger.palm, (finger.spread ?? 0) * (0.65 - 0.4 * open))
                : new THREE.Quaternion();

            turners[finger.name]?.(
                about(
                    finger.curl,
                    finger.bend * (rules.curl / 100) * (1 - 0.8 * open),
                ).multiply(spreading),
            );
        }

        // An arm can't go into the body: moved out and forward, a little at a
        // time, until nothing of it is inside
        if (slabs.size && rules.guard) {
            root.updateMatrixWorld(true);

            // The smallest move that clears it, in whichever way does: a
            // little forward or back, turned in or out, toward the side or
            // away, or the elbow a little straighter -- as a body gets clear.
            // If none does, the one that goes in least
            type Move = {
                forward?: number;
                turned?: number;
                outward?: number;
                less?: number;
            };
            const ways: ((k: number) => Move)[] = [
                (k) => ({ forward: k }),
                (k) => ({ forward: -k }),
                (k) => ({ turned: k }),
                (k) => ({ turned: -k }),
                (k) => ({ outward: k }),
                (k) => ({ outward: -k }),
                (k) => ({ less: k }),
            ];
            const depth = (side: 'l' | 'r') =>
                armPoints(side).reduce(
                    (sum, [where, thick]) =>
                        sum + Math.max(0, depthIn(where, thick)),
                    0,
                );
            const move = (side: 'l' | 'r', { less = 0, ...nudge }: Move) => {
                upper[side](nudge);
                lower[side](less);
            };

            for (const side of ['l', 'r'] as const) {
                let least = { depth: depth(side), move: {} as Move };

                for (let k = 3; k <= 45 && least.depth > 0; k += 3) {
                    for (const way of ways) {
                        move(side, way(k));
                        const now = depth(side);

                        if (now < least.depth) {
                            least = { depth: now, move: way(k) };
                        }

                        if (now === 0) {
                            break;
                        }
                    }
                }

                move(side, least.move);
            }
        }
    };

    const face = (
        mouth: Mouth,
        eyes: number,
        smile = 0.2,
        { jaw, brows }: { jaw?: number; brows?: number } = {},
    ) => {
        const shapes: Record<string, number> = {
            ...Object.fromEntries(VISEMES.map((one) => [one, 0])),
            ...MOUTH_SHAPES[mouth],
            eyeBlinkLeft: 1 - eyes,
            eyeBlinkRight: 1 - eyes,
            mouthSmileLeft: smile,
            mouthSmileRight: smile,
            // A jaw read from a face opens the lips with it
            jawOpen: jaw ?? 0,
            ...(jaw === undefined ? {} : { viseme_aa: jaw * 0.5 }),
            browInnerUp: brows ?? 0,
        };

        for (const mesh of faces) {
            for (const [name, weight] of Object.entries(shapes)) {
                const index = mesh.morphTargetDictionary![name];

                if (index !== undefined) {
                    mesh.morphTargetInfluences![index] = weight;
                }
            }
        }
    };

    // Where a hanging hand's palm really faces, measured on the posed rig and
    // put right: turned in to face the thigh. Twice, as each turn moves the
    // fingers the palm is measured by
    const facing = (side: 'l' | 'r', sign: number) => {
        const hand = at(bones[`hand_${side}`]);

        return new THREE.Vector3()
            .crossVectors(
                at(bones[`middle_01_${side}`]).sub(hand),
                at(bones[`index_01_${side}`]).sub(
                    at(bones[`pinky_01_${side}`]),
                ),
            )
            .normalize()
            .multiplyScalar(sign);
    };

    for (let i = 0; i < 2; i++) {
        pose({});
        root.updateMatrixWorld(true);

        for (const [side, sign] of [
            ['l', 1],
            ['r', -1],
        ] as const) {
            const length = at(bones[`hand_${side}`])
                .sub(at(bones[`lowerarm_${side}`]))
                .normalize();

            neutral[side] += turnAbout(
                length,
                facing(side, sign),
                new THREE.Vector3(-sign, 0, 0),
            );

            // The bend between upper arm and forearm with the elbow keyed
            // 0, forward (the way the hinge bends) positive
            const upper = at(bones[`lowerarm_${side}`]).sub(
                at(bones[`upperarm_${side}`]),
            );
            restBend[side] += turnAbout(hinge[side], upper, length);
        }
    }

    pose({});
    face('closed', 1);

    // Where on the body a hand can be sent, from the bones: the chin, the
    // chest, the waist, each hip, and the other arm's elbow
    const place = (name: string): THREE.Vector3 | null => {
        const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(
            root.getWorldQuaternion(new THREE.Quaternion()),
        );
        const up = (bone: string, ahead: number, rise = 0) =>
            at(bones[bone])
                .add(forward.clone().multiplyScalar(ahead))
                .add(new THREE.Vector3(0, rise, 0));

        switch (name) {
            // The palm just under the chin, the fingers along the jaw
            case 'chin':
                return up('head', 0.11, -0.075);
            case 'chest':
                return up('spine_03', 0.14, -0.02);
            case 'waist':
                return up('spine_01', 0.15, 0.02);
            case 'hipL':
                return up('thigh_l', 0.02, 0.06).add(
                    new THREE.Vector3(0.08, 0, 0),
                );
            case 'hipR':
                return up('thigh_r', 0.02, 0.06).add(
                    new THREE.Vector3(-0.08, 0, 0),
                );
            case 'elbowL':
                return up('lowerarm_l', 0.03, -0.05);
            case 'elbowR':
                return up('lowerarm_r', 0.03, -0.05);
            default:
                return null;
        }
    };

    /**
     * A hand or foot sent to a place: an arm's shoulder, turn and elbow, or a
     * leg's hip and knee, worked out so the middle of the palm (or the
     * ankle) comes to it -- within the joints' ranges and, for an arm,
     * outside the body. `where` is a place on the body (see `place`) or a
     * point in the world. Answers that limb's keys in the timeline's terms,
     * and how far off it ended (metres). `quick` starts from the pose given
     * and takes small steps, for following a drag.
     */
    const reach = (
        limb: 'arm' | 'leg',
        side: 'L' | 'R',
        where: string | THREE.Vector3,
        joints: Joints,
        quick = false,
    ) => {
        const target = typeof where === 'string' ? place(where) : where;
        const s = side.toLowerCase() as 'l' | 'r';
        const guarding = rules.guard;
        const keys = (
            limb === 'arm' ? ['arm', 'out', 'twist', 'elbow'] : ['leg', 'knee']
        ).map((one) => `${one}${side}`);
        const trying: Joints = { ...joints };
        const end = () =>
            limb === 'arm'
                ? at(bones[`hand_${s}`]).lerp(at(bones[`middle_01_${s}`]), 0.5)
                : at(bones[`foot_${s}`]);

        if (!target) {
            return { joints: {}, off: Infinity };
        }

        rules.guard = false;
        const cost = () => {
            pose(trying);
            root.updateMatrixWorld(true);
            const into =
                limb === 'arm'
                    ? armPoints(s).reduce(
                          (sum, [one, thick]) =>
                              sum + Math.max(0, depthIn(one, thick)),
                          0,
                      )
                    : 0;

            return end().distanceTo(target) + into * 4;
        };
        let best = cost();

        for (const step of quick ? [6, 3, 1.5] : [24, 12, 6, 3, 1.5]) {
            let better = true;

            while (better) {
                better = false;

                for (const key of keys) {
                    for (const by of [step, -step]) {
                        const was = trying[key] ?? 0;
                        const range = REACH[key as keyof typeof REACH];

                        trying[key] = rules.limits
                            ? clamp(was + by, range)
                            : was + by;

                        const now = cost();

                        if (now < best - 1e-5) {
                            best = now;
                            better = true;
                        } else {
                            trying[key] = was;
                        }
                    }
                }
            }
        }

        rules.guard = guarding;
        pose(trying);
        const off = end().distanceTo(target);

        return {
            joints: Object.fromEntries(
                keys.map((key) => [
                    key,
                    Math.round((trying[key] ?? 0) * 10) / 10,
                ]),
            ),
            off: Math.round(off * 1000) / 1000,
        };
    };

    return {
        root,
        rules,
        reach,
        pose,
        face,
        bone: (name) => bones[name],
        inside,
    };
};
