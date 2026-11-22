// A floor plan out to Sweet Home 3D, and a Sweet Home 3D home read in.
//
// A .sh3d file is a zip. Since version 5.3 Sweet Home 3D keeps the home in
// its `Home.xml` entry (as its SweetHome3D.dtd and HomeXMLHandler define it)
// and reads a zip that holds only that, so it can be written here without
// Java. Sweet Home 3D measures in centimetres with y down the screen, as the
// board does; its angles are radians, clockwise on screen. Each level is a
// storey at its elevation, its floor `floorThickness` thick under it and
// `height` from that floor to the ceiling; each wall a line from its start to
// its end, joined at its ends to the walls it says (wallAtStart, wallAtEnd);
// each room the polygon of its floor, its name where it says; each door or
// window a piece of furniture whose middle is in its wall, as deep as the
// wall; furniture by its middle, turned and lifted. Every piece needs a model
// to show in 3D, so the zip carries one plain box (box.obj) that each piece
// is stretched to its size. What Sweet Home 3D has no word for -- a door's
// style, a room's use and floor, which catalogue piece a thing is -- goes in
// `property` elements of Zyrenn's own (zyrenn.*), so the home comes back whole.
import { loadManifold } from '@/features/designs/engine/manifold';
import { zip } from '@/lib/zip';
import { pieceOf } from '../furniture';
import type { Polygon } from '../geometry';
import {
    cornersOf as cornersMeeting,
    inside,
    labelPoint,
    storeyShape,
} from '../geometry';
import type {
    DoorStyle,
    FurniturePart,
    OpeningPart,
    PlanItem,
    PlanSettings,
    RoomPart,
    StairPart,
    Storey,
    WallPart,
    WindowStyle,
} from '../model';
import {
    along,
    clampAt,
    piecesOn,
    pointAlong,
    project,
    settingsOf,
    wallHeight,
    wallLength,
} from '../model';
import type { Imported } from './common';
import {
    boxItem,
    finishOf,
    floorFor,
    idMaker,
    isDoorStyle,
    isWindowStyle,
    matchPiece,
    middleOf,
    openingItem,
    pieceLabel,
    roomItem,
    round,
    topLeftFrom,
    useOf,
    wallItem,
} from './common';
import { unzip } from './unzip';
import type { XmlElement } from './xml';
import { escapeXml, parseXml } from './xml';

/** How thick a level's floor is, as Sweet Home 3D starts one. */
const FLOOR = 12;

/** The one model every piece is drawn with: a unit box, which Sweet Home 3D stretches to the piece's size. */
export const BOX_OBJ = `# A unit box: Sweet Home 3D stretches it to each piece's width, depth and height
v -0.5 0 -0.5
v 0.5 0 -0.5
v 0.5 0 0.5
v -0.5 0 0.5
v -0.5 1 -0.5
v 0.5 1 -0.5
v 0.5 1 0.5
v -0.5 1 0.5
f 1 2 3 4
f 8 7 6 5
f 1 5 6 2
f 2 6 7 3
f 3 7 8 4
f 4 8 5 1
`;

const n = (value: number) => {
    const r = Math.round(value * 1000) / 1000;

    return String(Object.is(r, -0) ? 0 : r);
};

/** Degrees as the radians Sweet Home 3D keeps, written to a billionth so they come back exact. */
const radians = (degrees: number) =>
    String(Number(((degrees * Math.PI) / 180).toFixed(9)));
const degrees = (radians: number) => (radians * 180) / Math.PI;

/** An element as text: its attributes (those left out unwritten), its children inside. */
function element(
    name: string,
    attributes: Record<string, string | number | boolean | undefined | null>,
    children: string[] = [],
) {
    const said = Object.entries(attributes)
        .filter(
            ([, value]) =>
                value !== undefined && value !== null && value !== '',
        )
        .map(
            ([key, value]) =>
                ` ${key}="${escapeXml(typeof value === 'number' ? n(value) : String(value))}"`,
        )
        .join('');

    return children.length
        ? `<${name}${said}>\n${children.map((c) => `  ${c}`).join('\n')}\n</${name}>`
        : `<${name}${said}/>`;
}

const property = (
    name: string,
    value: string | number | boolean | undefined,
) =>
    value === undefined || value === ''
        ? []
        : [
              element('property', {
                  name: `zyrenn.${name}`,
                  value: String(value),
              }),
          ];

/** A colour as Sweet Home 3D keeps one: ARGB in hex. */
const argb = (colour: string | undefined) =>
    colour && /^#[0-9a-f]{6}$/i.test(colour)
        ? `FF${colour.slice(1).toUpperCase()}`
        : undefined;

/**
 * The plan as a Sweet Home 3D home: the .sh3d file's bytes (a zip of
 * Home.xml and the box every piece is drawn with). Async because the rooms'
 * floors come from the walls joined (geometry.ts, on Manifold).
 */
export async function exportSh3d(
    items: PlanItem[],
    saved: Partial<PlanSettings>,
    title: string,
): Promise<Uint8Array> {
    const xml = await homeXml(items, saved, title);
    const blob = await zip([
        {
            name: 'Home.xml',
            data: new Blob([xml], { type: 'application/xml' }),
        },
        { name: 'box.obj', data: new Blob([BOX_OBJ], { type: 'text/plain' }) },
    ]);

    return new Uint8Array(await blob.arrayBuffer());
}

/** The plan as Sweet Home 3D's Home.xml. */
export async function homeXml(
    items: PlanItem[],
    saved: Partial<PlanSettings>,
    title: string,
): Promise<string> {
    const settings = settingsOf(saved);
    const wasm = await loadManifold();
    const storeys = [...settings.storeys].sort(
        (p, q) => p.elevation - q.elevation,
    );
    const levelId = (storey: Storey) => `level-${storeys.indexOf(storey)}`;
    const levels: string[] = [];
    const pieces: string[] = [];
    const walls: string[] = [];
    const rooms: string[] = [];
    let next = 0;
    const id = (kind: string) => `${kind}-${++next}`;

    storeys.forEach((storey, i) =>
        levels.push(
            element('level', {
                id: levelId(storey),
                name: storey.name,
                elevation: storey.elevation,
                floorThickness: FLOOR,
                height: storey.height - FLOOR,
                elevationIndex: i,
            }),
        ),
    );

    for (const storey of storeys) {
        const level = levelId(storey);
        const on = piecesOn(items, storey.id);
        const shape = storeyShape(wasm, on);
        const wallIds = new Map(on.walls.map((wall) => [wall.id, id('wall')]));
        const joins = new Map<string, string>();

        // Two walls' ends at one corner are joined there; three or more Sweet Home 3D can't say
        for (const corner of cornersMeeting(on.walls)) {
            if (corner.ends.length === 2) {
                const [p, q] = corner.ends;
                joins.set(`${p.wall.id}:${p.end}`, wallIds.get(q.wall.id)!);
                joins.set(`${q.wall.id}:${q.end}`, wallIds.get(p.wall.id)!);
            }
        }

        for (const wall of on.walls) {
            walls.push(
                element(
                    'wall',
                    {
                        id: wallIds.get(wall.id),
                        level,
                        wallAtStart: joins.get(`${wall.id}:a`),
                        wallAtEnd: joins.get(`${wall.id}:b`),
                        xStart: wall.plan.a.x,
                        yStart: wall.plan.a.y,
                        xEnd: wall.plan.b.x,
                        yEnd: wall.plan.b.y,
                        height: wallHeight(wall.plan, storey),
                        thickness: wall.plan.thickness,
                        pattern: 'hatchUp',
                    },
                    [
                        ...property('exterior', wall.plan.exterior),
                        ...property('name', wall.text),
                    ],
                ),
            );
        }

        for (const opening of on.openings) {
            const wall = on.walls.find((w) => w.id === opening.plan.wall)!;
            const part = opening.plan;
            const at = clampAt(wall.plan, part.width, part.at);
            const middle = pointAlong(wall.plan, at);
            const d = along(wall.plan);
            // Its front (its own +y) faces the wall's right at the wall's own angle
            const angle =
                Math.atan2(d.y, d.x) + (part.side === 'left' ? Math.PI : 0);
            const door = opening.kind === 'door';
            pieces.push(
                element(
                    'doorOrWindow',
                    {
                        id: id('opening'),
                        level,
                        catalogId: `zyrenn#${opening.kind}`,
                        name: opening.text || (door ? 'Door' : 'Window'),
                        model: 'box.obj',
                        x: middle.x,
                        y: middle.y,
                        elevation: door ? 0 : part.sill,
                        angle: radians(
                            ((((angle * 180) / Math.PI) % 360) + 360) % 360,
                        ),
                        width: part.width,
                        depth: wall.plan.thickness,
                        height: part.height,
                        modelMirrored: part.hinge === 'b' ? 'true' : undefined,
                        wallThickness: 1,
                        wallDistance: 0,
                        boundToWall: 'true',
                    },
                    [
                        ...property('kind', opening.kind),
                        ...property('style', part.style),
                        ...property('hinge', part.hinge),
                        ...property('side', part.side),
                    ],
                ),
            );
        }

        for (const item of on.furniture) {
            const middle = middleOf(item);
            const piece = pieceOf(item.plan.piece);
            pieces.push(
                element(
                    'pieceOfFurniture',
                    {
                        id: id('piece'),
                        level,
                        catalogId: `zyrenn#${item.plan.piece}`,
                        name: item.text || piece?.label || 'Box',
                        model: 'box.obj',
                        x: middle.x,
                        y: middle.y,
                        elevation: item.plan.lift ?? 0,
                        angle: radians(item.rotation),
                        width: item.width,
                        depth: item.height,
                        height: item.plan.height,
                        color: argb(item.plan.colour ?? piece?.colour),
                    },
                    [
                        ...property('piece', item.plan.piece),
                        ...property('colour', item.plan.colour),
                    ],
                ),
            );
        }

        for (const stair of on.stairs) {
            const middle = middleOf(stair);
            const to =
                storeys.find((s) => s.id === stair.plan.to) ??
                storeys.find((s) => s.elevation > storey.elevation);
            const rise = to ? to.elevation - storey.elevation : storey.height;
            pieces.push(
                element(
                    'pieceOfFurniture',
                    {
                        id: id('stair'),
                        level,
                        catalogId: 'zyrenn#stair',
                        name: stair.text || 'Staircase',
                        model: 'box.obj',
                        x: middle.x,
                        y: middle.y,
                        angle: radians(stair.rotation),
                        width: stair.width,
                        depth: stair.height,
                        height: rise,
                        // The hole it needs in the floor above: its whole box
                        staircaseCutOutShape: 'M0,0 v1 h1 v-1 z',
                    },
                    [
                        ...property('kind', 'stair'),
                        ...property('risers', stair.plan.risers),
                        ...property(
                            'reverse',
                            stair.plan.reverse ? 'true' : undefined,
                        ),
                        ...property('to', stair.plan.to ? to?.name : undefined),
                    ],
                ),
            );
        }

        for (const room of on.rooms) {
            const found = shape.rooms.find((r) => r.room?.id === room.id);

            if (!found) {
                // A name with no closed space round it has no floor to give Sweet Home 3D
                continue;
            }

            const xs = found.outline.map((p) => p.x);
            const ys = found.outline.map((p) => p.y);
            const centre = {
                x: (Math.min(...xs) + Math.max(...xs)) / 2,
                y: (Math.min(...ys) + Math.max(...ys)) / 2,
            };
            const name = middleOf(room);
            const part = room.plan;
            rooms.push(
                element(
                    'room',
                    {
                        id: id('room'),
                        level,
                        name: room.text,
                        nameXOffset: name.x - centre.x,
                        nameYOffset: name.y - centre.y,
                        areaVisible: 'true',
                        areaXOffset: name.x - centre.x,
                        areaYOffset: name.y - centre.y + 30,
                    },
                    [
                        ...property('floor', part.floor),
                        ...property('use', part.use),
                        ...property('ceiling', part.ceiling),
                        ...property('walls', part.walls),
                        ...property('wallColour', part.wallColour),
                        ...found.outline.map((p) =>
                            element('point', { x: p.x, y: p.y }),
                        ),
                    ],
                ),
            );
        }
    }

    const compass = element('compass', {
        x: -100,
        y: 50,
        diameter: 100,
        northDirection: radians(settings.north),
        longitude: radians(settings.site.lng),
        latitude: radians(settings.site.lat),
    });

    return `<?xml version="1.0" encoding="UTF-8"?>
${element(
    'home',
    {
        version: 7200,
        name: title,
        wallHeight: storeys[0]?.height ?? 280,
        selectedLevel: storeys.length ? 'level-0' : undefined,
    },
    [compass, ...levels, ...pieces, ...walls, ...rooms],
)}
`;
}

// ------------------------------------------------------------------ Reading

const num = (el: XmlElement, name: string, fallback = 0) => {
    const value = Number(el.attributes[name]);

    return el.attributes[name] !== undefined && Number.isFinite(value)
        ? value
        : fallback;
};

/** An element's own zyrenn.* properties. */
const ours = (el: XmlElement) =>
    Object.fromEntries(
        el.children
            .filter(
                (c) =>
                    c.name === 'property' &&
                    c.attributes.name?.startsWith('zyrenn.'),
            )
            .map((c) => [
                c.attributes.name.slice('zyrenn.'.length),
                c.attributes.value ?? '',
            ]),
    ) as Record<string, string | undefined>;

/**
 * A Sweet Home 3D home read in: a .sh3d file's bytes (a zip holding
 * Home.xml), or a Home.xml's text. Its levels become storeys, walls walls,
 * rooms named spaces, doors and windows openings in the wall nearest each,
 * staircases stairs and the rest furniture -- each a catalogue piece when its
 * name says which, else a box its size.
 */
export async function importSh3d(
    input: Uint8Array | string,
): Promise<Imported> {
    let text: string;

    if (typeof input === 'string') {
        text = input;
    } else if (input[0] === 0x50 && input[1] === 0x4b) {
        const files = await unzip(input);
        const home = files.get('Home.xml');

        if (!home) {
            throw new Error(
                files.has('Home')
                    ? 'This home was saved by a Sweet Home 3D older than 5.3: open it there and save it again.'
                    : 'That .sh3d has no home in it.',
            );
        }

        text = new TextDecoder().decode(await home());
    } else {
        text = new TextDecoder().decode(input);
    }

    const home = parseXml(text);

    if (home.name !== 'home') {
        throw new Error('That isn’t a Sweet Home 3D home.');
    }

    const nextId = idMaker();
    const items: PlanItem[] = [];
    const of = (name: string) => home.children.filter((c) => c.name === name);

    // ------------------------------------------------------------- Levels
    const levels = of('level').sort(
        (p, q) =>
            num(p, 'elevation') - num(q, 'elevation') ||
            num(p, 'elevationIndex') - num(q, 'elevationIndex'),
    );
    const storeys: Storey[] = levels.map((level, i) => ({
        id: `storey${i + 1}`,
        name: level.attributes.name || `Level ${i + 1}`,
        elevation: round(num(level, 'elevation')),
        height: 0,
    }));
    storeys.forEach((storey, i) => {
        const nextLevel = storeys[i + 1];
        storey.height = round(
            nextLevel && nextLevel.elevation > storey.elevation
                ? nextLevel.elevation - storey.elevation
                : num(levels[i], 'height', 250) +
                      num(levels[i], 'floorThickness', FLOOR),
        );
    });

    if (!storeys.length) {
        storeys.push({
            id: 'storey1',
            name: 'Ground floor',
            elevation: 0,
            height: num(home, 'wallHeight', 250),
        });
    }

    const storeyOf = (el: XmlElement) => {
        const at = levels.findIndex(
            (level) => level.attributes.id === el.attributes.level,
        );

        return storeys[at < 0 ? 0 : at];
    };

    // -------------------------------------------------------------- Walls
    const walls: PlanItem<WallPart>[] = [];

    for (const el of of('wall')) {
        const storey = storeyOf(el);
        const extra = ours(el);
        const part: WallPart = {
            storey: storey.id,
            a: { x: round(num(el, 'xStart')), y: round(num(el, 'yStart')) },
            b: { x: round(num(el, 'xEnd')), y: round(num(el, 'yEnd')) },
            thickness: round(num(el, 'thickness', 10)),
        };
        const height = num(
            el,
            'height',
            num(home, 'wallHeight', storey.height),
        );
        const level = levels.find(
            (l) => l.attributes.id === el.attributes.level,
        );

        // As tall as its storey (floor to floor, or to the ceiling) says nothing
        if (
            Math.abs(height - storey.height) >= 0.5 &&
            !(level && Math.abs(height - num(level, 'height')) < 0.5)
        ) {
            part.height = round(height);
        }

        if (extra.exterior) {
            part.exterior = extra.exterior === 'true';
        }

        if (wallLength(part) >= 1) {
            const item = wallItem(nextId(), part, extra.name ?? '');
            walls.push(item);
            items.push(item);
        }
    }

    // ---------------------------------------------------------- Furniture
    const all: XmlElement[] = [];
    const flatten = (list: XmlElement[]) => {
        for (const el of list) {
            if (el.name === 'furnitureGroup') {
                flatten(
                    el.children.map((c) => ({
                        ...c,
                        attributes: {
                            level: el.attributes.level,
                            ...c.attributes,
                        },
                    })),
                );
            } else if (
                [
                    'pieceOfFurniture',
                    'doorOrWindow',
                    'light',
                    'shelfUnit',
                ].includes(el.name)
            ) {
                all.push(el);
            }
        }
    };
    flatten(home.children);

    for (const el of all) {
        const extra = ours(el);
        const storey = storeyOf(el);
        const name = el.attributes.name ?? '';
        const centre = { x: num(el, 'x'), y: num(el, 'y') };
        const width = num(el, 'width', 50);
        const depth = num(el, 'depth', 50);
        const height = num(el, 'height', 50);
        const angle = num(el, 'angle');
        const said = `${name} ${el.attributes.catalogId ?? ''}`.toLowerCase();

        if (
            el.name === 'doorOrWindow' ||
            el.attributes.doorOrWindow === 'true'
        ) {
            const elevation = num(el, 'elevation');
            const kind: 'door' | 'window' =
                extra.kind === 'door' || extra.kind === 'window'
                    ? extra.kind
                    : /window|fenster|หน้าต่าง/.test(said)
                      ? 'window'
                      : /door|tür|ประตู/.test(said)
                        ? 'door'
                        : elevation > 30
                          ? 'window'
                          : 'door';
            // On the wall its middle is nearest, along that wall's length
            const host = walls
                .filter((w) => w.plan!.storey === storey.id)
                .map((wall) => ({ wall, ...project(wall.plan!, centre) }))
                .filter(
                    ({ wall, at }) =>
                        at >= -1 && at <= wallLength(wall.plan!) + 1,
                )
                .sort((p, q) => Math.abs(p.off) - Math.abs(q.off))[0];

            if (
                !host ||
                Math.abs(host.off) > host.wall.plan!.thickness / 2 + 20
            ) {
                continue;
            }

            const d = along(host.wall.plan!);
            const facing = Math.cos(angle - Math.atan2(d.y, d.x));
            let style: DoorStyle | WindowStyle =
                kind === 'door'
                    ? /double.*slid|slid.*double/.test(said)
                        ? 'double-sliding'
                        : /slid/.test(said)
                          ? 'sliding'
                          : /fold/.test(said)
                            ? 'folding'
                            : /double/.test(said)
                              ? 'double'
                              : 'single'
                    : /slid/.test(said)
                      ? 'sliding'
                      : /fixed/.test(said)
                        ? 'fixed'
                        : /double/.test(said)
                          ? 'double-casement'
                          : 'casement';

            if (
                extra.style &&
                (kind === 'door'
                    ? isDoorStyle(extra.style)
                    : isWindowStyle(extra.style))
            ) {
                style = extra.style as DoorStyle | WindowStyle;
            }

            const part: OpeningPart = {
                storey: storey.id,
                wall: host.wall.id,
                at: round(host.at),
                width: round(width),
                height: round(height),
                sill: kind === 'door' ? 0 : round(elevation),
                style,
                hinge:
                    extra.hinge === 'a' || extra.hinge === 'b'
                        ? extra.hinge
                        : el.attributes.modelMirrored === 'true'
                          ? 'b'
                          : 'a',
                side:
                    extra.side === 'left' || extra.side === 'right'
                        ? extra.side
                        : facing >= 0
                          ? 'right'
                          : 'left',
            };
            const defaultName = kind === 'door' ? 'Door' : 'Window';
            items.push(
                openingItem(
                    nextId(),
                    kind,
                    host.wall.plan!,
                    part,
                    name && name !== defaultName ? name : '',
                ),
            );
            continue;
        }

        const turn = degrees(angle);
        const topLeft = topLeftFrom(centre, width, depth, turn);

        if (
            extra.kind === 'stair' ||
            el.attributes.staircaseCutOutShape ||
            /stair|treppe|บันได/.test(said)
        ) {
            const to = extra.to
                ? storeys.find((s) => s.name === extra.to)
                : undefined;
            const part: StairPart = { storey: storey.id };

            if (to) {
                part.to = to.id;
            }

            if (extra.risers && Number(extra.risers) > 0) {
                part.risers = Number(extra.risers);
            }

            if (extra.reverse === 'true') {
                part.reverse = true;
            }

            items.push(
                boxItem(
                    nextId(),
                    'stair',
                    topLeft,
                    width,
                    depth,
                    turn,
                    name && name !== 'Staircase' ? name : '',
                    part,
                ),
            );
            continue;
        }

        const piece =
            extra.piece && (pieceOf(extra.piece) || extra.piece === 'box')
                ? extra.piece
                : matchPiece(name);
        const part: FurniturePart = {
            storey: storey.id,
            piece,
            height: round(height),
        };
        const lift = num(el, 'elevation');

        if (lift > 0) {
            part.lift = round(lift);
        }

        if (extra.colour) {
            part.colour = extra.colour;
        }

        items.push(
            boxItem(
                nextId(),
                'furniture',
                topLeft,
                width,
                depth,
                turn,
                name && name !== pieceLabel(piece) ? name : '',
                part,
            ),
        );
    }

    // -------------------------------------------------------------- Rooms
    for (const el of of('room')) {
        const storey = storeyOf(el);
        const extra = ours(el);
        const polygon: Polygon = el.children
            .filter((c) => c.name === 'point')
            .map((c) => ({ x: num(c, 'x'), y: num(c, 'y') }));

        if (polygon.length < 3) {
            continue;
        }

        const xs = polygon.map((p) => p.x);
        const ys = polygon.map((p) => p.y);
        const named = {
            x: (Math.min(...xs) + Math.max(...xs)) / 2 + num(el, 'nameXOffset'),
            y: (Math.min(...ys) + Math.max(...ys)) / 2 + num(el, 'nameYOffset'),
        };
        const at = inside(named, polygon) ? named : labelPoint(polygon);
        const name = el.attributes.name ?? '';
        const use = useOf(extra.use, name);
        const part: RoomPart = {
            storey: storey.id,
            floor: finishOf(extra.floor) ?? floorFor(use),
        };

        if (use) {
            part.use = use;
        }

        if (extra.ceiling && Number(extra.ceiling) > 0) {
            part.ceiling = Number(extra.ceiling);
        }

        const wallsFinish = finishOf(extra.walls);

        if (wallsFinish) {
            part.walls = wallsFinish;
        }

        if (extra.wallColour) {
            part.wallColour = extra.wallColour;
        }

        items.push(roomItem(nextId(), at, name, part));
    }

    // ------------------------------------------------------- The settings
    const settings: Partial<PlanSettings> = { storeys };
    const compass = of('compass')[0];

    if (compass) {
        settings.north = round(
            ((degrees(num(compass, 'northDirection')) % 360) + 360) % 360,
            3,
        );

        if (
            compass.attributes.latitude !== undefined &&
            compass.attributes.longitude !== undefined
        ) {
            settings.site = {
                lat: round(degrees(num(compass, 'latitude')), 7),
                lng: round(degrees(num(compass, 'longitude')), 7),
            };
        }
    }

    return { settings, items };
}
