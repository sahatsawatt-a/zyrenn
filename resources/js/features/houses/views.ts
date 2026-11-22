// Where to look at a house from, to see if it is right (#140): from each
// corner of a room across it, from above it with the roof off, from round
// the outside, or from points asked for. Worked out on the page that takes
// the pictures (pages/houses/Views), which has the rooms' shapes; asked for
// by MCP's look-at-house (App\Support\FloorPlan\HouseViews), which speaks
// in metres with y north. Board units are cm with y down; the 3D's walk
// is metres with y down (yaw 0 north, a quarter turn west).
import type { Polygon } from '@/features/floorplans/geometry';
import { centroid, inside } from '@/features/floorplans/geometry';
import type { Shot } from './useHouseStage';

export type Ask = {
    /** A room, by its name or id: from its corners, and from above. */
    room?: string;
    /** Points to stand at, metres with y north, and where to look. */
    views?: {
        at: [number, number];
        look?: [number, number];
        /** Compass degrees: 0 north, 90 east. */
        toward?: number;
        storey?: string;
        /** Eye height, metres. */
        height?: number;
        name?: string;
    }[];
    /** From round the outside, high up: the four corners. */
    outside?: boolean;
    /** From above, the roof off: the room asked for, or the storey. */
    above?: boolean;
    storey?: string;
    /** Seen as built by this phase; left out, whole. */
    phase?: number;
    /** The storey's plan as a drawing, too: its printable sheet. */
    plan?: boolean;
};

/** Whether anything is asked for in 3D -- the plan alone needs none built. */
export const wants3d = (ask: Ask): boolean =>
    !!(ask.room || ask.views?.length || ask.outside || ask.above) || !ask.plan;

export type View = {
    name: string;
    shot: Shot;
    /** Taken with the roof off. */
    roofless?: boolean;
    /** Said back: where, in metres north-up, and which way (compass). */
    at: [number, number];
    toward: number;
    storey: string | null;
};

const round = (value: number) => Math.round(value * 100) / 100;
/** The walk's yaw for a way to look on the board (x east, y down). */
const yawOf = (dx: number, dy: number) => Math.atan2(-dx, -dy);
/** Compass degrees for a way on the board. */
const compassOf = (dx: number, dy: number) =>
    Math.round(((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360);
const SIDES = [
    'north',
    'north-east',
    'east',
    'south-east',
    'south',
    'south-west',
    'west',
    'north-west',
];
const sideOf = (degrees: number) => SIDES[Math.round(degrees / 45) % 8];

/**
 * From each corner of a room, a little in from it, looking across to the
 * middle -- the four nearest its box's corners, for a room that isn't square.
 */
export function roomViews(
    name: string,
    outline: Polygon,
    storey: string,
    /** What stands in the room, as boxes on the board: not stood inside. */
    blocks: Polygon[] = [],
): View[] {
    const xs = outline.map((p) => p.x);
    const ys = outline.map((p) => p.y);
    const box = [
        { x: Math.min(...xs), y: Math.min(...ys) },
        { x: Math.max(...xs), y: Math.min(...ys) },
        { x: Math.max(...xs), y: Math.max(...ys) },
        { x: Math.min(...xs), y: Math.max(...ys) },
    ];
    const middle = centroid(outline);

    return box.flatMap((corner) => {
        const nearest = outline.reduce((best, p) =>
            Math.hypot(p.x - corner.x, p.y - corner.y) <
            Math.hypot(best.x - corner.x, best.y - corner.y)
                ? p
                : best,
        );
        const far = Math.hypot(middle.x - nearest.x, middle.y - nearest.y) || 1;
        // 45 cm in, toward the middle: off the walls, where a person stands
        // -- and further, clear of anything standing in the corner
        const toward = (step: number) => ({
            x: nearest.x + ((middle.x - nearest.x) / far) * step,
            y: nearest.y + ((middle.y - nearest.y) / far) * step,
        });
        const clear = (p: { x: number; y: number }) =>
            inside(p, outline) && !blocks.some((block) => inside(p, block));
        let at = toward(Math.min(45, far / 2));

        for (let step = 45; step < far * 0.6 && !clear(at); step += 20) {
            at = toward(step);
        }

        if (!clear(at)) {
            return [];
        }

        const dx = middle.x - at.x;
        const dy = middle.y - at.y;
        const way = compassOf(dx, dy);

        return [
            {
                name: `${name}: from its ${sideOf((way + 180) % 360)} corner`,
                shot: {
                    walk: {
                        at: { x: at.x / 100, y: at.y / 100 },
                        yaw: yawOf(dx, dy),
                        pitch: -0.18,
                        storey,
                    },
                },
                at: [round(at.x / 100), round(-at.y / 100)],
                toward: way,
                storey,
            },
        ];
    });
}

/** A piece's footprint on the board, turned as it is (turned about its corner). */
export function footprintOf(item: {
    x: number;
    y: number;
    width: number;
    height: number;
    rotation?: number;
}): Polygon {
    const turn = ((item.rotation ?? 0) * Math.PI) / 180;
    const at = (u: number, v: number) => ({
        x: item.x + u * Math.cos(turn) - v * Math.sin(turn),
        y: item.y + u * Math.sin(turn) + v * Math.cos(turn),
    });

    return [
        at(0, 0),
        at(item.width, 0),
        at(item.width, item.height),
        at(0, item.height),
    ];
}

/**
 * From a room's middle, looking up at its ceiling: where the ceiling meets
 * the walls, and whether it does -- a gap over a partition shows here.
 */
export function ceilingView(
    name: string,
    outline: Polygon,
    storey: string,
): View | null {
    const middle = centroid(outline);

    if (!inside(middle, outline)) {
        return null;
    }

    // Toward the room's longer way, so the most ceiling is in the picture
    const xs = outline.map((p) => p.x);
    const ys = outline.map((p) => p.y);
    const wide =
        Math.max(...xs) - Math.min(...xs) >= Math.max(...ys) - Math.min(...ys);
    const [dx, dy] = wide ? [1, 0] : [0, -1];

    return {
        name: `${name}: its ceiling, from the middle looking up`,
        shot: {
            walk: {
                at: { x: middle.x / 100, y: middle.y / 100 },
                yaw: yawOf(dx, dy),
                pitch: 0.75,
                storey,
            },
        },
        at: [round(middle.x / 100), round(-middle.y / 100)],
        toward: compassOf(dx, dy),
        storey,
    };
}

/** From high over a box on the board, from the south, the roof off. */
export function aboveView(
    name: string,
    box: { x1: number; y1: number; x2: number; y2: number },
    floor: number,
    storey: string | null,
): View {
    const cx = (box.x1 + box.x2) / 200;
    const cy = (box.y1 + box.y2) / 200;
    const span = Math.max(box.x2 - box.x1, box.y2 - box.y1) / 100;
    // High enough for the whole of it in the picture
    const up = floor + Math.max(6, span * 1.45);

    return {
        name: `${name}: from above, the roof off`,
        roofless: true,
        shot: {
            orbit: {
                position: [cx, up, cy + span * 0.3],
                target: [cx, floor, cy],
            },
        },
        at: [round(cx), round(-cy)],
        toward: 0,
        storey,
    };
}

/** From round the outside: each corner, high up, looking at the middle. */
export function outsideViews(box: {
    x1: number;
    y1: number;
    x2: number;
    y2: number;
}): View[] {
    const cx = (box.x1 + box.x2) / 200;
    const cy = (box.y1 + box.y2) / 200;
    const halfX = (box.x2 - box.x1) / 200;
    const halfY = (box.y2 - box.y1) / 200;
    const span = Math.max(halfX, halfY) * 2;
    // As a person sees it from across the road: out past its corner, low,
    // the walls in view
    const out = Math.max(8, span * 0.45);
    const up = Math.max(4, span * 0.12);
    const corners: [string, number, number][] = [
        ['south-east', 1, 1],
        ['south-west', -1, 1],
        ['north-west', -1, -1],
        ['north-east', 1, -1],
    ];

    return corners.map(([side, sx, sy]) => {
        const x = cx + sx * (halfX + out * 0.7);
        const y = cy + sy * (halfY + out * 0.7);

        return {
            name: `Outside, from the ${side}`,
            shot: {
                orbit: {
                    position: [x, up, y] as [number, number, number],
                    target: [cx, 3, cy] as [number, number, number],
                },
            },
            at: [round(x), round(-y)] as [number, number],
            toward: compassOf(cx - x, cy - y),
            storey: null,
        };
    });
}

/** A view asked for: metres north-up, looking at a point or a compass way. */
export function askedView(
    asked: NonNullable<Ask['views']>[number],
    storey: string | null,
    index: number,
): View {
    const at = { x: asked.at[0], y: -asked.at[1] };
    const [dx, dy] = asked.look
        ? [asked.look[0] - at.x, -asked.look[1] - at.y]
        : [
              Math.sin(((asked.toward ?? 0) * Math.PI) / 180),
              -Math.cos(((asked.toward ?? 0) * Math.PI) / 180),
          ];
    const toward = compassOf(dx, dy);

    return {
        name:
            asked.name ??
            `View ${index + 1}: at ${asked.at[0]}, ${asked.at[1]} looking ${sideOf(toward)}`,
        shot: {
            walk: {
                at,
                yaw: yawOf(dx, dy),
                pitch: -0.08,
                storey: asked.storey ?? storey,
                ...(asked.height !== undefined ? { eye: asked.height } : {}),
            },
        },
        at: [round(asked.at[0]), round(asked.at[1])],
        toward,
        storey: asked.storey ?? storey,
    };
}
