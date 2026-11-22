// How a sample house (samples.ts) or a house described by its rooms (MCP
// create-floor-plan's "house") is made into a plan's pieces (#140): rooms
// written on their walls' centre lines in metres, north up, made into walls
// where rooms meet (inside ones) or face out (outside ones), none where two
// rooms are said to be open to each other; doors and windows on the wall
// under their point, stairs turned the way they climb, furniture by its
// middle. The server's FromRooms does the same (shared cases in
// tests/fixtures/floorplan-descriptions.json).
import { pieceOf } from './furniture';
import type { PlanItem, PlanSettings, RoomUse, Storey } from './model';
import { DOOR, project, wallBox } from './model';
import type {
    DoorStyle,
    Finish,
    OpeningPart,
    WallPart,
    WindowStyle,
} from './model';

type Rect = [number, number, number, number];

type SampleRoom = {
    name: string;
    use: RoomUse;
    rect: Rect;
    floor?: Finish;
    outdoor?: 'balcony';
    /** No ceiling: open to the roof. */
    open?: boolean;
    /** No floor: open to the storey below. */
    void?: boolean;
};

type SampleOpening = {
    door?: boolean;
    /** On the wall here, its middle, in metres. */
    at: [number, number];
    width: number;
    height?: number;
    sill?: number;
    style?: DoorStyle | WindowStyle;
    /** The room a door swings into, by name. */
    into?: string;
};

type SampleStair = {
    rect: Rect;
    climbs: 'N' | 'S' | 'E' | 'W';
    risers?: number;
};

type SampleStorey = {
    storey: Storey;
    rooms: SampleRoom[];
    /** Where rooms meet with no wall between them. */
    open?: Rect[];
    openings: SampleOpening[];
    stairs?: SampleStair[];
    /** Columns cast in the wall under each point: so many, spaced evenly. */
    piers?: { at: [number, number]; count: number }[];
    furniture?: {
        piece: string;
        at: [number, number];
        turn?: 0 | 90 | 180 | 270;
        /** How tall, metres: a column as tall as its walls. */
        height?: number;
    }[];
};

export type Sample = {
    id: string;
    title: string;
    about: string;
    settings: Partial<PlanSettings>;
    storeys: SampleStorey[];
};

// ------------------------------------------------------------- Building
const cm = (m: number) => Math.round(m * 100);
/** A point in metres, north up, as a board point: centimetres, y down. */
const at = (x: number, y: number) => ({ x: cm(x), y: 0 - cm(y) });

const EXTERIOR = 20;
const INTERIOR = 10;

/**
 * The walls the rooms of a storey make: each edge where only one room is, an
 * outside wall; where two meet, an inside one; where they are open to each
 * other, none. A balcony has a railing where it doesn't meet the house.
 */
function wallsOf(
    rooms: SampleRoom[],
    open: Rect[],
): {
    a: [number, number];
    b: [number, number];
    thickness: number;
    exterior: boolean;
    height?: number;
}[] {
    type Edge = {
        axis: 'x' | 'y';
        at: number;
        from: number;
        to: number;
        room: SampleRoom;
    };
    const edges: Edge[] = [];

    for (const room of rooms) {
        const [x1, y1, x2, y2] = room.rect;
        edges.push(
            { axis: 'y', at: y1, from: x1, to: x2, room },
            { axis: 'y', at: y2, from: x1, to: x2, room },
            { axis: 'x', at: x1, from: y1, to: y2, room },
            { axis: 'x', at: x2, from: y1, to: y2, room },
        );
    }

    const near = (m: number, n: number) => Math.abs(m - n) < 0.001;
    const lines = new Map<string, Edge[]>();

    for (const edge of edges) {
        const key = `${edge.axis}:${edge.at.toFixed(3)}`;
        lines.set(key, [...(lines.get(key) ?? []), edge]);
    }

    const walls: ReturnType<typeof wallsOf> = [];

    for (const line of lines.values()) {
        const { axis, at: c } = line[0];
        const cuts = [
            ...new Set(line.flatMap((edge) => [edge.from, edge.to])),
        ].sort((m, n) => m - n);
        // (a cast: the closure below changes it, which narrowing doesn't see)
        let run = null as { from: number; to: number; kind: string } | null;
        const flush = () => {
            if (!run) {
                return;
            }

            const [kind, height] = run.kind.split('|');
            const a: [number, number] =
                axis === 'y' ? [run.from, c] : [c, run.from];
            const b: [number, number] =
                axis === 'y' ? [run.to, c] : [c, run.to];
            walls.push({
                a,
                b,
                thickness: kind === 'out' ? EXTERIOR : INTERIOR,
                exterior: kind === 'out',
                ...(height ? { height: Number(height) } : {}),
            });
            run = null;
        };

        for (let i = 0; i + 1 < cuts.length; i++) {
            const from = cuts[i];
            const to = cuts[i + 1];
            const middle = (from + to) / 2;
            const by = line.filter(
                (edge) => edge.from <= middle && edge.to >= middle,
            );
            const indoor = by.filter((edge) => !edge.room.outdoor);
            const isOpen = open.some(([x1, y1, x2, y2]) =>
                axis === 'y'
                    ? near(y1, c) &&
                      near(y2, c) &&
                      Math.min(x1, x2) <= middle &&
                      Math.max(x1, x2) >= middle
                    : near(x1, c) &&
                      near(x2, c) &&
                      Math.min(y1, y2) <= middle &&
                      Math.max(y1, y2) >= middle,
            );
            // An outside wall, an inside one, a balcony's railing, or nothing
            const kind = isOpen
                ? null
                : indoor.length === 1
                  ? 'out'
                  : indoor.length >= 2
                    ? 'in'
                    : by.length === 1
                      ? 'in|110'
                      : null;

            if (run && (kind !== run.kind || !near(run.to, from))) {
                flush();
            }

            if (kind) {
                run = run ? { ...run, to } : { from, to, kind };
            }
        }

        flush();
    }

    return walls;
}

/**
 * A house as an MCP client describes one (create-floor-plan's "house"): its
 * storeys' rooms, doors and windows apart, heights in metres. Made into a
 * sample, it is built the same way, as the server's FromRooms builds it.
 */
export type HouseDescription = {
    roof?: PlanSettings['roof'];
    north?: number;
    site?: PlanSettings['site'];
    storeys: {
        id?: string;
        name?: string;
        height?: number;
        elevation?: number;
        rooms: SampleRoom[];
        open?: Rect[];
        doors?: Omit<SampleOpening, 'door'>[];
        windows?: Omit<SampleOpening, 'door' | 'into'>[];
        stairs?: SampleStair[];
        piers?: SampleStorey['piers'];
        furniture?: SampleStorey['furniture'];
    }[];
};

export function fromDescription(
    house: HouseDescription,
    title = 'House',
): Sample {
    let elevation = 0;

    return {
        id: 'described',
        title,
        about: '',
        settings: {
            ...(house.roof ? { roof: house.roof } : {}),
            ...(house.north !== undefined ? { north: house.north } : {}),
            ...(house.site ? { site: house.site } : {}),
        },
        storeys: house.storeys.map((one, index) => {
            const height = Math.round((one.height ?? 3) * 100);
            const storey: Storey = {
                id: one.id ?? (index === 0 ? 'ground' : `floor${index + 1}`),
                name:
                    one.name ??
                    (index === 0 ? 'Ground floor' : `Floor ${index + 1}`),
                elevation:
                    one.elevation !== undefined
                        ? one.elevation * 100
                        : elevation,
                height,
            };
            elevation = storey.elevation + height;

            return {
                storey,
                rooms: one.rooms,
                open: one.open,
                openings: [
                    ...(one.doors ?? []).map((door) => ({
                        ...door,
                        door: true,
                    })),
                    ...(one.windows ?? []),
                ],
                stairs: one.stairs,
                piers: one.piers,
                furniture: one.furniture,
            };
        }),
    };
}

/** A sample's storeys made into a plan's settings and pieces. */
export function sampleItems(sample: Sample): {
    settings: Partial<PlanSettings>;
    items: PlanItem[];
} {
    const items: PlanItem[] = [];
    let next = 0;
    const id = (prefix: string) => `${prefix}${++next}`;
    const storeys = sample.storeys.map((one) => one.storey);

    for (const {
        storey,
        rooms,
        open = [],
        openings,
        stairs = [],
        piers = [],
        furniture = [],
    } of sample.storeys) {
        const walls: (PlanItem<WallPart> & { plan: WallPart })[] = wallsOf(
            rooms,
            open,
        ).map((wall) => {
            const plan: WallPart = {
                storey: storey.id,
                a: at(...wall.a),
                b: at(...wall.b),
                thickness: wall.thickness,
                ...(wall.exterior ? { exterior: true } : {}),
                ...(wall.height ? { height: wall.height } : {}),
            };

            return {
                id: id('w'),
                kind: 'wall',
                ...wallBox(plan),
                rotation: 0,
                text: '',
                plan,
            };
        });
        items.push(...walls);

        for (const pier of piers) {
            const point = at(...pier.at);

            for (const wall of walls) {
                const placed = project(wall.plan, point);

                if (
                    Math.abs(placed.off) < 2 &&
                    placed.at > 0 &&
                    placed.at <
                        Math.hypot(
                            wall.plan.b.x - wall.plan.a.x,
                            wall.plan.b.y - wall.plan.a.y,
                        )
                ) {
                    wall.plan = { ...wall.plan, piers: pier.count };
                }
            }
        }

        for (const room of rooms) {
            const [x1, y1, x2, y2] = room.rect;
            const middle = at((x1 + x2) / 2, (y1 + y2) / 2);
            items.push({
                id: id('r'),
                kind: 'room',
                x: middle.x - 100,
                y: middle.y - 30,
                width: 200,
                height: 60,
                rotation: 0,
                text: room.name,
                plan: {
                    storey: storey.id,
                    floor: room.floor ?? 'tile',
                    use: room.use,
                    ...(room.open ? { open: true } : {}),
                    ...(room.void ? { void: true } : {}),
                },
            });
        }

        for (const opening of openings) {
            const point = at(...opening.at);
            const wall = walls
                .map((one) => ({ one, ...project(one.plan, point) }))
                .filter(
                    ({ one, at: along, off }) =>
                        Math.abs(off) < 2 &&
                        along > 0 &&
                        along <
                            Math.hypot(
                                one.plan.b.x - one.plan.a.x,
                                one.plan.b.y - one.plan.a.y,
                            ),
                )
                .sort((m, n) => Math.abs(m.off) - Math.abs(n.off))[0];

            if (!wall) {
                continue;
            }

            // A door swings into the room it is said to; facing it from its wall
            const into = rooms.find((room) => room.name === opening.into);
            let side: OpeningPart['side'] = 'left';

            if (into) {
                const [x1, y1, x2, y2] = into.rect;
                const toward = project(
                    wall.one.plan,
                    at((x1 + x2) / 2, (y1 + y2) / 2),
                );
                side = toward.off > 0 ? 'left' : 'right';
            }

            const door = !!opening.door;
            const width = cm(opening.width);
            const sill = door ? 0 : cm(opening.sill ?? 0.9);
            const plan: OpeningPart = {
                storey: storey.id,
                wall: wall.one.id,
                at: wall.at,
                width,
                height: opening.height
                    ? cm(opening.height)
                    : door
                      ? DOOR.height + 5
                      : 210 - sill,
                sill,
                style: opening.style ?? (door ? 'single' : 'sliding'),
                hinge: 'a',
                side,
            };
            items.push({
                id: id(door ? 'd' : 'n'),
                kind: door ? 'door' : 'window',
                x: point.x,
                y: point.y,
                width: 1,
                height: 1,
                rotation: 0,
                text: '',
                plan,
            });
        }

        for (const stair of stairs) {
            const [x1, y1, x2, y2] = stair.rect;
            const length = cm(
                stair.climbs === 'N' || stair.climbs === 'S'
                    ? y2 - y1
                    : x2 - x1,
            );
            const across = cm(
                stair.climbs === 'N' || stair.climbs === 'S'
                    ? x2 - x1
                    : y2 - y1,
            );
            // The box climbs along its width: turned so it climbs the way said
            const placed = {
                N: { origin: at(x1, y1), rotation: -90 },
                S: { origin: at(x2, y2), rotation: 90 },
                E: { origin: at(x1, y2), rotation: 0 },
                W: { origin: at(x2, y1), rotation: 180 },
            }[stair.climbs];
            const above = storeys
                .filter((one) => one.elevation > storey.elevation)
                .sort((m, n) => m.elevation - n.elevation)[0];
            items.push({
                id: id('s'),
                kind: 'stair',
                x: placed.origin.x,
                y: placed.origin.y,
                width: length,
                height: across,
                rotation: placed.rotation,
                text: '',
                plan: {
                    storey: storey.id,
                    ...(above ? { to: above.id } : {}),
                    ...(stair.risers ? { risers: stair.risers } : {}),
                },
            });
        }

        for (const one of furniture) {
            const piece = pieceOf(one.piece);

            if (!piece) {
                continue;
            }

            const turn = one.turn ?? 0;
            const radians = (turn * Math.PI) / 180;
            const centre = at(...one.at);
            // The item turns about its corner: put the corner where its middle comes out right
            const half = { x: piece.width / 2, y: piece.depth / 2 };
            const offset = {
                x: half.x * Math.cos(radians) - half.y * Math.sin(radians),
                y: half.x * Math.sin(radians) + half.y * Math.cos(radians),
            };
            items.push({
                id: id('f'),
                kind: 'furniture',
                x: Math.round(centre.x - offset.x),
                y: Math.round(centre.y - offset.y),
                width: piece.width,
                height: piece.depth,
                rotation: turn,
                text: '',
                plan: {
                    storey: storey.id,
                    piece: piece.id,
                    height: one.height
                        ? Math.round(one.height * 100)
                        : piece.height,
                    ...(piece.lift ? { lift: piece.lift } : {}),
                },
            });
        }
    }

    return {
        settings: {
            ...sample.settings,
            storeys,
            exterior: EXTERIOR,
            interior: INTERIOR,
        },
        items,
    };
}
