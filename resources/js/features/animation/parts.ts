// Parts of the body (#141): which timeline tracks each moves, and which part
// a click on the person meant -- the bone its line of sight passes nearest.
// Plain numbers, so it is tried without a scene.

export type Part = 'head' | 'body' | 'armL' | 'armR' | 'legL' | 'legR';

export const PARTS: { key: Part; label: string; tracks: string[] }[] = [
    {
        key: 'head',
        label: 'Head',
        tracks: ['head', 'mouth', 'eyes', 'jaw', 'smile', 'brows'],
    },
    {
        key: 'body',
        label: 'Body',
        tracks: ['lean', 'hipsTilt', 'hipsDrop', 'hipsTurn', 'x', 'y', 'turn'],
    },
    {
        key: 'armL',
        label: 'Left arm',
        tracks: ['armL', 'outL', 'twistL', 'elbowL', 'palmL', 'openL'],
    },
    {
        key: 'armR',
        label: 'Right arm',
        tracks: ['armR', 'outR', 'twistR', 'elbowR', 'palmR', 'openR'],
    },
    {
        key: 'legL',
        label: 'Left leg',
        tracks: [
            'legL',
            'legOutL',
            'legTwistL',
            'kneeL',
            'ankleL',
            'footRollL',
            'toesL',
        ],
    },
    {
        key: 'legR',
        label: 'Right leg',
        tracks: [
            'legR',
            'legOutR',
            'legTwistR',
            'kneeR',
            'ankleR',
            'footRollR',
            'toesR',
        ],
    },
];

/** The rig's bones each part is made of (Unreal-style names). */
export const PART_BONES: Record<Part, string[]> = {
    head: ['neck_01', 'head'],
    body: ['pelvis', 'spine_01', 'spine_02', 'spine_03'],
    armL: ['upperarm_l', 'lowerarm_l', 'hand_l'],
    armR: ['upperarm_r', 'lowerarm_r', 'hand_r'],
    legL: ['thigh_l', 'calf_l', 'foot_l'],
    legR: ['thigh_r', 'calf_r', 'foot_r'],
};

type Vec = [number, number, number];

const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const along = (a: Vec, b: Vec, k: number): Vec => [
    a[0] + (b[0] - a[0]) * k,
    a[1] + (b[1] - a[1]) * k,
    a[2] + (b[2] - a[2]) * k,
];

/** How near a line of sight (from, its unit way) passes a bone from a to b. */
export const missBy = (from: Vec, way: Vec, a: Vec, b: Vec) => {
    let closest = Infinity;

    // Sampled along the bone: plenty for bones a few tens of cm long
    for (let i = 0; i <= 10; i++) {
        const point = along(a, b, i / 10);
        const to = sub(point, from);
        const ahead = Math.max(0, dot(to, way));
        const off = sub(to, [way[0] * ahead, way[1] * ahead, way[2] * ahead]);

        closest = Math.min(closest, Math.hypot(...off));
    }

    return closest;
};

/**
 * The part a click meant: the one with a bone the line of sight passes
 * nearest, if within `reach` metres (a body's thickness); null if it passed
 * nothing of the person.
 */
export const partAt = (
    from: Vec,
    way: Vec,
    bones: { part: Part; from: Vec; to: Vec }[],
    reach = 0.12,
): Part | null => {
    let best: { part: Part; off: number } | null = null;

    for (const bone of bones) {
        const off = missBy(from, way, bone.from, bone.to);

        if (off <= reach && (!best || off < best.off)) {
            best = { part: bone.part, off };
        }
    }

    return best?.part ?? null;
};
