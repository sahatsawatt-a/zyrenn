// The places a robot is tried in (#145), in metres, Z up: a floor, walls and
// blocks to bump into, a dark line on the floor to follow, and a lamp; and
// things that move (#154) -- blocks to push, pick up and stack, which slide,
// tip and fall as their weight and friction say. The physics builds them as
// colliders; the view draws them; sensors read them.

export type Block = {
    /** Its middle, x, y, z. */
    at: [number, number, number];
    /** Its size, x, y, z. */
    size: [number, number, number];
    color: string;
    /** Tipped about y, degrees, as a ramp is: + lowers its +x end. */
    pitch?: number;
};

/** A block that moves: pushed, picked up, carried, stacked. */
export type Thing = {
    /** Where its middle starts, x, y, z. */
    at: [number, number, number];
    size: [number, number, number];
    color: string;
    /** How heavy, grams: a 3 cm wooden cube is about 16. */
    grams: number;
};

export type World = {
    key: WorldKey;
    label: string;
    /** What it is for, in a few words. */
    about: string;
    /** How far the floor reaches each way from the middle. */
    floor: number;
    blocks: Block[];
    things: Thing[];
    /** A dark line on the floor, a closed loop of points [x, y]; its width. */
    line: { points: [number, number][]; width: number } | null;
    lamp: [number, number, number];
    /** Where a free robot starts, and the way it faces (radians from +x). */
    start: { x: number; y: number; heading: number };
};

export type WorldKey =
    | 'floor'
    | 'box'
    | 'track'
    | 'obstacles'
    | 'blocks'
    | 'sorting';

const WALL = '#a8a29e';
const BLOCK = '#f59e0b';

/** Four walls round a square `side` across. */
const walls = (side: number, height = 0.2): Block[] => {
    const half = side / 2;
    const thick = 0.04;

    return [
        {
            at: [half + thick / 2, 0, height / 2],
            size: [thick, side + 2 * thick, height],
        },
        {
            at: [-half - thick / 2, 0, height / 2],
            size: [thick, side + 2 * thick, height],
        },
        { at: [0, half + thick / 2, height / 2], size: [side, thick, height] },
        { at: [0, -half - thick / 2, height / 2], size: [side, thick, height] },
    ].map((block) => ({ ...block, color: WALL }) as Block);
};

/** An oval, `long` by `wide`, as straight sides joined by half circles. */
const oval = (long: number, wide: number, steps = 24): [number, number][] => {
    const r = wide / 2;
    const straight = long / 2 - r;
    const points: [number, number][] = [];

    for (let i = 0; i <= steps; i++) {
        const a = -Math.PI / 2 + (Math.PI * i) / steps;
        points.push([straight + r * Math.cos(a), r * Math.sin(a)]);
    }

    for (let i = 0; i <= steps; i++) {
        const a = Math.PI / 2 + (Math.PI * i) / steps;
        points.push([-straight + r * Math.cos(a), r * Math.sin(a)]);
    }

    return points;
};

/** A wooden block 4 by 3 cm and `tall`, standing on the rollers at `x`. */
const block = (x: number, tall: number, color: string): Thing => ({
    at: [x, 0, ROLLERS + tall / 2 + 0.001],
    size: [0.04, 0.03, tall],
    color,
    grams: Math.round(0.04 * 0.03 * tall * 1e6 * 0.6),
});

/** A wooden cube `side` across, where its middle starts. */
const cube = (
    x: number,
    y: number,
    side: number,
    color: string,
    z = side / 2,
): Thing => ({
    at: [x, y, z],
    size: [side, side, side],
    color,
    // Pine, about 0.6 g a cubic centimetre
    grams: Math.round(side ** 3 * 1e6 * 0.6 * 10) / 10,
});

// Where the gripper arm reaches: in front of it, and a quarter turn round
const BLOCKS: Thing[] = [
    cube(0.11, 0, 0.03, '#ef4444'),
    // A wide one to stack on
    { ...cube(0, 0.11, 0.03, '#3b82f6'), size: [0.05, 0.05, 0.03], grams: 45 },
    cube(-0.11, 0, 0.03, '#22c55e'),
    // Two big ones in a car's way, to push
    cube(0.1, 0.4, 0.05, '#f59e0b'),
    cube(0.1, 0.46, 0.05, '#a855f7'),
];

// A ramp to drive up, 10° rising toward +x, its low end on the floor
const RAMP: Block = {
    at: [0, -0.4, 0.034],
    size: [0.5, 0.3, 0.02],
    color: '#78716c',
    pitch: -10,
};

// Tall and short, one behind the other on the conveyor's rollers (their
// tops 80 mm up, the line running along +x from the middle)
const ROLLERS = 0.0805;
const SORTED: Thing[] = [
    block(0.02, 0.05, '#ef4444'),
    block(0.08, 0.025, '#22c55e'),
    block(0.14, 0.05, '#ef4444'),
];

export const WORLDS: Record<WorldKey, World> = {
    floor: {
        key: 'floor',
        label: 'Open floor',
        about: 'A floor and nothing on it',
        floor: 5,
        blocks: [],
        things: [],
        line: null,
        lamp: [1, -1, 2],
        start: { x: 0, y: 0, heading: 0 },
    },
    box: {
        key: 'box',
        label: 'Walled box',
        about: 'Walls round a 2 m square, to drive into',
        floor: 5,
        blocks: walls(2),
        things: [],
        line: null,
        lamp: [0, 0, 2],
        start: { x: 0, y: 0, heading: 0 },
    },
    track: {
        key: 'track',
        label: 'Line track',
        about: 'A dark oval on a light floor, to follow',
        floor: 5,
        blocks: [],
        things: [],
        // Electrical tape is 19 mm wide
        line: { points: oval(1.6, 0.9), width: 0.019 },
        lamp: [0, 0, 2],
        // On the line's bottom straight, facing along it
        start: { x: 0, y: -0.45, heading: 0 },
    },
    obstacles: {
        key: 'obstacles',
        label: 'Obstacles',
        about: 'Walls and blocks to find a way round',
        floor: 5,
        blocks: [
            ...walls(2.4),
            { at: [0.6, 0, 0.1], size: [0.15, 0.4, 0.2], color: BLOCK },
            { at: [-0.4, 0.5, 0.1], size: [0.3, 0.15, 0.2], color: BLOCK },
            { at: [-0.3, -0.6, 0.1], size: [0.2, 0.2, 0.2], color: BLOCK },
        ],
        things: [],
        line: null,
        lamp: [0, 0, 2],
        start: { x: -0.8, y: 0, heading: 0 },
    },
    blocks: {
        key: 'blocks',
        label: 'Table with blocks',
        about: 'Blocks to push, pick up and stack, and a ramp',
        floor: 5,
        blocks: [RAMP],
        things: BLOCKS,
        line: null,
        lamp: [0, 0, 2],
        // Facing the two big blocks, the ramp off to the right
        start: { x: -0.5, y: 0.4, heading: 0 },
    },
    sorting: {
        key: 'sorting',
        label: 'Sorting',
        about: 'Tall and short blocks in a row, as a conveyor brings them',
        floor: 5,
        blocks: [],
        things: SORTED,
        line: null,
        lamp: [0, 0, 2],
        start: { x: -0.6, y: 0, heading: 0 },
    },
};

/** How far a point on the floor is from a line through its points, closed. */
export function distanceToLine(
    points: [number, number][],
    x: number,
    y: number,
): number {
    let nearest = Infinity;

    for (let i = 0; i < points.length; i++) {
        const [ax, ay] = points[i];
        const [bx, by] = points[(i + 1) % points.length];
        const [dx, dy] = [bx - ax, by - ay];
        const long = dx * dx + dy * dy || 1;
        const t = Math.max(
            0,
            Math.min(1, ((x - ax) * dx + (y - ay) * dy) / long),
        );
        nearest = Math.min(
            nearest,
            Math.hypot(ax + t * dx - x, ay + t * dy - y),
        );
    }

    return nearest;
}

/** Whether a point on the floor is on the world's dark line. */
export const onLine = (world: World, x: number, y: number) =>
    !!world.line &&
    distanceToLine(world.line.points, x, y) <= world.line.width / 2;
