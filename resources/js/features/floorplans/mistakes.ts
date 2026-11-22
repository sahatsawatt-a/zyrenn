// Mistakes in a plan's drawing (#140), as against checks.ts's rules of thumb:
// things drawn that cannot be built as drawn -- two walls lying on each
// other, a wall standing in a doorway, doors on top of each other in one
// wall, a door past its wall's end or taller than its wall, a stair running into a wall or a piece
// of furniture or coming up into a wall, furniture pushed into a wall or
// through a column cast in one, a room's name dropped in another room's
// space. Each is said in words, with the piece to pick and where on
// the plan it is, so the plan can ring it.
import type { RoomShape } from './geometry';
import { inside, insideOf, piersOf } from './geometry';
import { facingOf, pieceOf, SEATED_AT, SEATS, WALL_HUNG } from './furniture';
import { alongside } from './merge';
import type {
    Furniture,
    Opening,
    PlanItem,
    PlanSettings,
    Point,
    Stair,
    Wall,
    WallPart,
} from './model';
import {
    along,
    clampAt,
    leftOf,
    lengthText,
    piecesOn,
    pointAlong,
    wallLength,
} from './model';

export type Mistake = {
    /** The piece to pick to put it right. */
    id: string;
    /** Where on the plan, board units. */
    at: Point;
    text: string;
};

/** How much is let pass: pieces drawn by hand are a little off. */
const SLACK = 2;
/** Walls within this many degrees of each other run the same way. */
const PARALLEL = Math.cos((3 * Math.PI) / 180);

const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y;
const minus = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });

/** Whether a point is inside a wall's body: along it, and within half its thickness of its line. */
function inWall(p: Point, wall: WallPart, slack = 0): boolean {
    const l = wallLength(wall);
    const v = minus(p, wall.a);
    const t = dot(v, along(wall));
    const off = dot(v, leftOf(wall));

    return (
        t > slack && t < l - slack && Math.abs(off) < wall.thickness / 2 - slack
    );
}

/** Whether a point is in a wall's body where no doorway goes through it. */
function inSolidWall(p: Point, wall: Wall, doors: Opening[]): boolean {
    if (!inWall(p, wall.plan)) {
        return false;
    }

    const t = dot(minus(p, wall.plan.a), along(wall.plan));

    return !doors.some(
        (door) =>
            door.kind === 'door' &&
            door.plan.wall === wall.id &&
            Math.abs(t - clampAt(wall.plan, door.plan.width, door.plan.at)) <
                door.plan.width / 2,
    );
}

/** A board item's box turned as Konva turns it, about its top-left corner. */
function inBox(
    p: Point,
    item: Pick<PlanItem, 'x' | 'y' | 'width' | 'height' | 'rotation'>,
    slack = 0,
): boolean {
    const r = ((item.rotation || 0) * Math.PI) / 180;
    const dx = p.x - item.x;
    const dy = p.y - item.y;
    const lx = dx * Math.cos(r) + dy * Math.sin(r);
    const ly = -dx * Math.sin(r) + dy * Math.cos(r);

    return (
        lx > slack &&
        lx < item.width - slack &&
        ly > slack &&
        ly < item.height - slack
    );
}

/** A point in a board item's own box, turned onto the plan. */
function fromBox(
    item: Pick<PlanItem, 'x' | 'y' | 'rotation'>,
    lx: number,
    ly: number,
): Point {
    const r = ((item.rotation || 0) * Math.PI) / 180;

    return {
        x: item.x + lx * Math.cos(r) - ly * Math.sin(r),
        y: item.y + lx * Math.sin(r) + ly * Math.cos(r),
    };
}

/** Points spread over a box, its edges kept off by `inset`. */
function grid(
    width: number,
    height: number,
    inset: number,
    across = 9,
    down = 3,
): [number, number][] {
    const points: [number, number][] = [];

    for (let i = 0; i < across; i++) {
        for (let j = 0; j < down; j++) {
            points.push([
                inset + ((width - inset * 2) * i) / Math.max(1, across - 1),
                inset + ((height - inset * 2) * j) / Math.max(1, down - 1),
            ]);
        }
    }

    return points;
}

type Box = { x1: number; y1: number; x2: number; y2: number };

const boxOfPoints = (points: Point[], grow = 0): Box => ({
    x1: Math.min(...points.map((p) => p.x)) - grow,
    y1: Math.min(...points.map((p) => p.y)) - grow,
    x2: Math.max(...points.map((p) => p.x)) + grow,
    y2: Math.max(...points.map((p) => p.y)) + grow,
});
const meet = (a: Box, b: Box) =>
    a.x1 <= b.x2 && b.x1 <= a.x2 && a.y1 <= b.y2 && b.y1 <= a.y2;
const wallBox = (wall: WallPart) =>
    boxOfPoints([wall.a, wall.b], wall.thickness / 2);

const DOOR_WORDS: Record<string, string> = {
    roller: 'roller shutter',
    opening: 'opening',
    sliding: 'sliding door',
    'double-sliding': 'sliding door',
    folding: 'folding door',
};

const nameOf = (opening: Opening) =>
    opening.kind === 'window'
        ? `${lengthText(opening.plan.width)} window`
        : `${lengthText(opening.plan.width)} ${DOOR_WORDS[opening.plan.style] ?? 'door'}`;

/** Walls lying on each other: running the same way, closer than their thicknesses, alongside for more than a joint. */
function stacked(walls: Wall[], openings: Opening[]): Mistake[] {
    const found: Mistake[] = [];
    const holding = (wall: Wall) =>
        openings.filter((o) => o.plan.wall === wall.id).length;

    for (let i = 0; i < walls.length; i++) {
        const one = walls[i].plan;
        const d = along(one);

        for (let j = i + 1; j < walls.length; j++) {
            const other = walls[j].plan;

            if (
                Math.abs(dot(d, along(other))) < PARALLEL ||
                !meet(wallBox(one), wallBox(other))
            ) {
                continue;
            }

            // Along this one, where the other's line is closer than their
            // half thicknesses (merge.ts, which makes the two one)
            const span = alongside(one, other);

            if (!span) {
                continue;
            }

            const { from, to } = span;

            if (to - from <= Math.max(one.thickness, other.thickness) + 5) {
                continue;
            }

            // The one to take away: the one holding fewer doors and windows
            const spare =
                holding(walls[j]) <= holding(walls[i]) ? walls[j] : walls[i];
            found.push({
                id: spare.id,
                at: pointAlong(one, (from + to) / 2),
                text: `Two walls lie on each other for ${lengthText(to - from)}: merge them into one.`,
            });
        }
    }

    return found;
}

/** Doors and windows with another wall standing in them, or each other. */
function blocked(
    walls: Wall[],
    openings: Opening[],
    storeyHeight: number,
): Mistake[] {
    const found: Mistake[] = [];
    const byId = new Map(walls.map((wall) => [wall.id, wall]));

    openings.forEach((opening, k) => {
        const host = byId.get(opening.plan.wall);

        if (!host) {
            return;
        }

        const wall = host.plan;
        const middle = clampAt(wall, opening.plan.width, opening.plan.at);
        const d = along(wall);
        const n = leftOf(wall);
        // Its way through: the wall's thickness and a stride each side
        const half = opening.plan.width / 2 - SLACK;
        const deep = wall.thickness / 2 + 30;
        const centre = pointAlong(wall, middle);
        const samples = grid(half * 2, deep * 2, 0, 9, 7).map(([u, v]) => ({
            x: centre.x + d.x * (u - half) + n.x * (v - deep),
            y: centre.y + d.y * (u - half) + n.y * (v - deep),
        }));
        const span = boxOfPoints(samples);
        const standing = walls.find(
            (other) =>
                other.id !== host.id &&
                meet(span, wallBox(other.plan)) &&
                samples.some((p) => inWall(p, other.plan)),
        );

        if (standing) {
            found.push({
                id: opening.id,
                at: centre,
                text: `The ${nameOf(opening)} has a wall standing in it.`,
            });
        }

        // Another in the same wall, over this one
        const over = openings.slice(k + 1).find(
            (other) =>
                other.plan.wall === opening.plan.wall &&
                Math.abs(
                    clampAt(wall, other.plan.width, other.plan.at) - middle,
                ) <
                    (opening.plan.width + other.plan.width) / 2 - SLACK &&
                // A window over a door is fine: only where they overlap up the wall too
                opening.plan.sill < other.plan.sill + other.plan.height &&
                other.plan.sill < opening.plan.sill + opening.plan.height,
        );

        if (over) {
            found.push({
                id: over.id,
                at: centre,
                text: `The ${nameOf(opening)} and the ${nameOf(over)} overlap in one wall.`,
            });
        }

        // Kept somewhere its wall does not reach: drawn at the end it is nearest
        if (Math.abs(middle - opening.plan.at) > SLACK) {
            found.push({
                id: opening.id,
                at: centre,
                text: `The ${nameOf(opening)} is placed past its wall's end: move it along, or take it away.`,
            });
        }

        const tall = wall.height ?? storeyHeight;
        const top = opening.plan.sill + opening.plan.height;

        if (top > tall + SLACK) {
            found.push({
                id: opening.id,
                at: centre,
                text: `The ${nameOf(opening)} reaches ${lengthText(top)} up, its wall only ${lengthText(tall)}: make it lower or the storey taller.`,
            });
        }
    });

    return found;
}

/** Stairs running into a wall or a piece of furniture, or coming up into a wall. */
function stairsInTheWay(
    stairs: Stair[],
    walls: Wall[],
    furniture: Furniture[],
    wallsAbove: (stair: Stair) => {
        walls: Wall[];
        doors: Opening[];
        stairs: Stair[];
    },
): Mistake[] {
    const found: Mistake[] = [];

    for (const stair of stairs) {
        const points = grid(stair.width, stair.height, SLACK * 2, 12, 3).map(
            ([lx, ly]) => fromBox(stair, lx, ly),
        );
        const span = boxOfPoints(points);
        const middle = fromBox(stair, stair.width / 2, stair.height / 2);
        const wall = walls.find(
            (one) =>
                meet(span, wallBox(one.plan)) &&
                points.some((p) => inWall(p, one.plan)),
        );

        if (wall) {
            found.push({
                id: stair.id,
                at: middle,
                text: 'The stair runs into a wall.',
            });
        }

        // Furniture, not marks on the floor
        const piece = furniture.find(
            (one) =>
                (one.plan.height ?? 50) >= 5 &&
                points.some((p) => inBox(p, one)),
        );

        if (piece) {
            found.push({
                id: stair.id,
                at: middle,
                text: `The stair runs into the ${piece.text || piece.plan.piece.replace(/-/g, ' ')}.`,
            });
        }

        // Its top step, and a stride past it, on the storey it climbs to
        const top = [-10, 0, 10, 20, 30, 40].flatMap((past) =>
            [0.25, 0.5, 0.75].map((f) =>
                fromBox(stair, stair.width + past, stair.height * f),
            ),
        );
        const upstairs = wallsAbove(stair);
        const into = upstairs.walls.find((one) =>
            top.some((p) => inSolidWall(p, one, upstairs.doors)),
        );

        if (into) {
            found.push({
                id: stair.id,
                at: fromBox(stair, stair.width, stair.height / 2),
                text: 'The stair comes up into a wall on the floor above: turn it, or move it.',
            });
        }

        const aboveStairs = upstairs.stairs;
        const pts = grid(stair.width, stair.height, 4, 3, 3).map(([lx, ly]) =>
            fromBox(stair, lx, ly),
        );
        for (const sAbove of aboveStairs) {
            if (pts.some((p) => inBox(p, sAbove, 4))) {
                found.push({
                    id: stair.id,
                    at: fromBox(stair, stair.width / 2, stair.height / 2),
                    text: 'The stair sits directly under the stair on the floor above: offset them into a switchback core so users can walk between floors.',
                });
                break;
            }
        }
    }

    return found;
}

/** Pieces drawn as marks or meant to stand in a wall: not furniture in the way. */
const IN_WALLS = new Set([
    'column',
    'concrete-column',
    'floor-zone',
    'paving',
    'lawn',
    // A fence's runs and gates meet the building's walls as they should
    'fence',
    'hedge',
    'sliding-gate',
    'swing-gate',
    'parking-bay',
    'parking-lot',
    'rug',
    'wall-cabinet',
]);

/** Furniture pushed into a wall, or standing where a column is cast in one. */
function furnitureInWalls(
    furniture: Furniture[],
    walls: Wall[],
    rooms: RoomShape[],
): Mistake[] {
    const found: Mistake[] = [];
    const outlines = rooms.map((room) => room.outline);
    const columns = walls
        .filter((wall) => (wall.plan.piers ?? 0) > 0)
        // The side its room is on; not knowing the rooms, either side
        .flatMap((wall) =>
            outlines.length
                ? piersOf(wall.plan, insideOf(wall.plan, outlines))
                : [
                      ...piersOf(wall.plan, 'left'),
                      ...piersOf(wall.plan, 'right'),
                  ],
        );

    for (const piece of furniture) {
        if (IN_WALLS.has(piece.plan.piece)) {
            continue;
        }

        const points = grid(piece.width, piece.height, SLACK * 2, 7, 5).map(
            ([lx, ly]) => fromBox(piece, lx, ly),
        );
        const span = boxOfPoints(points);
        const name = piece.text || piece.plan.piece.replace(/-/g, ' ');
        const middle = fromBox(piece, piece.width / 2, piece.height / 2);

        if (
            columns.some(
                (column) =>
                    meet(span, boxOfPoints(column)) &&
                    points.some((p) => inside(p, column)),
            )
        ) {
            found.push({
                id: piece.id,
                at: middle,
                text: `The ${name} stands where a column is cast in the wall: move it along.`,
            });
            continue;
        }

        if (
            walls.some(
                (wall) =>
                    meet(span, wallBox(wall.plan)) &&
                    points.some((p) => inWall(p, wall.plan, 3)),
            )
        ) {
            found.push({
                id: piece.id,
                at: middle,
                text: `The ${name} is pushed into a wall.`,
            });
        }
    }

    return found;
}

/**
 * Pieces turned the wrong way: one hung on a wall whose back is not on a
 * wall (it floats, or shows the wall its face), and a seat facing away from
 * the desk it is at, or on the side of it no one sits.
 */
function facingWrong(
    furniture: Furniture[],
    walls: Wall[],
    fences: WallPart[] = [],
): Mistake[] {
    const found: Mistake[] = [];
    const nameOf = (piece: Furniture) =>
        (piece.text?.split('|')[0] || piece.plan.piece).replace(/-/g, ' ');
    const lines = [...walls.map((wall) => wall.plan), ...fences];
    const inAnyLine = (p: Point) => lines.some((line) => inWall(p, line, 1));
    // Up to 10 cm off a face still counts as against it
    const against = (piece: Furniture, side: 'back' | 'front') =>
        [0.2, 0.5, 0.8].some((t) =>
            [3, 8, 13].some((off) =>
                inAnyLine(
                    fromBox(
                        piece,
                        piece.width * t,
                        side === 'back' ? -off : piece.height + off,
                    ),
                ),
            ),
        );
    const flat = (piece: Furniture) =>
        IN_WALLS.has(piece.plan.piece) ||
        ['area', 'run', 'gate'].includes(
            pieceOf(piece.plan.piece)?.draw ?? '',
        ) ||
        SEATS.has(piece.plan.piece);

    for (const piece of furniture) {
        if (WALL_HUNG.has(piece.plan.piece) || flat(piece)) {
            continue;
        }

        // Standing with its face to a wall or a fence, its back to the room
        if (against(piece, 'front') && !against(piece, 'back')) {
            found.push({
                id: piece.id,
                at: fromBox(piece, piece.width / 2, piece.height / 2),
                text: `The ${nameOf(piece)} faces the wall or fence it stands at: turn it round (to face ${facingOf((piece.rotation ?? 0) + 180)}).`,
            });
        }
    }

    for (const piece of furniture) {
        if (!WALL_HUNG.has(piece.plan.piece)) {
            continue;
        }

        const w = piece.width;
        const behind = against(piece, 'back');
        const before = against(piece, 'front');

        if (!behind) {
            found.push({
                id: piece.id,
                at: fromBox(piece, w / 2, piece.height / 2),
                text: before
                    ? `The ${nameOf(piece)} faces the wall it is on: turn it round (it should face ${facingOf((piece.rotation ?? 0) + 180)}).`
                    : `The ${nameOf(piece)} hangs on no wall: put its back against one.`,
            });
        }
    }

    const tables = furniture.filter((piece) => SEATED_AT[piece.plan.piece]);
    const frontOf = (piece: Furniture) =>
        minus(
            fromBox(piece, piece.width / 2, piece.height),
            fromBox(piece, piece.width / 2, 0),
        );

    for (const seat of furniture.filter((piece) =>
        SEATS.has(piece.plan.piece),
    )) {
        const middle = fromBox(seat, seat.width / 2, seat.height / 2);
        const table = tables
            .map((one) => ({
                one,
                middle: fromBox(one, one.width / 2, one.height / 2),
            }))
            .map((t) => ({
                ...t,
                far: Math.hypot(t.middle.x - middle.x, t.middle.y - middle.y),
            }))
            .filter(
                (t) => t.far < Math.max(t.one.width, t.one.height) / 2 + 110,
            )
            .sort((a, b) => a.far - b.far)[0];

        if (!table) {
            continue;
        }

        const toTable = minus(table.middle, middle);
        const tableName = table.one.plan.piece.replace(/-/g, ' ');
        // The side of the table it is on, and the side one sits at
        const side = dot(frontOf(table.one), minus(middle, table.middle));
        const wanted = SEATED_AT[table.one.plan.piece];

        if (
            (wanted === 'front' && side < 0) ||
            (wanted === 'back' && side > 0)
        ) {
            found.push({
                id: seat.id,
                at: middle,
                text: `The ${nameOf(seat)} is on the wrong side of the ${tableName}: one sits at its ${wanted}.`,
            });
        } else if (dot(frontOf(seat), toTable) < 0) {
            found.push({
                id: seat.id,
                at: middle,
                text: `The ${nameOf(seat)} faces away from the ${tableName}: turn it round.`,
            });
        }
    }

    return found;
}

/** Pieces of furniture that overlap each other, e.g. a car on a car. */
function furnitureOverlapping(furniture: Furniture[]): Mistake[] {
    const found: Mistake[] = [];
    const solid = furniture.filter(
        (f) =>
            !['area', 'zone'].includes(pieceOf(f.plan.piece)?.draw ?? '') &&
            ![
                'parking-lot',
                'lawn',
                'paving',
                'floor-zone',
                'rug',
                'wall-sign',
                'access-pillar',
                'cladding',
            ].includes(f.plan.piece),
    );

    const nameOf = (p: Furniture) =>
        (p.text?.split('|')[0] || p.plan.piece).replace(/-/g, ' ');

    for (let i = 0; i < solid.length; i++) {
        for (let j = i + 1; j < solid.length; j++) {
            const a = solid[i];
            const b = solid[j];

            if (
                (SEATS.has(a.plan.piece) && SEATED_AT[b.plan.piece]) ||
                (SEATS.has(b.plan.piece) && SEATED_AT[a.plan.piece])
            ) {
                continue;
            }

            const ptsA = grid(a.width, a.height, 4, 3, 3).map(([lx, ly]) =>
                fromBox(a, lx, ly),
            );
            const ptsB = grid(b.width, b.height, 4, 3, 3).map(([lx, ly]) =>
                fromBox(b, lx, ly),
            );

            const aInB = ptsA.some((p) => inBox(p, b, 4));
            const bInA = ptsB.some((p) => inBox(p, a, 4));

            if (aInB || bInA) {
                found.push({
                    id: b.id,
                    at: fromBox(b, b.width / 2, b.height / 2),
                    text: `The ${nameOf(a)} and the ${nameOf(b)} overlap.`,
                });
            }
        }
    }

    return found;
}

/** Pieces of furniture placed directly in the walking corridor of a doorway. */
function furnitureInDoorways(
    furniture: Furniture[],
    openings: Opening[],
    walls: Wall[],
): Mistake[] {
    const found: Mistake[] = [];
    const doors = openings.filter((o) => o.kind === 'door');
    const byId = new Map(walls.map((w) => [w.id, w]));
    const solid = furniture.filter(
        (f) =>
            !['area', 'zone'].includes(pieceOf(f.plan.piece)?.draw ?? '') &&
            ![
                'parking-lot',
                'lawn',
                'paving',
                'floor-zone',
                'rug',
                'wall-sign',
            ].includes(f.plan.piece),
    );
    const nameOf = (p: Furniture) =>
        (p.text?.split('|')[0] || p.plan.piece).replace(/-/g, ' ');

    for (const door of doors) {
        const wall = byId.get(door.plan.wall);
        if (!wall) {
            continue;
        }

        const mid = clampAt(wall.plan, door.plan.width, door.plan.at);
        const centre = pointAlong(wall.plan, mid);
        const d = along(wall.plan);
        const n = leftOf(wall.plan);
        const half = door.plan.width / 2 - 2;
        const deep = wall.plan.thickness / 2 + 25;

        const samples = grid(half * 2, deep * 2, 0, 7, 5).map(([u, v]) => ({
            x: centre.x + d.x * (u - half) + n.x * (v - deep),
            y: centre.y + d.y * (u - half) + n.y * (v - deep),
        }));

        for (const piece of solid) {
            if (samples.some((p) => inBox(p, piece, 2))) {
                found.push({
                    id: piece.id,
                    at: fromBox(piece, piece.width / 2, piece.height / 2),
                    text: `The ${nameOf(piece)} stands in a doorway.`,
                });
                break;
            }
        }
    }

    const windows = openings.filter((o) => o.kind === 'window');
    for (const win of windows) {
        const wall = byId.get(win.plan.wall);
        if (!wall) {
            continue;
        }

        const mid = clampAt(wall.plan, win.plan.width, win.plan.at);
        const centre = pointAlong(wall.plan, mid);
        const d = along(wall.plan);
        const n = leftOf(wall.plan);
        const half = win.plan.width / 2 - 2;
        const deep = wall.plan.thickness / 2 + 25;
        const sill = win.plan.sill ?? 90;

        const samples = grid(half * 2, deep * 2, 0, 7, 5).map(([u, v]) => ({
            x: centre.x + d.x * (u - half) + n.x * (v - deep),
            y: centre.y + d.y * (u - half) + n.y * (v - deep),
        }));

        for (const piece of solid) {
            const pieceH =
                piece.plan.height ?? pieceOf(piece.plan.piece)?.height ?? 80;
            if (pieceH > sill && samples.some((p) => inBox(p, piece, 2))) {
                found.push({
                    id: piece.id,
                    at: fromBox(piece, piece.width / 2, piece.height / 2),
                    text: `The ${nameOf(piece)} blocks a window.`,
                });
                break;
            }
        }
    }

    return found;
}

/** A room's name dropped in another room's space while a space by it has none. */
function strayNames(rooms: RoomShape[]): Mistake[] {
    const nameless = rooms.filter((room) => !room.room && room.area > 1e4);

    if (!nameless.length) {
        return [];
    }

    const found: Mistake[] = [];

    for (const room of rooms) {
        for (const label of room.labels.slice(1)) {
            const at = {
                x: label.x + label.width / 2,
                y: label.y + label.height / 2,
            };
            const near = nameless.reduce((best, one) =>
                Math.hypot(one.label.x - at.x, one.label.y - at.y) <
                Math.hypot(best.label.x - at.x, best.label.y - at.y)
                    ? one
                    : best,
            );

            found.push({
                id: label.id,
                at,
                text: `${label.text || 'A room'} is in ${room.room?.text || 'another room'}'s space while one of ${(near.area / 1e4).toFixed(1)} m² has no name: drag it there.`,
            });
        }
    }

    return found;
}

/**
 * What is drawn wrong on one storey. `rooms` are the spaces its walls close
 * off, when worked out; the storeys above are read from `items` for where
 * its stairs arrive.
 */
export function findMistakes(
    items: PlanItem[],
    settings: PlanSettings,
    storeyId: string,
    rooms: RoomShape[] = [],
): Mistake[] {
    const pieces = piecesOn(items, storeyId);
    const storey = settings.storeys.find((one) => one.id === storeyId);
    const above = (stair: Stair) => {
        const higher = [...settings.storeys]
            .filter((one) => one.elevation > (storey?.elevation ?? 0))
            .sort((a, b) => a.elevation - b.elevation);
        const to = higher.find((one) => one.id === stair.plan.to) ?? higher[0];
        const there = to ? piecesOn(items, to.id) : null;

        return {
            walls: there?.walls ?? [],
            doors: there?.openings ?? [],
            stairs: there?.stairs ?? [],
        };
    };

    return [
        ...stacked(pieces.walls, pieces.openings),
        ...blocked(pieces.walls, pieces.openings, storey?.height ?? 280),
        ...stairsInTheWay(pieces.stairs, pieces.walls, pieces.furniture, above),
        ...furnitureInWalls(pieces.furniture, pieces.walls, rooms),
        ...facingWrong(
            pieces.furniture,
            pieces.walls,
            pieces.fences.map((fence) => fence.plan),
        ),
        ...furnitureOverlapping(pieces.furniture),
        ...furnitureInDoorways(pieces.furniture, pieces.openings, pieces.walls),
        ...strayNames(rooms),
    ];
}
