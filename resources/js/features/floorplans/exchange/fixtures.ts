// One small house every exchange test sends out and reads back: two storeys
// of 8 × 6 m on their walls' centre lines. Downstairs a living room and a
// bedroom either side of a wall that stops on the outside walls in a T at
// both ends, a front door (single leaf) and a sliding door between them, two
// windows, a straight stair up and three pieces of furniture; upstairs a
// study with one window, a desk and one wall lower than the storey.
import type {
    FurniturePart,
    OpeningPart,
    PlanItem,
    PlanSettings,
    Point,
    RoomPart,
    StairPart,
    WallPart,
} from '../model';
import { PLAN_DEFAULTS, pointAlong } from '../model';
import type { Imported } from './common';
import { boxItem, middleOf, openingItem, roomItem, wallItem } from './common';

export const SAMPLE_TITLE = 'Sample house';

export const SAMPLE_SETTINGS: PlanSettings = {
    ...PLAN_DEFAULTS,
    storeys: [
        { id: 'ground', name: 'Ground floor', elevation: 0, height: 280 },
        { id: 'first', name: 'First floor', elevation: 280, height: 270 },
    ],
    exterior: 20,
    interior: 10,
    roof: {
        kind: 'gable',
        pitch: 30,
        overhang: 60,
        finish: 'tile',
        along: 'x',
    },
    north: 15,
    site: { lat: 13.7563, lng: 100.5018 },
};

const walls: PlanItem<WallPart>[] = [];

const wall = (
    id: string,
    storey: string,
    a: Point,
    b: Point,
    extra: Partial<WallPart> = {},
) => {
    const item = wallItem(id, {
        storey,
        a,
        b,
        thickness: 20,
        exterior: true,
        ...extra,
    });
    walls.push(item);

    return item;
};

/** Four outside walls round the house, a → b clockwise on screen. */
const box = (
    storey: string,
    prefix: string,
    heights: (number | undefined)[] = [],
) => [
    wall(
        `${prefix}1`,
        storey,
        { x: 0, y: 0 },
        { x: 800, y: 0 },
        { height: heights[0] },
    ),
    wall(
        `${prefix}2`,
        storey,
        { x: 800, y: 0 },
        { x: 800, y: 600 },
        { height: heights[1] },
    ),
    wall(
        `${prefix}3`,
        storey,
        { x: 800, y: 600 },
        { x: 0, y: 600 },
        { height: heights[2] },
    ),
    wall(
        `${prefix}4`,
        storey,
        { x: 0, y: 600 },
        { x: 0, y: 0 },
        { height: heights[3] },
    ),
];

box('ground', 'gw');
// Splitting the ground floor: a T into the top and the bottom wall
wall(
    'gw5',
    'ground',
    { x: 500, y: 0 },
    { x: 500, y: 600 },
    { thickness: 10, exterior: false },
);
box('first', 'fw', [undefined, 250]);

// Left-out heights are the storey's: drop them so a round trip compares whole
for (const item of walls) {
    if (item.plan!.height === undefined) {
        delete item.plan!.height;
    }
}

const wallOf = (id: string) => walls.find((w) => w.id === id)!.plan!;

const opening = (
    id: string,
    kind: 'door' | 'window',
    wallId: string,
    part: Omit<OpeningPart, 'wall' | 'storey'>,
    text = '',
) => {
    const host = wallOf(wallId);

    return openingItem(
        id,
        kind,
        host,
        { ...part, wall: wallId, storey: host.storey },
        text,
    );
};

const room = (
    id: string,
    storey: string,
    at: Point,
    text: string,
    part: Omit<RoomPart, 'storey'>,
) => roomItem(id, at, text, { ...part, storey });

const furniture = (
    id: string,
    storey: string,
    piece: string,
    at: Point,
    size: [number, number],
    rotation: number,
    height: number,
    text = '',
) =>
    boxItem<FurniturePart>(
        id,
        'furniture',
        at,
        size[0],
        size[1],
        rotation,
        text,
        {
            storey,
            piece,
            height,
        },
    );

export const SAMPLE_ITEMS: PlanItem[] = [
    ...walls,
    room('gr1', 'ground', { x: 250, y: 300 }, 'Living room', {
        floor: 'tile',
        use: 'living',
    }),
    room('gr2', 'ground', { x: 650, y: 300 }, 'Bedroom', {
        floor: 'wood',
        use: 'bedroom',
        ceiling: 260,
    }),
    room('fr1', 'first', { x: 400, y: 300 }, 'Study', {
        floor: 'wood',
        use: 'office',
    }),
    opening(
        'gd1',
        'door',
        'gw3',
        {
            at: 550,
            width: 90,
            height: 210,
            sill: 0,
            style: 'single',
            hinge: 'a',
            side: 'right',
        },
        'Front door',
    ),
    opening('gd2', 'door', 'gw5', {
        at: 150,
        width: 80,
        height: 200,
        sill: 0,
        style: 'sliding',
        hinge: 'a',
        side: 'left',
    }),
    opening('gn1', 'window', 'gw1', {
        at: 250,
        width: 150,
        height: 120,
        sill: 90,
        style: 'casement',
        hinge: 'a',
        side: 'left',
    }),
    opening('gn2', 'window', 'gw2', {
        at: 300,
        width: 120,
        height: 120,
        sill: 90,
        style: 'double-casement',
        hinge: 'b',
        side: 'right',
    }),
    opening('fn1', 'window', 'fw1', {
        at: 400,
        width: 100,
        height: 100,
        sill: 100,
        style: 'sliding',
        hinge: 'a',
        side: 'left',
    }),
    // Up the living room's left side, climbing down the screen
    boxItem<StairPart>('gs1', 'stair', { x: 120, y: 100 }, 300, 90, 90, '', {
        storey: 'ground',
        to: 'first',
    }),
    furniture('gf1', 'ground', 'sofa-3', { x: 200, y: 480 }, [210, 90], 0, 85),
    furniture(
        'gf2',
        'ground',
        'dining-4',
        { x: 380, y: 120 },
        [140, 80],
        90,
        75,
    ),
    furniture(
        'gf3',
        'ground',
        'bed-queen',
        { x: 580, y: 40 },
        [152, 198],
        0,
        50,
    ),
    furniture(
        'ff1',
        'first',
        'desk',
        { x: 300, y: 200 },
        [140, 70],
        180,
        75,
        'Writing desk',
    ),
];

/** Where a sample opening's middle is on the board. */
export const openingMiddle = (item: PlanItem<OpeningPart>): Point =>
    pointAlong(wallOf(item.plan!.wall), item.plan!.at);

/** An object as text with its keys in order and nothing left undefined, to compare. */
const canon = (value: object): string =>
    JSON.stringify(
        Object.fromEntries(
            Object.entries(value)
                .filter(([, v]) => v !== undefined)
                .sort(([p], [q]) => p.localeCompare(q)),
        ),
    );

/**
 * How a plan read back differs from the one sent out, each difference said
 * in words (none: the same plan). Storeys are matched by their order up the
 * house, walls by their ends, openings by their wall, rooms by name, stairs
 * and furniture by their middles; lengths agree within `within` board units.
 */
export function planDifferences(
    sent: { settings: PlanSettings; items: PlanItem[] },
    back: Imported,
    within = 1,
): string[] {
    const out: string[] = [];
    const near = (p: number | undefined, q: number | undefined) =>
        p === undefined || q === undefined
            ? p === q
            : Math.abs(p - q) <= within;
    const sentStoreys = [...sent.settings.storeys].sort(
        (p, q) => p.elevation - q.elevation,
    );
    const backStoreys = [...(back.settings.storeys ?? [])].sort(
        (p, q) => p.elevation - q.elevation,
    );
    const storeyOf = new Map(
        sentStoreys.map((s, i) => [s.id, backStoreys[i]?.id]),
    );
    const plan = <P>(item: PlanItem) => item.plan as P;
    const say = (what: string, ok: boolean) => !ok && out.push(what);

    say(
        `storeys: ${backStoreys.length} back for ${sentStoreys.length}`,
        backStoreys.length === sentStoreys.length,
    );
    sentStoreys.forEach((s, i) => {
        const b = backStoreys[i];
        say(
            `storey ${s.name}: ${JSON.stringify(b)}`,
            !!b &&
                b.name === s.name &&
                near(b.elevation, s.elevation) &&
                near(b.height, s.height),
        );
    });

    const backOf = (kind: string) =>
        back.items.filter((item) => item.kind === kind);
    const wallIds = new Map<string, string>();

    for (const wall of sent.items.filter((i) => i.kind === 'wall')) {
        const w = plan<WallPart>(wall);
        const found = backOf('wall').find((item) => {
            const b = plan<WallPart>(item);

            return (
                b.storey === storeyOf.get(w.storey) &&
                near(b.a.x, w.a.x) &&
                near(b.a.y, w.a.y) &&
                near(b.b.x, w.b.x) &&
                near(b.b.y, w.b.y)
            );
        });

        if (!found) {
            out.push(`wall ${wall.id}: not back`);
            continue;
        }

        const b = plan<WallPart>(found);
        wallIds.set(wall.id, found.id);
        say(
            `wall ${wall.id} thickness ${b.thickness}`,
            near(b.thickness, w.thickness),
        );
        say(`wall ${wall.id} height ${b.height}`, near(b.height, w.height));
        say(
            `wall ${wall.id} exterior ${b.exterior}`,
            !!b.exterior === !!w.exterior,
        );
        say(
            `wall ${wall.id} box`,
            near(found.x, wall.x) &&
                near(found.y, wall.y) &&
                near(found.width, wall.width),
        );
    }

    for (const opening of sent.items.filter(
        (i) => i.kind === 'door' || i.kind === 'window',
    )) {
        const o = plan<OpeningPart>(opening);
        const found = backOf(opening.kind).find(
            (item) => plan<OpeningPart>(item).wall === wallIds.get(o.wall),
        );

        if (!found) {
            out.push(`${opening.kind} ${opening.id}: not back`);
            continue;
        }

        const b = plan<OpeningPart>(found);
        for (const key of ['at', 'width', 'height', 'sill'] as const) {
            say(
                `${opening.id} ${key} ${b[key]} for ${o[key]}`,
                near(b[key], o[key]),
            );
        }

        for (const key of ['style', 'hinge', 'side'] as const) {
            say(
                `${opening.id} ${key} ${b[key]} for ${o[key]}`,
                b[key] === o[key],
            );
        }

        say(`${opening.id} text "${found.text}"`, found.text === opening.text);
    }

    for (const room of sent.items.filter((i) => i.kind === 'room')) {
        const found = backOf('room').find((item) => item.text === room.text);

        if (!found) {
            out.push(`room ${room.text}: not back`);
            continue;
        }

        const p = middleOf(room);
        const q = middleOf(found);
        const { storey, ...part } = plan<RoomPart>(room);
        const { storey: backStorey, ...backPart } = plan<RoomPart>(found);
        say(
            `room ${room.text} at ${q.x}, ${q.y}`,
            near(p.x, q.x) && near(p.y, q.y),
        );
        say(`room ${room.text} storey`, storeyOf.get(storey) === backStorey);
        say(
            `room ${room.text} ${canon(backPart)} for ${canon(part)}`,
            canon(backPart) === canon(part),
        );
    }

    for (const kind of ['stair', 'furniture']) {
        for (const item of sent.items.filter((i) => i.kind === kind)) {
            const p = middleOf(item);
            const found = backOf(kind).find((b) => {
                const q = middleOf(b);

                return near(p.x, q.x) && near(p.y, q.y);
            });

            if (!found) {
                out.push(`${kind} ${item.id}: not back near ${p.x}, ${p.y}`);
                continue;
            }

            say(
                `${item.id} box ${found.x} ${found.y} ${found.width} ${found.height} ${found.rotation}`,
                near(found.x, item.x) &&
                    near(found.y, item.y) &&
                    near(found.width, item.width) &&
                    near(found.height, item.height) &&
                    Math.abs(
                        ((found.rotation - item.rotation + 540) % 360) - 180,
                    ) < 0.01,
            );
            say(`${item.id} text "${found.text}"`, found.text === item.text);
            const { storey, to, ...part } = plan<FurniturePart & StairPart>(
                item,
            );
            const {
                storey: s2,
                to: t2,
                ...backPart
            } = plan<FurniturePart & StairPart>(found);
            say(`${item.id} storey`, storeyOf.get(storey) === s2);
            say(
                `${item.id} to ${t2}`,
                (to === undefined ? undefined : storeyOf.get(to)) === t2,
            );
            say(
                `${item.id} ${canon(backPart)} for ${canon(part)}`,
                canon(backPart) === canon(part),
            );
        }
    }

    for (const kind of [
        'wall',
        'door',
        'window',
        'room',
        'stair',
        'furniture',
    ]) {
        const count = sent.items.filter((i) => i.kind === kind).length;
        say(
            `${kind}: ${backOf(kind).length} back for ${count}`,
            backOf(kind).length === count,
        );
    }

    return out;
}
