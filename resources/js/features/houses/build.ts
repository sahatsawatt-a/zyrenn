// A house in 3D, raised from its floor plan (#140): each storey's walls
// stood up to their height with their doors' and windows' openings cut
// through (Manifold, from the outlines floorplans/geometry draws), the doors
// and windows fitted in them, floors and ceilings in each room, a concrete
// slab under it all, stairs up to the storey above with a hole in its floor,
// the furniture, and a roof over the top -- hipped, gabled, a lean-to or
// flat -- on a lawn.
//
// The plan is in centimetres with y down the screen; the 3D is in metres with
// y up (glTF's way): three's x is the plan's x, its z the plan's y, its y the
// height above the ground floor's finished floor. "Plan metres" below are the
// plan's x and y in metres: three's x and z.
//
// Everything is named as it goes out in a glTF -- "Ground floor / Wall w12"
// -- with its IFC class, its item's id and its storey in userData; ceilings
// are marked `ceiling` and roofs `roof`, so a view can take them off.
import type { ManifoldToplevel } from 'manifold-3d/manifold';
import {
    Box3,
    BoxGeometry,
    BufferAttribute,
    BufferGeometry,
    CylinderGeometry,
    Group,
    Mesh,
    PlaneGeometry,
} from 'three';
import type { Material, Object3D } from 'three';
import { pieceOf } from '@/features/floorplans/furniture';
import {
    area as polygonArea,
    inside,
    insideOf,
    openingBox,
    piersOf,
    storeyShape,
    wallsTop,
} from '@/features/floorplans/geometry';
import type { Polygon } from '@/features/floorplans/geometry';
import {
    along,
    ceilingKindOf,
    clampAt,
    leftOf,
    piecesOn,
    pointAlong,
    settingsOf,
    wallLength,
} from '@/features/floorplans/model';
import type {
    Opening,
    PlanItem,
    PlanSettings,
    Point,
    RoofKind,
    Stair,
    Storey,
    Wall,
} from '@/features/floorplans/model';
import { furnitureModel, Parts } from './furniture3d';
import { HouseMaterials, metreUv } from './materials';

type Solid = InstanceType<ManifoldToplevel['Manifold']>;
type Section = InstanceType<ManifoldToplevel['CrossSection']>;

/** The floor's finish, under which the walls start, board units (cm). */
export const FINISH = 2;
/** The concrete slab under a storey's floors, board units. */
export const SLAB = 15;
/** A room's own ceiling, built inside a taller hall: its lid, board units. */
const LID = 10;
/** A pitched roof's covering, measured straight up, board units. */
export const ROOF_THICKNESS = 12;
/** A flat roof's slab, and its parapet's height and thickness, board units. */
const FLAT_SLAB = 20;
const PARAPET = 30;
const PARAPET_THICK = 15;

const RAD = Math.PI / 180;
const M = 0.01;

/** A wall's edge the walker can't pass, plan metres. */
export type Segment = [Point, Point];

export type HouseStorey = {
    id: string;
    name: string;
    /** Its finished floor, metres up. */
    floorY: number;
    /** Floor to floor, metres. */
    height: number;
    /** Where its walls stop, metres up. */
    top: number;
    /** Its walls' outer edges, plan metres. */
    footprint: Polygon[];
    group: Group;
};

export type HouseDoor = {
    id: string;
    storey: string;
    /** The middle of its opening, plan metres. */
    centre: Point;
    /** How far open it is now, 0 shut to 1 open. */
    amount: number;
    /** Swings its leaves (or slides its panels) so far open. */
    open(amount: number): void;
    /** Open in the day, shut at night: a shop's shutter. */
    dayOpen?: boolean;
};

/** Rooms lit by downlights in a plasterboard ceiling of their own. */
const DOWNLIT = new Set(['office', 'toilet', 'bathroom', 'kitchen']);

export type HouseStair = {
    id: string;
    storey: string;
    /** The storey it arrives at; null when there is none above. */
    to: string | null;
    /** Its footprint, plan metres. */
    polygon: Polygon;
    /** Its foot's corner, from which it climbs along `axis` and spreads along `side`. */
    start: Point;
    axis: Point;
    side: Point;
    length: number;
    breadth: number;
    /** The floor it leaves and the one it reaches, metres up. */
    fromY: number;
    toY: number;
    risers: number;
};

export type HouseRoom = {
    /** The room item naming it; null for a space no item names. */
    id: string | null;
    storey: string;
    name: string;
    /** Its floor between the walls' faces, plan metres. */
    polygon: Polygon;
    /** Where its name is written: inside it. */
    centre: Point;
    /** Square metres. */
    area: number;
    floorY: number;
    ceilingY: number;
};

export type HouseModel = {
    /** The house: a group per storey, each with its walls, floors, ceilings, fittings, stairs, furniture and roof. */
    group: Group;
    /** The lawn round it (not part of the house when it goes out). */
    site: Mesh;
    /** Lowest first. */
    storeys: HouseStorey[];
    doors: HouseDoor[];
    stairs: HouseStair[];
    rooms: HouseRoom[];
    /** The lawn's height, metres. */
    groundY: number;
    /** What the walker bumps into on a storey: walls (with their doorways open) and stairs' sides. */
    colliders(storey: string): Segment[];
    /** The house, lawn left out. */
    bounds: Box3;
    /** Lets go of its geometry (and its materials, if it made its own). */
    dispose(): void;
};

export type HouseOptions = {
    /** Materials to share with earlier builds; left out, the house makes and lets go of its own. */
    materials?: HouseMaterials;
};

// ------------------------------------------------------------- Plain geometry

const toPlanMetres = (polygon: Polygon): Polygon =>
    polygon.map((p) => ({ x: p.x * M, y: p.y * M }));

/** An item's box corners on the plan, turned about its x, y as the board turns it. */
export function boxCorners(
    item: Pick<PlanItem, 'x' | 'y' | 'width' | 'height' | 'rotation'>,
): Polygon {
    const r = (item.rotation || 0) * RAD;
    const c = Math.cos(r);
    const s = Math.sin(r);
    const corner = (u: number, v: number): Point => ({
        x: item.x + u * c - v * s,
        y: item.y + u * s + v * c,
    });

    return [
        corner(0, 0),
        corner(item.width, 0),
        corner(item.width, item.height),
        corner(0, item.height),
    ];
}

/**
 * A solid's triangles as three's coordinates in metres, each with its own
 * three corners: Manifold's z (up) becomes three's y, its y three's z -- a
 * mirror, so each triangle's corners are taken the other way round to keep
 * its face outward.
 */
function soup(solid: Solid): Float32Array {
    const mesh = solid.getMesh();
    const n = mesh.numProp;
    const v = mesh.vertProperties;
    const t = mesh.triVerts;
    const out = new Float32Array(t.length * 3);

    for (let i = 0; i < t.length; i += 3) {
        const corners = [t[i], t[i + 2], t[i + 1]];

        for (let k = 0; k < 3; k++) {
            const at = corners[k] * n;
            const o = (i + k) * 3;
            out[o] = v[at] * M;
            out[o + 1] = v[at + 2] * M;
            out[o + 2] = v[at + 1] * M;
        }
    }

    return out;
}

/** A triangle's middle and its face's normal, three's coordinates. */
function faceOf(positions: Float32Array, tri: number) {
    const o = tri * 9;
    const ax = positions[o];
    const ay = positions[o + 1];
    const az = positions[o + 2];
    const ux = positions[o + 3] - ax;
    const uy = positions[o + 4] - ay;
    const uz = positions[o + 5] - az;
    const vx = positions[o + 6] - ax;
    const vy = positions[o + 7] - ay;
    const vz = positions[o + 8] - az;
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const twice = Math.hypot(nx, ny, nz);

    if (twice > 0) {
        nx /= twice;
        ny /= twice;
        nz /= twice;
    }

    return {
        x: (ax * 3 + ux + vx) / 3,
        y: (ay * 3 + uy + vy) / 3,
        z: (az * 3 + uz + vz) / 3,
        nx,
        ny,
        nz,
        area: twice / 2,
    };
}

/**
 * Some of a soup's triangles as a geometry, a group of them per material,
 * with texture coordinates in metres.
 */
function assemble(
    positions: Float32Array,
    byMaterial: Map<Material, number[]>,
): { geometry: BufferGeometry; materials: Material[] } {
    const total = [...byMaterial.values()].reduce(
        (sum, tris) => sum + tris.length,
        0,
    );
    const out = new Float32Array(total * 9);
    const geometry = new BufferGeometry();
    const materials: Material[] = [];
    let at = 0;

    for (const [material, tris] of byMaterial) {
        geometry.addGroup(at * 3, tris.length * 3, materials.length);
        materials.push(material);

        for (const tri of tris) {
            out.set(positions.subarray(tri * 9, tri * 9 + 9), at * 9);
            at++;
        }
    }

    geometry.setAttribute('position', new BufferAttribute(out, 3));
    metreUv(geometry);
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();

    return { geometry, materials };
}

/** A mesh of a solid, all of it one material, or only the triangles `keep` keeps. */
function meshOfSolid(
    solid: Solid,
    material: Material,
    keep?: (face: ReturnType<typeof faceOf>) => boolean,
): Mesh | null {
    const positions = soup(solid);
    const tris: number[] = [];

    for (let tri = 0; tri < positions.length / 9; tri++) {
        if (!keep || keep(faceOf(positions, tri))) {
            tris.push(tri);
        }
    }

    if (!tris.length) {
        return null;
    }

    const { geometry } = assemble(positions, new Map([[material, tris]]));

    return new Mesh(geometry, material);
}

const named = <T extends Object3D>(
    object: T,
    name: string,
    data: Record<string, unknown>,
): T => {
    object.name = name;
    Object.assign(object.userData, data);

    return object;
};

// ------------------------------------------------------------- The roof

type Rect = { x0: number; x1: number; y0: number; y1: number };

/**
 * The way most of a footprint's edges run, degrees within a right angle:
 * edges at right angles count as the same way.
 */
export function mainAngle(polygons: Polygon[]): number {
    let sx = 0;
    let sy = 0;

    for (const polygon of polygons) {
        for (let i = 0; i < polygon.length; i++) {
            const p = polygon[i];
            const q = polygon[(i + 1) % polygon.length];
            const long = Math.hypot(q.x - p.x, q.y - p.y);
            const a = Math.atan2(q.y - p.y, q.x - p.x) * 4;
            sx += long * Math.cos(a);
            sy += long * Math.sin(a);
        }
    }

    const angle = Math.atan2(sy, sx) / 4 / RAD;

    return Math.abs(angle) < 0.01 ? 0 : angle;
}

const turn = (p: Point, degrees: number): Point => {
    const c = Math.cos(degrees * RAD);
    const s = Math.sin(degrees * RAD);

    return { x: p.x * c - p.y * s, y: p.x * s + p.y * c };
};

/** Whether every edge runs along x or along y (to within a centimetre). */
const squareCornered = (polygons: Polygon[]) =>
    polygons.every((polygon) =>
        polygon.every((p, i) => {
            const q = polygon[(i + 1) % polygon.length];

            return Math.abs(q.x - p.x) < 1 || Math.abs(q.y - p.y) < 1;
        }),
    );

/** Values within `near` of each other made one. */
const levels = (values: number[], near = 1): number[] =>
    [...values]
        .sort((a, b) => a - b)
        .filter((v, i, all) => i === 0 || v - all[i - 1] > near);

/**
 * A square-cornered footprint covered with rectangles, each as large as it
 * can be: an L takes two that overlap at its corner, a T two, a U three. A
 * roof over each, all of the same pitch, joined, has its valleys where they
 * meet.
 */
export function coverWithRectangles(polygons: Polygon[]): Rect[] {
    const xs = levels(polygons.flatMap((polygon) => polygon.map((p) => p.x)));
    const ys = levels(polygons.flatMap((polygon) => polygon.map((p) => p.y)));
    const columns = xs.length - 1;
    const rows = ys.length - 1;

    if (columns < 1 || rows < 1) {
        return [];
    }

    const filled = (c: number, r: number) =>
        polygons.some((polygon) =>
            inside(
                { x: (xs[c] + xs[c + 1]) / 2, y: (ys[r] + ys[r + 1]) / 2 },
                polygon,
            ),
        );
    const cells = Array.from({ length: rows }, (_, r) =>
        Array.from({ length: columns }, (__, c) => filled(c, r)),
    );
    const rowFull = (r: number, c0: number, c1: number) => {
        for (let c = c0; c <= c1; c++) {
            if (!cells[r][c]) {
                return false;
            }
        }

        return true;
    };
    // Every rectangle of filled cells that can't grow any way
    const candidates: { r0: number; r1: number; c0: number; c1: number }[] = [];

    for (let r0 = 0; r0 < rows; r0++) {
        const all = Array.from({ length: columns }, () => true);

        for (let r1 = r0; r1 < rows; r1++) {
            for (let c = 0; c < columns; c++) {
                all[c] = all[c] && cells[r1][c];
            }

            for (let c = 0; c < columns; c++) {
                if (!all[c] || (c > 0 && all[c - 1])) {
                    continue;
                }

                let c1 = c;

                while (c1 + 1 < columns && all[c1 + 1]) {
                    c1++;
                }

                const up = r0 > 0 && rowFull(r0 - 1, c, c1);
                const down = r1 + 1 < rows && rowFull(r1 + 1, c, c1);

                if (!up && !down) {
                    candidates.push({ r0, r1, c0: c, c1 });
                }
            }
        }
    }

    // As few as cover every cell: the one covering most still uncovered first
    const covered = cells.map((row) => row.map((cell) => !cell));
    const chosen: Rect[] = [];
    const size = (k: (typeof candidates)[number]) =>
        (xs[k.c1 + 1] - xs[k.c0]) * (ys[k.r1 + 1] - ys[k.r0]);
    const gain = (k: (typeof candidates)[number]) => {
        let sum = 0;

        for (let r = k.r0; r <= k.r1; r++) {
            for (let c = k.c0; c <= k.c1; c++) {
                if (!covered[r][c]) {
                    sum += (xs[c + 1] - xs[c]) * (ys[r + 1] - ys[r]);
                }
            }
        }

        return sum;
    };

    while (covered.some((row) => row.some((cell) => !cell))) {
        let best = candidates[0];
        let most = -1;

        for (const k of candidates) {
            const g = gain(k);

            if (g > most || (g === most && size(k) > size(best))) {
                best = k;
                most = g;
            }
        }

        if (!best || most <= 0) {
            break;
        }

        for (let r = best.r0; r <= best.r1; r++) {
            for (let c = best.c0; c <= best.c1; c++) {
                covered[r][c] = true;
            }
        }

        chosen.push({
            x0: xs[best.c0],
            x1: xs[best.c1 + 1],
            y0: ys[best.r0],
            y1: ys[best.r1 + 1],
        });
    }

    return chosen;
}

/**
 * The points a pitched roof over one rectangle is the hull of: its eaves at
 * `base` (and again `lift` higher, for its covering's thickness) and its
 * ridge, or a lean-to's high edge.
 */
function roofPoints(
    rect: Rect,
    base: number,
    lift: number,
    slope: number,
    kind: Exclude<RoofKind, 'flat' | 'none'>,
    alongWay: PlanSettings['roof']['along'],
): [number, number, number][] {
    const { x0, x1, y0, y1 } = rect;
    const w = x1 - x0;
    const d = y1 - y0;
    // The ridge runs along x when the slopes fall along y
    const ridgeAlongX =
        kind === 'hip' || alongWay === 'auto' ? w >= d : alongWay === 'y';
    const points: [number, number, number][] = [];

    for (const z of lift > 0 ? [base, base + lift] : [base]) {
        points.push([x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]);
    }

    if (kind === 'shed') {
        // High along its top edge on the plan (or its left), falling across
        if (ridgeAlongX) {
            const high = base + d * slope + lift;
            points.push([x0, y0, high], [x1, y0, high]);
        } else {
            const high = base + w * slope + lift;
            points.push([x0, y0, high], [x0, y1, high]);
        }

        return points;
    }

    const hip = kind === 'hip';

    if (ridgeAlongX) {
        const high = base + (d / 2) * slope + lift;
        const inset = hip ? Math.min(d / 2, w / 2) : 0;
        const y = (y0 + y1) / 2;
        points.push([x0 + inset, y, high], [x1 - inset, y, high]);
    } else {
        const high = base + (w / 2) * slope + lift;
        const inset = hip ? Math.min(w / 2, d / 2) : 0;
        const x = (x0 + x1) / 2;
        points.push([x, y0 + inset, high], [x, y1 - inset, high]);
    }

    return points;
}

/**
 * Texture coordinates for a curved roof, in metres from above: along its
 * ridge (the longer way, unless said) and across it, so a sheet's ribs run
 * down the curve on every part of it.
 */
function curvedUv(
    geometry: BufferGeometry,
    along: PlanSettings['roof']['along'],
): void {
    geometry.computeBoundingBox();
    const box = geometry.boundingBox;
    const position = geometry.getAttribute('position');

    if (!box || !position) {
        return;
    }

    const ridgeAlongX =
        along === 'auto'
            ? box.max.x - box.min.x >= box.max.z - box.min.z
            : along === 'y';
    const uv = new Float32Array(position.count * 2);

    for (let k = 0; k < position.count; k++) {
        const x = position.getX(k);
        const z = position.getZ(k);
        uv[k * 2] = ridgeAlongX ? x : z;
        uv[k * 2 + 1] = ridgeAlongX ? z : x;
    }

    geometry.setAttribute('uv', new BufferAttribute(uv, 2));
}

// ------------------------------------------------------------- The house

/**
 * Builds the house from a plan's items and settings. `wasm` is Manifold,
 * loaded (loadManifold from features/designs/engine/manifold).
 */
export function buildHouse(
    wasm: ManifoldToplevel,
    items: PlanItem[],
    saved: Partial<PlanSettings> | null | undefined,
    options: HouseOptions = {},
): HouseModel {
    const settings = settingsOf(saved);
    const m = options.materials ?? new HouseMaterials();
    const ownMaterials = !options.materials;
    const made: { delete(): void }[] = [];
    const keep = <T extends { delete(): void }>(thing: T): T => (
        made.push(thing),
        thing
    );
    const section = (polygons: Polygon[]): Section =>
        keep(
            wasm.CrossSection.ofPolygons(
                polygons.map((polygon) =>
                    polygon.map((p) => [p.x, p.y] as [number, number]),
                ),
                'NonZero',
            ),
        );
    /** A section stood up from z0 to z1 (board units). */
    const prism = (shape: Section, z0: number, z1: number): Solid =>
        keep(
            keep(shape.extrude(Math.max(z1 - z0, 0.01))).translate([0, 0, z0]),
        );
    const union = (solids: Solid[]): Solid =>
        solids.length === 1 ? solids[0] : keep(wasm.Manifold.union(solids));
    const unionSections = (sections: Section[]): Section =>
        sections.length === 1
            ? sections[0]
            : keep(wasm.CrossSection.union(sections));

    const shown = items.filter((item) => !item.hidden);
    const storeys = [...settings.storeys].sort(
        (a, b) => a.elevation - b.elevation,
    );
    const house = named(new Group(), 'House', { ifc: 'IfcBuilding' });
    const result: HouseModel = {
        group: house,
        site: new Mesh(),
        storeys: [],
        doors: [],
        stairs: [],
        rooms: [],
        groundY: -settings.raised * M,
        colliders: () => [],
        bounds: new Box3(),
        dispose: () => {},
    };
    const colliders = new Map<string, Segment[]>();
    const footprints = new Map<string, Polygon[]>();
    const tops = new Map<string, number>();
    const exterior = m.finish(settings.walls.outside, settings.walls.colour);
    // What a building is clad in above its walls -- a warehouse's metal sheet
    // -- and so the ends under its roof too
    const clad = settings.walls.above
        ? m.finish(
              settings.walls.above,
              settings.walls.aboveColour ?? '#3a4354',
          )
        : null;

    /** The storey a stair arrives at. */
    const targetOf = (stair: Stair, index: number): Storey | null =>
        (stair.plan.to
            ? storeys.find(
                  (s) =>
                      s.id === stair.plan.to &&
                      s.elevation > storeys[index].elevation,
              )
            : null) ??
        storeys[index + 1] ??
        null;
    const stairsUp = storeys.map((_, index) =>
        piecesOn(shown, storeys[index].id).stairs.map((stair) => ({
            stair,
            to: targetOf(stair, index),
        })),
    );

    // Each storey's walls and rooms, and the rooms on it open to the one
    // below -- a mezzanine's void over a double-height hall -- where it has
    // no floor; the lowest storey has the ground under it all
    const shapes = storeys.map((storey) =>
        storeyShape(wasm, piecesOn(shown, storey.id)),
    );
    const voids = shapes.map((shape, index) =>
        index === 0
            ? []
            : shape.rooms
                  .filter((room) => room.room?.plan.void)
                  .map((room) => room.outline),
    );

    // Lifts rising from a storey through the ones above: each leaves a shaft
    // through their floors (and the ceilings under them), the walker kept out
    const lifts = storeys.flatMap((storey) =>
        piecesOn(shown, storey.id)
            .furniture.filter((item) => item.plan.piece === 'goods-lift')
            .map((item) => ({
                item,
                corners: boxCorners(item),
                from: storey.elevation,
                top: storey.elevation + (item.plan.height ?? 0),
            })),
    );
    /** The shafts of the lifts going up through a storey's floor. */
    const shaftsThrough = (storey: Storey | null) =>
        storey
            ? lifts.filter(
                  (lift) =>
                      storey.elevation > lift.from &&
                      storey.elevation < lift.top - 50,
              )
            : [];

    try {
        storeys.forEach((storey, index) => {
            const e = storey.elevation;
            const upper = storeys[index + 1] ?? null;
            const pieces = piecesOn(shown, storey.id);
            const shape = shapes[index];
            const group = named(new Group(), storey.name, {
                storey: storey.id,
                ifc: 'IfcBuildingStorey',
            });
            const label = (what: string) => `${storey.name} / ${what}`;
            const top =
                e +
                (upper
                    ? Math.min(storey.height, upper.elevation - e - 0.5)
                    : storey.height);
            // Stairs coming up into this storey leave a hole in its floor;
            // stairs going up from it, one in its ceilings
            const holesIn = [
                ...stairsUp
                    .flatMap((list) =>
                        list.filter((s) => s.to?.id === storey.id),
                    )
                    .map((s) => boxCorners(s.stair)),
                ...voids[index],
                ...shaftsThrough(storey).map((lift) => lift.corners),
            ];
            const holesUp = [
                ...stairsUp[index]
                    .filter((s) => s.to)
                    .map((s) => boxCorners(s.stair)),
                ...(voids[index + 1] ?? []),
                ...shaftsThrough(upper).map((lift) => lift.corners),
            ];
            const rooms = shape.rooms.map((room) => ({
                shape: room,
                metres: toPlanMetres(room.outline),
                // Blocks of walls standing free in it: not its floor
                islands: room.islands.map(toPlanMetres),
            }));
            const onFloor = (
                p: Point,
                room: { metres: Polygon; islands: Polygon[] },
            ) =>
                inside(p, room.metres) &&
                !room.islands.some((island) => inside(p, island));
            const footprint = shape.footprint.map(toPlanMetres);
            const roomAt = (p: Point) =>
                rooms.find((room) => onFloor(p, room))?.shape ?? null;
            const inFootprint = (p: Point) =>
                footprint.some((polygon) => inside(p, polygon));

            footprints.set(storey.id, shape.footprint);
            tops.set(storey.id, top);
            house.add(group);

            // ---- walls ----

            const walls = pieces.walls.filter(
                (wall) =>
                    (shape.outlines.get(wall.id)?.length ?? 0) >= 3 &&
                    polygonArea(shape.outlines.get(wall.id)!) > 0.5,
            );
            const wallById = new Map(walls.map((wall) => [wall.id, wall]));

            if (walls.length) {
                const ceilingOf = (wall: Wall) =>
                    Math.min(
                        e + (wall.plan.height ?? storey.height),
                        upper ? upper.elevation - 0.5 : Infinity,
                    );
                const roomOutlines = shape.rooms.map((room) => room.outline);
                let solid = union([
                    ...walls.map((wall) =>
                        prism(
                            section([shape.outlines.get(wall.id)!]),
                            e - FINISH,
                            ceilingOf(wall),
                        ),
                    ),
                    // The columns cast in them, as tall as their wall
                    ...walls.flatMap((wall) =>
                        piersOf(
                            wall.plan,
                            insideOf(wall.plan, roomOutlines),
                        ).map((pier) =>
                            prism(section([pier]), e - FINISH, ceilingOf(wall)),
                        ),
                    ),
                ]);
                const cutters = pieces.openings
                    .filter((opening) => wallById.has(opening.plan.wall))
                    .map((opening) =>
                        prism(
                            section([
                                openingBox(
                                    wallById.get(opening.plan.wall)!.plan,
                                    opening.plan,
                                    2,
                                ),
                            ]),
                            e + opening.plan.sill,
                            e + opening.plan.sill + opening.plan.height,
                        ),
                    );

                if (cutters.length) {
                    solid = keep(solid.subtract(union(cutters)));
                }

                // Clad above: solid walls up to so high, what is over them
                // in the cladding, inside and out
                let positions = soup(solid);
                let cladFrom = Infinity;
                const upTo = settings.walls.upTo;

                if (clad && upTo && upTo > 0) {
                    const everywhere = section([
                        [
                            { x: -1e6, y: -1e6 },
                            { x: 1e6, y: -1e6 },
                            { x: 1e6, y: 1e6 },
                            { x: -1e6, y: 1e6 },
                        ],
                    ]);
                    const lower = soup(
                        keep(
                            solid.intersect(
                                prism(everywhere, e - 1000, e + upTo),
                            ),
                        ),
                    );
                    const higher = soup(
                        keep(
                            solid.intersect(
                                prism(everywhere, e + upTo, e + 100000),
                            ),
                        ),
                    );
                    positions = new Float32Array(lower.length + higher.length);
                    positions.set(lower, 0);
                    positions.set(higher, lower.length);
                    cladFrom = lower.length / 9;
                }
                const outlines = walls.map((wall) => ({
                    wall,
                    metres: toPlanMetres(shape.outlines.get(wall.id)!),
                }));
                const byWall = new Map<string, Map<Material, number[]>>();
                const threshold = m.finish('marble');
                const insideDefault = m.finish(
                    settings.walls.inside,
                    settings.walls.colour,
                );

                for (let tri = 0; tri < positions.length / 9; tri++) {
                    const f = faceOf(positions, tri);

                    if (f.area < 1e-9) {
                        continue;
                    }

                    // Which wall it is of: the one just behind its face
                    const behind = {
                        x: f.x - f.nx * 0.01,
                        y: f.z - f.nz * 0.01,
                    };
                    const owner =
                        outlines.find((o) => inside(behind, o.metres))?.wall ??
                        nearestWall(walls, { x: f.x / M, y: f.z / M });
                    let material: Material;

                    if (tri >= cladFrom && clad) {
                        material = clad;
                    } else if (Math.abs(f.ny) > 0.7) {
                        // Its top (a doorway's threshold, under a door) or its foot
                        material =
                            f.ny > 0 && f.y < (e + 1) * M
                                ? threshold
                                : exterior;
                    } else {
                        // Its face: what is in front of it says how it is finished
                        const front = {
                            x: f.x + f.nx * 0.04,
                            y: f.z + f.nz * 0.04,
                        };
                        const room = roomAt(front);
                        material = room
                            ? m.finish(
                                  room.room?.plan.walls ??
                                      settings.walls.inside,
                                  room.room?.plan.wallColour ??
                                      settings.walls.colour,
                              )
                            : inFootprint(front)
                              ? insideDefault
                              : exterior;
                    }

                    const mine =
                        byWall.get(owner.id) ?? new Map<Material, number[]>();
                    byWall.set(owner.id, mine);
                    const list = mine.get(material) ?? [];
                    list.push(tri);
                    mine.set(material, list);
                }

                for (const [id, byMaterial] of byWall) {
                    const { geometry, materials } = assemble(
                        positions,
                        byMaterial,
                    );
                    const mesh = named(
                        new Mesh(
                            geometry,
                            materials.length === 1 ? materials[0] : materials,
                        ),
                        label(`Wall ${id}`),
                        {
                            ifc: 'IfcWall',
                            id,
                            storey: storey.id,
                        },
                    );
                    mesh.castShadow = true;
                    mesh.receiveShadow = true;
                    group.add(mesh);
                }
            }

            // ---- what the walker bumps into ----

            const segments: Segment[] = [];

            if (walls.length) {
                const doorways = pieces.openings
                    .filter(
                        (opening) =>
                            opening.kind === 'door' &&
                            wallById.has(opening.plan.wall),
                    )
                    .map((opening) =>
                        section([
                            openingBox(
                                wallById.get(opening.plan.wall)!.plan,
                                opening.plan,
                                3,
                            ),
                        ]),
                    );
                let plan = unionSections(
                    walls.map((wall) =>
                        section([shape.outlines.get(wall.id)!]),
                    ),
                );

                if (doorways.length) {
                    plan = keep(plan.subtract(unionSections(doorways)));
                }

                for (const contour of plan.toPolygons()) {
                    for (let i = 0; i < contour.length; i++) {
                        const p = contour[i];
                        const q = contour[(i + 1) % contour.length];
                        segments.push([
                            { x: p[0] * M, y: p[1] * M },
                            { x: q[0] * M, y: q[1] * M },
                        ]);
                    }
                }
            }

            // A lift's shaft through this floor: its sides, kept clear of
            for (const lift of shaftsThrough(storey)) {
                const ring = toPlanMetres(lift.corners);
                ring.forEach((p, i) =>
                    segments.push([p, ring[(i + 1) % ring.length]]),
                );
            }

            colliders.set(storey.id, segments);

            // ---- floors and ceilings ----

            const concrete = m.concrete();

            if (shape.footprint.length) {
                let slab = unionSections(
                    shape.footprint.map((polygon) => section([polygon])),
                );

                if (holesIn.length) {
                    slab = keep(slab.subtract(section(holesIn)));
                }

                // The lowest storey's slab fills from a little into the
                // ground up to its floor, however high it is raised
                const lowest = index === 0;
                const mesh = meshOfSolid(
                    prism(
                        slab,
                        lowest ? e - settings.raised - 5 : e - FINISH - SLAB,
                        e - FINISH,
                    ),
                    concrete,
                );

                if (mesh) {
                    named(mesh, label('Slab'), {
                        ifc: 'IfcSlab',
                        storey: storey.id,
                    });
                    mesh.receiveShadow = true;
                    mesh.castShadow = true;
                    group.add(mesh);
                }
            }

            const ceilingLimit = upper
                ? upper.elevation - e - FINISH - SLAB - 1
                : top - e - 2;

            rooms.forEach(({ shape: room, metres, islands }, k) => {
                const item = room.room;
                const name =
                    item?.text?.trim() ||
                    (item?.plan.use
                        ? item.plan.use[0].toUpperCase() +
                          item.plan.use.slice(1)
                        : `Room ${k + 1}`);
                const id = item?.id ?? `${storey.id}-space-${k + 1}`;
                let floor = section([room.outline]);

                if (room.islands.length) {
                    floor = keep(floor.subtract(section(room.islands)));
                }

                if (holesIn.length) {
                    floor = keep(floor.subtract(section(holesIn)));
                }

                // Open to below: the hall under it rises through, no floor
                const floorMesh = item?.plan.void
                    ? null
                    : meshOfSolid(
                          prism(floor, e - FINISH, e),
                          m.finish(item?.plan.floor ?? 'tile'),
                      );

                if (floorMesh) {
                    named(floorMesh, label(`Floor ${name}`), {
                        ifc: 'IfcCovering',
                        id,
                        storey: storey.id,
                        floor: true,
                    });
                    floorMesh.receiveShadow = true;
                    group.add(floorMesh);
                }

                // Its own ceiling as it says; else on its walls, where they
                // stop below the storey's (a unit in a hall); else the storey's
                const top =
                    item?.plan.ceiling ??
                    wallsTop(room.outline, pieces.walls, storey.height);
                const height = Math.min(top ?? storey.height, ceilingLimit);
                let ceiling = section([room.outline]);

                if (room.islands.length) {
                    ceiling = keep(ceiling.subtract(section(room.islands)));
                }

                if (holesUp.length) {
                    ceiling = keep(ceiling.subtract(section(holesUp)));
                }

                // Seen from below only, under the floor above or the roof;
                // a room with a ceiling of its own -- an office built inside
                // a warehouse -- has a lid seen from above too; a room open
                // to the roof -- a warehouse, a hall -- has none
                const own = top !== null && top !== undefined;
                // Its ceiling's make: as it says, else by its use -- an
                // office's suspended tiles with LED panels, a storage unit's
                // steel mesh letting the hall's light through, a concrete slab
                const kind = item ? ceilingKindOf(item.plan, own) : 'board';
                const suspended = !item?.plan.open && kind === 'tiles';
                const meshed = !item?.plan.open && kind === 'mesh';
                const slab = !item?.plan.open && kind === 'concrete';
                const ceilingMesh = item?.plan.open
                    ? null
                    : meshed
                      ? meshOfSolid(
                            prism(ceiling, e + height, e + height + 2),
                            m.wireMesh(),
                            (f) => Math.abs(f.ny) > 0.9,
                        )
                      : own
                        ? meshOfSolid(
                              prism(
                                  ceiling,
                                  e + height,
                                  e + height + (slab ? SLAB : LID),
                              ),
                              suspended
                                  ? m.ceilingGrid()
                                  : slab
                                    ? m.finish('concrete')
                                    : m.ceiling(),
                          )
                        : meshOfSolid(
                              prism(ceiling, e + height, e + height + 1),
                              suspended
                                  ? m.ceilingGrid()
                                  : slab
                                    ? m.finish('concrete')
                                    : m.ceiling(),
                              (f) => f.ny < -0.9,
                          );

                if (ceilingMesh) {
                    named(ceilingMesh, label(`Ceiling ${name}`), {
                        ifc: 'IfcCovering',
                        id,
                        storey: storey.id,
                        ceiling: true,
                    });
                    ceilingMesh.receiveShadow = !meshed;
                    ceilingMesh.castShadow = false;
                    group.add(ceilingMesh);
                }

                // A hall, an aisle, under a ceiling or the floor above:
                // LED battens down its length every 3 m, as a lit hall has
                if (suspended) {
                    // Flat 60 cm panels every 1.8 m, kept off its walls
                    const xs = metres.map((p) => p.x);
                    const ys = metres.map((p) => p.y);
                    const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
                    const [y0, y1] = [Math.min(...ys), Math.max(...ys)];
                    const across = Math.max(1, Math.round((x1 - x0) / 1.8));
                    const down = Math.max(1, Math.round((y1 - y0) / 1.8));
                    const panels = new Parts();
                    const glow = m.lamp();
                    const frame = m.plain('#e4e4e0', { roughness: 0.6 });
                    const yAt = (e + height) * M;

                    for (let i = 0; i < across; i++) {
                        for (let j = 0; j < down; j++) {
                            const x = x0 + ((x1 - x0) * (i + 0.5)) / across;
                            const z = y0 + ((y1 - y0) * (j + 0.5)) / down;
                            const clear = [
                                [0.5, 0],
                                [-0.5, 0],
                                [0, 0.5],
                                [0, -0.5],
                            ].every(([dx, dz]) =>
                                onFloor(
                                    { x: x + dx, y: z + dz },
                                    { metres, islands },
                                ),
                            );

                            if (!clear) {
                                continue;
                            }

                            panels.box(
                                frame,
                                x - 0.31,
                                x + 0.31,
                                yAt - 0.012,
                                yAt,
                                z - 0.31,
                                z + 0.31,
                            );
                            panels.box(
                                glow,
                                x - 0.29,
                                x + 0.29,
                                yAt - 0.016,
                                yAt - 0.012,
                                z - 0.29,
                                z + 0.29,
                            );
                        }
                    }

                    const fittings = panels.group(label(`Lights ${name}`));
                    fittings.userData = { ceiling: true, lamp: true };
                    group.add(fittings);
                }

                // An office, a washroom or a kitchen under plasterboard of its
                // own: round downlights let into it every 1.2 m, off its walls
                if (
                    own &&
                    kind === 'board' &&
                    DOWNLIT.has(item?.plan.use ?? '')
                ) {
                    const xs = metres.map((p) => p.x);
                    const ys = metres.map((p) => p.y);
                    const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
                    const [y0, y1] = [Math.min(...ys), Math.max(...ys)];
                    const across = Math.max(1, Math.round((x1 - x0) / 1.2));
                    const down = Math.max(1, Math.round((y1 - y0) / 1.2));
                    const lights = new Parts();
                    const rim = m.plain('#e8e8e4', { roughness: 0.4 });
                    const yAt = (e + height) * M;

                    for (let i = 0; i < across; i++) {
                        for (let j = 0; j < down; j++) {
                            const x = x0 + ((x1 - x0) * (i + 0.5)) / across;
                            const z = y0 + ((y1 - y0) * (j + 0.5)) / down;

                            if (!onFloor({ x, y: z }, { metres, islands })) {
                                continue;
                            }

                            lights.post(
                                rim,
                                x,
                                z,
                                0.075,
                                yAt - 0.006,
                                yAt,
                                0.075,
                                20,
                            );
                            lights.post(
                                m.lamp(),
                                x,
                                z,
                                0.055,
                                yAt - 0.008,
                                yAt - 0.006,
                                0.055,
                                20,
                            );
                        }
                    }

                    const fittings = lights.group(label(`Lights ${name}`));
                    fittings.userData = { ceiling: true, lamp: true };
                    group.add(fittings);
                }

                // A unit closed over solid has its own light: a batten across its middle
                if (own && !meshed && item?.plan.use === 'storage') {
                    const xs = metres.map((p) => p.x);
                    const ys = metres.map((p) => p.y);
                    const x = (Math.min(...xs) + Math.max(...xs)) / 2;
                    const z = (Math.min(...ys) + Math.max(...ys)) / 2;
                    const along =
                        Math.max(...xs) - Math.min(...xs) >=
                        Math.max(...ys) - Math.min(...ys);
                    const yAt = (e + height) * M;
                    const batten = new Parts();
                    batten.box(
                        m.lamp(),
                        x - (along ? 0.6 : 0.04),
                        x + (along ? 0.6 : 0.04),
                        yAt - 0.04,
                        yAt,
                        z - (along ? 0.04 : 0.6),
                        z + (along ? 0.04 : 0.6),
                    );
                    const fitting = batten.group(label(`Light ${name}`));
                    fitting.userData = { ceiling: true, lamp: true };
                    group.add(fitting);
                }

                const mounted = !item?.plan.open || !!upper;

                if (
                    !suspended &&
                    mounted &&
                    item?.plan.use === 'hall' &&
                    room.area * M * M > 15
                ) {
                    const xs = metres.map((p) => p.x);
                    const ys = metres.map((p) => p.y);
                    const x0 = Math.min(...xs);
                    const x1 = Math.max(...xs);
                    const y0 = Math.min(...ys);
                    const y1 = Math.max(...ys);
                    const alongX = x1 - x0 >= y1 - y0;
                    const run = alongX ? x1 - x0 : y1 - y0;
                    const count = Math.max(1, Math.floor(run / 3));
                    const battens = new Parts();
                    const glow = m.lamp();
                    const yAt = (e + height) * M - 0.04;

                    for (let k = 0; k < count; k++) {
                        const t = (k + 0.5) / count;
                        const x = alongX ? x0 + (x1 - x0) * t : (x0 + x1) / 2;
                        const z = alongX ? (y0 + y1) / 2 : y0 + (y1 - y0) * t;

                        if (!onFloor({ x, y: z }, { metres, islands })) {
                            continue;
                        }

                        battens.box(
                            glow,
                            x - (alongX ? 0.6 : 0.06),
                            x + (alongX ? 0.6 : 0.06),
                            yAt - 0.05,
                            yAt,
                            z - (alongX ? 0.06 : 0.6),
                            z + (alongX ? 0.06 : 0.6),
                        );
                    }

                    const fittings = battens.group(label(`Lights ${name}`));
                    fittings.userData = { ceiling: true, lamp: true };
                    group.add(fittings);
                }

                result.rooms.push({
                    id: item?.id ?? null,
                    storey: storey.id,
                    name,
                    polygon: metres,
                    centre: { x: room.label.x * M, y: room.label.y * M },
                    area: room.area * M * M,
                    floorY: e * M,
                    ceilingY: (e + height) * M,
                });
            });

            // ---- doors and windows ----

            for (const opening of pieces.openings) {
                const wall = wallById.get(opening.plan.wall);

                if (wall) {
                    const fitted = fitOpening(
                        opening,
                        wall,
                        e * M,
                        m,
                        (p) => !!roomAt(p),
                        // A unit's number over its shutter; a gate or a hall's door has none
                        (p) => {
                            const room = roomAt(p)?.room;

                            return room?.plan.use === 'storage'
                                ? (room.text ?? null)
                                : null;
                        },
                    );
                    named(
                        fitted.group,
                        label(
                            `${opening.kind === 'door' ? 'Door' : 'Window'} ${opening.id}`,
                        ),
                        {
                            ifc:
                                opening.kind === 'door'
                                    ? 'IfcDoor'
                                    : 'IfcWindow',
                            id: opening.id,
                            storey: storey.id,
                        },
                    );
                    group.add(fitted.group);

                    if (fitted.door) {
                        result.doors.push({
                            ...fitted.door,
                            id: opening.id,
                            storey: storey.id,
                            dayOpen: !!opening.plan.dayOpen,
                        });
                    }
                }
            }

            // ---- furniture ----

            for (const item of pieces.furniture) {
                const piece = pieceOf(item.plan.piece);
                const size = {
                    w: Math.max(item.width, 1) * M,
                    d: Math.max(item.height, 1) * M,
                    h: Math.max(item.plan.height ?? piece?.height ?? 50, 1) * M,
                };
                const lift = (item.plan.lift ?? piece?.lift ?? 0) * M;
                const holder = named(
                    new Group(),
                    label(`${piece?.label ?? item.plan.piece} ${item.id}`),
                    {
                        ifc: piece?.ifc ?? 'IfcFurniture',
                        id: item.id,
                        storey: storey.id,
                    },
                );
                holder.add(
                    furnitureModel(
                        item.plan.piece,
                        size,
                        item.plan.colour,
                        m,
                        `${piece?.label ?? item.plan.piece} ${item.id}`,
                        item.text,
                        // A lift's gate at each floor it stops at, metres up it
                        item.plan.piece === 'goods-lift'
                            ? storeys
                                  .filter(
                                      (one) =>
                                          one.elevation >= e &&
                                          one.elevation <
                                              e + item.plan.height - 230,
                                  )
                                  .map((one) => (one.elevation - e) * M)
                            : [0],
                    ),
                );
                // Outside the house on its lowest storey -- a tree, a parking bay --
                // it stands on the ground, not on the raised floor
                const turned = ((item.rotation || 0) * Math.PI) / 180;
                const middle = {
                    x:
                        (item.x +
                            (item.width / 2) * Math.cos(turned) -
                            (item.height / 2) * Math.sin(turned)) *
                        M,
                    y:
                        (item.y +
                            (item.width / 2) * Math.sin(turned) +
                            (item.height / 2) * Math.cos(turned)) *
                        M,
                };
                const outdoors = index === 0 && !inFootprint(middle);
                holder.position.set(
                    item.x * M,
                    (outdoors ? -settings.raised : e) * M + lift,
                    item.y * M,
                );
                holder.rotation.y = -(item.rotation || 0) * RAD;
                group.add(holder);
            }

            // ---- stairs ----

            for (const { stair, to } of stairsUp[index]) {
                const rise = (to ? to.elevation : e + storey.height) - e;

                if (rise < 10 || stair.width < 20 || stair.height < 20) {
                    continue;
                }

                const built = buildStair(stair, e, rise, m);
                named(built.group, label(`Stair ${stair.id}`), {
                    ifc: 'IfcStair',
                    id: stair.id,
                    storey: storey.id,
                });
                group.add(built.group);
                const record: HouseStair = {
                    ...built.record,
                    id: stair.id,
                    storey: storey.id,
                    to: to?.id ?? null,
                };
                result.stairs.push(record);
            }

            result.storeys.push({
                id: storey.id,
                name: storey.name,
                floorY: e * M,
                height: storey.height * M,
                top: top * M,
                footprint,
                group,
            });
        });

        // A stair's sides keep the walker on it; its top end is open on the
        // storey it reaches, its foot on the one it leaves
        for (const stair of result.stairs) {
            const [s0, s1, s2, s3] = stair.polygon;
            const sides: Segment[] = [
                [s0, s1],
                [s3, s2],
            ];
            colliders.get(stair.storey)?.push(...sides, [s1, s2]);

            if (stair.to) {
                colliders.get(stair.to)?.push(...sides, [s0, s3]);
            }
        }

        // ---- roofs ----

        /** A pitched or flat roof over footprint polygons, its eaves at `top`. */
        const roofOver = (
            polygons: Polygon[],
            top: number,
            roof: PlanSettings['roof'],
        ): {
            roof: Solid;
            attic: Solid | null;
            frames?: Solid | null;
            lamps?: { x: number; y: number; z: number }[];
        } | null => {
            const overhang = Math.max(roof.overhang, 0);

            if (roof.kind === 'flat') {
                const slab = keep(section(polygons).offset(overhang, 'Miter'));
                const ring = keep(
                    slab.subtract(keep(slab.offset(-PARAPET_THICK, 'Miter'))),
                );

                return {
                    roof: union([
                        prism(slab, top, top + FLAT_SLAB),
                        prism(ring, top + FLAT_SLAB, top + FLAT_SLAB + PARAPET),
                    ]),
                    attic: null,
                };
            }

            if (roof.kind === 'none') {
                return null;
            }

            const kind = roof.kind;
            const slope = Math.tan(Math.min(Math.max(roof.pitch, 3), 70) * RAD);
            const angle = mainAngle(polygons);
            const flat = polygons.map((polygon) =>
                polygon.map((p) => turn(p, -angle)),
            );
            const square = squareCornered(flat);
            const rects = square ? coverWithRectangles(flat) : [boundsOf(flat)];

            if (!rects.length) {
                return null;
            }

            const grow = (rect: Rect, by: number): Rect => ({
                x0: rect.x0 - by,
                x1: rect.x1 + by,
                y0: rect.y0 - by,
                y1: rect.y1 + by,
            });
            const hull = (points: [number, number, number][]) =>
                keep(wasm.Manifold.hull(points));

            // A curved (barrel) roof: over each rectangle an arc across its
            // shorter side (or the way said), leaving the wall tops at the
            // pitch, carried on past them by the overhang; its two ends
            // closed by curved walls as thick as the outside walls
            if (kind === 'arch') {
                const leaves = Math.min(Math.max(roof.pitch, 5), 60) * RAD;
                const shells: Solid[] = [];
                const ends: Solid[] = [];
                // Steel arches under it every 6 m or so, and lamps between them
                const frames: Solid[] = [];
                const lamps: { x: number; y: number; z: number }[] = [];
                const endThick = settings.exterior;

                for (const rect of rects) {
                    const w = rect.x1 - rect.x0;
                    const d = rect.y1 - rect.y0;
                    // The ridge runs along x when the arc spans y
                    const ridgeAlongX =
                        roof.along === 'auto' ? w >= d : roof.along === 'y';
                    const span = ridgeAlongX ? d : w;
                    const radius = span / 2 / Math.sin(leaves);
                    // The circle's middle, so the arc meets the wall tops
                    const centre = top - radius * Math.cos(leaves);
                    const reach = Math.min(span / 2 + overhang, radius * 0.98);
                    const at = (u: number) =>
                        centre + Math.sqrt(radius * radius - u * u);
                    const steps = 32;
                    const across = Array.from(
                        { length: steps + 1 },
                        (_, i) => -reach + (2 * reach * i) / steps,
                    );
                    const mid = ridgeAlongX
                        ? (rect.y0 + rect.y1) / 2
                        : (rect.x0 + rect.x1) / 2;
                    const from = (ridgeAlongX ? rect.x0 : rect.y0) - overhang;
                    const to = (ridgeAlongX ? rect.x1 : rect.y1) + overhang;
                    // A point by how far along the ridge and across the arc
                    const point = (
                        along: number,
                        u: number,
                        z: number,
                    ): [number, number, number] =>
                        ridgeAlongX ? [along, mid + u, z] : [mid + u, along, z];
                    const arc = (
                        a0: number,
                        a1: number,
                        lift: number,
                        widths: number[] = across,
                    ) =>
                        [a0, a1].flatMap((along) =>
                            widths.map((u) => point(along, u, at(u) + lift)),
                        );
                    const outer = hull(arc(from, to, ROOF_THICKNESS));
                    const under = hull(arc(from - 2, to + 2, 0));
                    shells.push(keep(outer.subtract(under)));

                    // The ends: under the arc, down to the wall tops
                    const inner = Array.from(
                        { length: steps + 1 },
                        (_, i) => -span / 2 + (span * i) / steps,
                    );
                    const a0 = ridgeAlongX ? rect.x0 : rect.y0;
                    const a1 = ridgeAlongX ? rect.x1 : rect.y1;

                    for (const [e0, e1] of [
                        [a0, a0 + endThick],
                        [a1 - endThick, a1],
                    ]) {
                        ends.push(
                            hull([
                                ...arc(e0, e1, -1, inner),
                                point(e0, -span / 2, top - 1),
                                point(e0, span / 2, top - 1),
                                point(e1, -span / 2, top - 1),
                                point(e1, span / 2, top - 1),
                            ]),
                        );
                    }

                    // The frames: arches of steel 40 cm deep, 15 cm wide,
                    // under the roof between the end walls
                    const length = a1 - a0;
                    const bays = Math.max(1, Math.round(length / 600));
                    const beam = Array.from(
                        { length: 17 },
                        (_, i) => -span / 2 + (span * i) / 16,
                    );

                    for (let k = 1; k < bays; k++) {
                        const middle = a0 + (length * k) / bays;

                        for (let i = 0; i + 1 < beam.length; i++) {
                            const u0 = beam[i];
                            const u1 = beam[i + 1];
                            frames.push(
                                hull(
                                    [middle - 7.5, middle + 7.5].flatMap(
                                        (along) => [
                                            point(along, u0, at(u0) - 1),
                                            point(along, u0, at(u0) - 40),
                                            point(along, u1, at(u1) - 1),
                                            point(along, u1, at(u1) - 40),
                                        ],
                                    ),
                                ),
                            );
                        }
                    }

                    // A row of high-bay lamps down the middle of each bay
                    // (two rows over a wide span), hung 1 m under the roof
                    const rows = span > 1500 ? [-span / 4, span / 4] : [0];

                    for (let k = 0; k < bays; k++) {
                        const middle = a0 + (length * (k + 0.5)) / bays;

                        for (const u of rows) {
                            const [x, y, z] = point(middle, u, at(u) - 100);
                            lamps.push({ x, y, z });
                        }
                    }
                }

                let covering = keep(union(shells).rotate([0, 0, angle]));
                let attic: Solid | null = keep(
                    union(ends).rotate([0, 0, angle]),
                );

                if (!square) {
                    const reachOf = keep(
                        section(polygons).offset(overhang, 'Miter'),
                    );
                    covering = keep(
                        covering.intersect(
                            prism(reachOf, top - 1000, top + 5000),
                        ),
                    );
                    attic = keep(
                        attic.intersect(
                            prism(section(polygons), top - 1000, top + 5000),
                        ),
                    );
                }

                return {
                    roof: covering,
                    attic,
                    frames: frames.length
                        ? keep(union(frames).rotate([0, 0, angle]))
                        : null,
                    lamps: lamps.map((lamp) => ({
                        ...turn(lamp, angle),
                        z: lamp.z,
                    })),
                };
            }
            // The covering: what is under its top surface and over its underside
            const outer = union(
                rects.map((rect) =>
                    hull(
                        roofPoints(
                            grow(rect, overhang),
                            top - overhang * slope,
                            ROOF_THICKNESS,
                            slope,
                            kind,
                            roof.along,
                        ),
                    ),
                ),
            );
            const under = union(
                rects.map((rect) =>
                    hull(
                        roofPoints(
                            grow(rect, overhang + 2),
                            top - (overhang + 2) * slope,
                            0,
                            slope,
                            kind,
                            roof.along,
                        ),
                    ),
                ),
            );
            let covering = keep(
                keep(outer.subtract(under)).rotate([0, 0, angle]),
            );
            // Gables and a lean-to's sides: walls up to the roof, a centimetre under it
            let attic: Solid | null =
                kind === 'hip'
                    ? null
                    : keep(
                          union(
                              rects.map((rect) =>
                                  hull(
                                      roofPoints(
                                          rect,
                                          top - 1,
                                          0,
                                          slope,
                                          kind,
                                          roof.along,
                                      ),
                                  ),
                              ),
                          ).rotate([0, 0, angle]),
                      );

            if (!square) {
                const reach = keep(section(polygons).offset(overhang, 'Miter'));
                covering = keep(
                    covering.intersect(prism(reach, top - 1000, top + 5000)),
                );
                attic = attic
                    ? keep(
                          attic.intersect(
                              prism(section(polygons), top - 1000, top + 5000),
                          ),
                      )
                    : null;
            }

            return { roof: covering, attic };
        };

        storeys.forEach((storey, index) => {
            const own = footprints.get(storey.id) ?? [];

            if (!own.length || settings.roof.kind === 'none') {
                return;
            }

            const above = storeys
                .slice(index + 1)
                .flatMap((s) => footprints.get(s.id) ?? []);
            let clip: { keepIn: Section; cutOut: Section } | null = null;

            if (above.length) {
                // Only what no storey stands over is roofed here
                const over = unionSections(
                    above.map((polygon) => section([polygon])),
                );
                const open = keep(section(own).subtract(over));

                if (open.area() < 2 * 100 * 100) {
                    return;
                }

                clip = {
                    keepIn: keep(
                        open.offset(settings.roof.overhang + 5, 'Miter'),
                    ),
                    cutOut: keep(over.offset(-2, 'Miter')),
                };
            }

            const top = tops.get(storey.id) ?? storey.elevation + storey.height;
            const built = roofOver(own, top, settings.roof);

            if (!built) {
                return;
            }

            const trim = (solid: Solid | null): Solid | null => {
                if (!solid || !clip) {
                    return solid;
                }

                const low = top - 1000;
                const high = top + 5000;

                return keep(
                    keep(
                        solid.intersect(prism(clip.keepIn, low, high)),
                    ).subtract(prism(clip.cutOut, low, high)),
                );
            };
            const group = result.storeys[index].group;
            const roof = trim(built.roof);
            const attic = trim(built.attic);
            const roofMesh =
                roof && !roof.isEmpty()
                    ? meshOfSolid(roof, m.roof(settings.roof.finish))
                    : null;

            // A curved roof's sheets run down its curve all the way across:
            // its pattern laid from above, along the ridge and across it
            if (roofMesh && settings.roof.kind === 'arch') {
                curvedUv(roofMesh.geometry, settings.roof.along);
            }
            const atticMesh =
                attic && !attic.isEmpty()
                    ? meshOfSolid(attic, clad ?? exterior)
                    : null;

            if (roofMesh) {
                named(roofMesh, `${storey.name} / Roof`, {
                    ifc: 'IfcRoof',
                    storey: storey.id,
                    roof: true,
                });
                roofMesh.castShadow = true;
                roofMesh.receiveShadow = true;
                group.add(roofMesh);
            }

            // A curved roof's steel arches and its lamps, taken off with it
            const frames = trim(built.frames ?? null);

            if (frames && !frames.isEmpty()) {
                const framesMesh = meshOfSolid(
                    frames,
                    m.plain('#4b525b', { roughness: 0.5, metalness: 0.55 }),
                );

                if (framesMesh) {
                    named(framesMesh, `${storey.name} / Roof frames`, {
                        ifc: 'IfcMember',
                        storey: storey.id,
                        roof: true,
                    });
                    framesMesh.castShadow = true;
                    group.add(framesMesh);
                }
            }

            for (const lamp of built.lamps ?? []) {
                const fitting = new Group();
                fitting.name = `${storey.name} / Lamp`;
                fitting.userData = { roof: true, lamp: true };
                const housing = new Mesh(
                    new CylinderGeometry(0.22, 0.32, 0.25, 20),
                    m.plain('#3d434b', { roughness: 0.4, metalness: 0.6 }),
                );
                const glow = new Mesh(
                    new CylinderGeometry(0.29, 0.29, 0.02, 20),
                    m.lamp(),
                );
                glow.position.y = -0.13;
                const cord = new Mesh(
                    new CylinderGeometry(0.01, 0.01, 1, 6),
                    m.plain('#2a2d31'),
                );
                cord.position.y = 0.6;
                fitting.add(housing, glow, cord);
                fitting.position.set(lamp.x * M, lamp.z * M, lamp.y * M);
                group.add(fitting);
            }

            if (atticMesh) {
                named(atticMesh, `${storey.name} / Gable walls`, {
                    ifc: 'IfcWall',
                    storey: storey.id,
                    roof: true,
                });
                atticMesh.castShadow = true;
                atticMesh.receiveShadow = true;
                group.add(atticMesh);
            }
        });

        // ---- the lawn, and what it all comes to ----

        house.updateMatrixWorld(true);
        result.bounds = new Box3().setFromObject(house);
        const middle = result.bounds.isEmpty()
            ? { x: 0, z: 0 }
            : {
                  x: (result.bounds.min.x + result.bounds.max.x) / 2,
                  z: (result.bounds.min.z + result.bounds.max.z) / 2,
              };
        const span = result.bounds.isEmpty()
            ? 10
            : Math.max(
                  result.bounds.max.x - result.bounds.min.x,
                  result.bounds.max.z - result.bounds.min.z,
              );
        const lawn = new PlaneGeometry(
            Math.max(60, span * 4),
            Math.max(60, span * 4),
        );
        lawn.rotateX(-Math.PI / 2);
        lawn.translate(middle.x, -settings.raised * M, middle.z);
        const plainLawn = lawn.toNonIndexed();
        lawn.dispose();
        metreUv(plainLawn);
        plainLawn.computeBoundingBox();
        result.site = named(new Mesh(plainLawn, m.grass()), 'Site / Ground', {
            ifc: 'IfcSite',
        });
        result.site.receiveShadow = true;
    } finally {
        made.forEach((thing) => thing.delete());
    }

    result.colliders = (storey: string) => colliders.get(storey) ?? [];
    result.dispose = () => {
        const geometries = new Set<BufferGeometry>();
        house.traverse((object) => {
            if (object instanceof Mesh) {
                geometries.add(object.geometry);
            }
        });
        geometries.add(result.site.geometry);
        geometries.forEach((geometry) => geometry.dispose());

        if (ownMaterials) {
            m.dispose();
        }
    };

    return result;
}

/** The wall whose centre line is nearest a point (board units). */
function nearestWall(walls: Wall[], p: Point): Wall {
    let best = walls[0];
    let nearest = Infinity;

    for (const wall of walls) {
        const { a, b } = wall.plan;
        const l = wallLength(wall.plan) || 1;
        const t = Math.min(
            1,
            Math.max(
                0,
                ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) /
                    (l * l),
            ),
        );
        const d = Math.hypot(
            a.x + (b.x - a.x) * t - p.x,
            a.y + (b.y - a.y) * t - p.y,
        );

        if (d < nearest) {
            nearest = d;
            best = wall;
        }
    }

    return best;
}

const boundsOf = (polygons: Polygon[]): Rect => {
    const xs = polygons.flatMap((polygon) => polygon.map((p) => p.x));
    const ys = polygons.flatMap((polygon) => polygon.map((p) => p.y));

    return {
        x0: Math.min(...xs),
        x1: Math.max(...xs),
        y0: Math.min(...ys),
        y1: Math.max(...ys),
    };
};

// ------------------------------------------------------------- Fittings

const FRAME = '#f1eee8';
const LEAF = '#8a6847';

/**
 * A door's or a window's fitting, in its own frame: x along its wall from
 * a to b, z across it to the wall's right (looking from a to b), y up from
 * its sill; its middle at the opening's middle, in the middle of the wall.
 */
function fitOpening(
    opening: Opening,
    wall: Wall,
    floorY: number,
    m: HouseMaterials,
    inRoom: (p: Point) => boolean,
    /** The name of the room at a point (plan metres), for a unit's plate. */
    nameAt: (p: Point) => string | null = () => null,
): { group: Group; door: Omit<HouseDoor, 'id' | 'storey'> | null } {
    const at = clampAt(wall.plan, opening.plan.width, opening.plan.at);
    const middle = pointAlong(wall.plan, at);
    const d = along(wall.plan);
    const t = wall.plan.thickness * M;
    const W = opening.plan.width * M;
    const H = opening.plan.height * M;
    const group = new Group();
    group.position.set(
        middle.x * M,
        floorY + opening.plan.sill * M,
        middle.y * M,
    );
    group.rotation.y = Math.atan2(-d.y, d.x);
    const frame = m.plain(FRAME, { roughness: 0.6 });
    const centre = { x: middle.x * M, y: middle.y * M };

    if (opening.kind === 'window') {
        // Which side is out: the side with no room
        const left = leftOf(wall.plan);
        const probe = (sign: number) =>
            inRoom({
                x: centre.x + left.x * sign * (t / 2 + 0.3),
                y: centre.y + left.y * sign * (t / 2 + 0.3),
            });
        const leftIn = probe(1);
        const rightIn = probe(-1);
        const out = leftIn && !rightIn ? 1 : -1;
        group.add(windowFitting(W, H, t, out, opening.plan.style, m));

        return { group, door: null };
    }

    const p = new Parts();
    const F = Math.min(0.05, W / 6);
    const depth = t + 0.02;
    p.box(frame, -W / 2, -W / 2 + F, 0, H, -depth / 2, depth / 2);
    p.box(frame, W / 2 - F, W / 2, 0, H, -depth / 2, depth / 2);
    p.box(frame, -W / 2, W / 2, H - F, H, -depth / 2, depth / 2);
    group.add(p.group('Frame'));

    const style = opening.plan.style;

    if (style === 'opening') {
        return { group, door: null };
    }

    const clear = W - 2 * F;
    const tall = H - F - 0.01;
    const sideSign = opening.plan.side === 'right' ? 1 : -1;
    const leafT = 0.04;
    const z = sideSign * Math.max(0, t / 2 - leafT / 2 - 0.01);
    const leafMaterial = m.plain(opening.plan.colour ?? LEAF, {
        roughness: 0.55,
    });
    const handle = m.plain('#9a9ea3', { roughness: 0.3, metalness: 0.85 });
    const movers: ((amount: number) => void)[] = [];

    /** A leaf hung at one jamb, swinging out to the door's side. */
    const leaf = (width: number, fromA: boolean) => {
        const pivot = new Group();
        pivot.name = 'Leaf';
        pivot.position.set(fromA ? -W / 2 + F : W / 2 - F, 0.01, z);
        const way = fromA ? 1 : -1;
        const q = new Parts();
        q.box(
            leafMaterial,
            Math.min(0, way * width),
            Math.max(0, way * width),
            0,
            tall,
            -leafT / 2,
            leafT / 2,
        );
        const grip = way * (width - 0.07);

        for (const face of [-1, 1]) {
            q.box(
                handle,
                grip - 0.012,
                grip + 0.012,
                0.98,
                1.02,
                face * (leafT / 2 + 0.005),
                face * (leafT / 2 + 0.03),
            );
            const reach = face * (leafT / 2 + 0.03);
            q.box(
                handle,
                Math.min(grip, grip - way * 0.12),
                Math.max(grip, grip - way * 0.12),
                0.99,
                1.01,
                reach - 0.01,
                reach + 0.01,
            );
        }

        pivot.add(q.group('Leaf'));
        group.add(pivot);
        const sign = (fromA ? -1 : 1) * sideSign;
        movers.push(
            (amount) =>
                (pivot.rotation.y = sign * amount * (Math.PI / 2) * 0.95),
        );
    };

    /** A glazed panel that slides along the wall by `travel` when open. */
    const panel = (x0: number, x1: number, zAt: number, travel: number) => {
        const holder = new Group();
        holder.name = 'Panel';
        holder.position.set(0, 0.01, zAt);
        const q = new Parts();
        const rim = 0.05;
        q.box(frame, x0, x0 + rim, 0, tall, -0.02, 0.02);
        q.box(frame, x1 - rim, x1, 0, tall, -0.02, 0.02);
        q.box(frame, x0, x1, 0, rim, -0.02, 0.02);
        q.box(frame, x0, x1, tall - rim, tall, -0.02, 0.02);
        q.box(m.glass(), x0 + rim, x1 - rim, rim, tall - rim, -0.004, 0.004);
        holder.add(q.group('Panel'));
        group.add(holder);

        if (travel) {
            movers.push((amount) => (holder.position.x = travel * amount));
        }
    };

    const half = clear / 2;
    const fromA = opening.plan.hinge === 'a';

    if (style === 'double' || style === 'folding') {
        leaf(half, true);
        leaf(half, false);
    } else if (style === 'sliding') {
        // Two panels: the one at the hinge end stays, the other slides over it
        const overlap = 0.03;
        const left = { x0: -half, x1: overlap };
        const right = { x0: -overlap, x1: half };
        const still = fromA ? left : right;
        const moving = fromA ? right : left;
        panel(still.x0, still.x1, -0.025, 0);
        panel(moving.x0, moving.x1, 0.025, (fromA ? -1 : 1) * (half - overlap));
    } else if (style === 'roller') {
        // Metal slats down the opening, inside, and the box they roll into
        // over it: open, the shutter rolls up out of the way
        const steel = m.plain(opening.plan.colour ?? '#a9b0b8', {
            roughness: 0.45,
            metalness: 0.6,
        });
        const face = sideSign * (t / 2 + 0.03);
        const holder = new Group();
        holder.name = 'Shutter';
        holder.position.set(0, tall + 0.01, face);
        const q = new Parts();
        const slat = 0.1;

        for (let y = 0; y < tall - 0.001; y += slat) {
            q.box(
                steel,
                -W / 2 + F,
                W / 2 - F,
                -Math.min(tall, y + slat - 0.008),
                -y,
                -0.012,
                0.012,
            );
        }

        holder.add(q.group('Shutter'));
        group.add(holder);
        const box = new Parts();
        box.box(
            steel,
            -W / 2,
            W / 2,
            H,
            H + 0.4,
            Math.min(face, face + sideSign * 0.4),
            Math.max(face, face + sideSign * 0.4),
        );
        group.add(box.group('Shutter box'));
        movers.push((amount) => {
            holder.scale.y = Math.max(0.02, 1 - amount);
        });

        // The room it shuts -- a storage unit -- named on a plate over it,
        // on the side one comes to it from
        const toward = sideSign > 0 ? { x: -d.y, y: d.x } : { x: d.y, y: -d.x };
        const name = nameAt({
            x: centre.x + toward.x * (t / 2 + 0.5),
            y: centre.y + toward.y * (t / 2 + 0.5),
        });

        if (name) {
            const plate = new Mesh(new PlaneGeometry(0.56, 0.3), m.plate(name));
            plate.name = `Plate ${name}`;
            plate.position.set(0, H + 0.32, -sideSign * (t / 2 + 0.006));
            plate.rotation.y = sideSign > 0 ? Math.PI : 0;
            group.add(plate);
        }
    } else if (style === 'double-sliding') {
        // Both into the wall either side
        panel(-half, 0, 0, -half + 0.05);
        panel(0, half, 0, half - 0.05);
    } else {
        leaf(clear, fromA);
    }

    const door = {
        centre,
        amount: 0,
        open(amount: number) {
            this.amount = Math.min(1, Math.max(0, amount));
            movers.forEach((move) => move(this.amount));
        },
    };

    return { group, door };
}

/** A window's frame, sashes, glass and sill: `out` is the side (±z) that is outside. */
function windowFitting(
    W: number,
    H: number,
    t: number,
    out: number,
    style: string,
    m: HouseMaterials,
): Group {
    const p = new Parts();
    const frame = m.plain(FRAME, { roughness: 0.5 });
    const glass = m.glass();
    const F = Math.min(0.06, W / 6, H / 6);
    const deep = Math.min(0.08, t);
    const z0 = -deep / 2;
    const z1 = deep / 2;
    p.box(frame, -W / 2, -W / 2 + F, 0, H, z0, z1);
    p.box(frame, W / 2 - F, W / 2, 0, H, z0, z1);
    p.box(frame, -W / 2, W / 2, 0, F, z0, z1);
    p.box(frame, -W / 2, W / 2, H - F, H, z0, z1);
    const x0 = -W / 2 + F;
    const x1 = W / 2 - F;
    const y0 = F;
    const y1 = H - F;
    const bar = 0.04;
    /** A sash: its own thin frame round a pane of glass, at z. */
    const sash = (a: number, b: number, c: number, d: number, z: number) => {
        p.box(frame, a, a + bar, c, d, z - 0.02, z + 0.02);
        p.box(frame, b - bar, b, c, d, z - 0.02, z + 0.02);
        p.box(frame, a, b, c, c + bar, z - 0.02, z + 0.02);
        p.box(frame, a, b, d - bar, d, z - 0.02, z + 0.02);
        p.box(glass, a + bar, b - bar, c + bar, d - bar, z - 0.003, z + 0.003);
    };

    switch (style) {
        case 'double-casement':
            sash(x0, 0, y0, y1, 0);
            sash(0, x1, y0, y1, 0);
            break;
        case 'sliding': {
            const mid = (x0 + x1) / 2;
            sash(x0, mid + 0.03, y0, y1, -0.022);
            sash(mid - 0.03, x1, y0, y1, 0.022);
            break;
        }
        case 'awning': {
            const split = y1 - (y1 - y0) * 0.4;
            sash(x0, x1, y0, split, 0);
            sash(x0, x1, split, y1, 0);
            break;
        }
        case 'fixed':
            p.box(glass, x0, x1, y0, y1, -0.003, 0.003);
            break;
        default:
            sash(x0, x1, y0, y1, 0);
    }

    // The sill: proud of the wall outside, a ledge in
    const outside = t / 2 + 0.05;
    const inner = t / 2 + 0.02;
    p.box(
        m.plain('#e4e0d8', { roughness: 0.4 }),
        -W / 2 - 0.03,
        W / 2 + 0.03,
        -0.025,
        0.005,
        out > 0 ? -inner : -outside,
        out > 0 ? outside : inner,
    );

    return p.group('Window');
}

// ------------------------------------------------------------- Stairs

/**
 * A straight flight from its storey's floor up `rise` (board units): its
 * steps, each no taller than 18 cm unless the plan says how many, and a
 * handrail either side. Built along its own x from its foot.
 */
function buildStair(
    stair: Stair,
    elevation: number,
    rise: number,
    m: HouseMaterials,
): { group: Group; record: Omit<HouseStair, 'id' | 'storey' | 'to'> } {
    const corners = boxCorners(stair);
    const r = (stair.rotation || 0) * RAD;
    const forward = { x: Math.cos(r), y: Math.sin(r) };
    const reverse = !!stair.plan.reverse;
    // Its foot's corner; it climbs along `axis` and spreads along `side`
    const start = reverse ? corners[2] : corners[0];
    const axis = reverse ? { x: -forward.x, y: -forward.y } : forward;
    const side = reverse
        ? { x: forward.y, y: -forward.x }
        : { x: -forward.y, y: forward.x };
    const length = stair.width * M;
    const breadth = stair.height * M;
    const up = rise * M;
    const risers = Math.max(
        1,
        stair.plan.risers ??
            Math.max(Math.round(rise / 17.5), Math.ceil(rise / 18)),
    );
    const run = length / risers;
    const step = up / risers;
    const p = new Parts();
    const wood = m.finish('wood');
    const rail = m.plain('#3d3f42', { roughness: 0.4, metalness: 0.7 });

    for (let i = 0; i < risers; i++) {
        p.box(wood, i * run, (i + 1) * run, 0, (i + 1) * step, 0, breadth);
    }

    // A rail 90 cm over the steps' nosings, on posts at its ends
    const slant = Math.hypot(length, up);
    const tilt = Math.atan2(up, length);

    for (const z of [0.04, breadth - 0.04]) {
        const geometry = new BoxGeometry(slant, 0.04, 0.04);
        p.add(geometry, rail, length / 2, up / 2 + 0.9 + step / 2, z, {
            z: tilt,
        });

        for (const x of [run / 2, length - run / 2]) {
            const foot = (Math.floor(x / run) + 1) * step;
            const railAt = 0.9 + step / 2 + (x / length) * up;
            p.post(rail, x, z, 0.015, foot, railAt);
        }
    }

    const group = p.group('Stair');
    // Every face's texture in metres, so the treads' wood runs at its real size
    group.traverse((object) => {
        if (object instanceof Mesh && object.material === wood) {
            metreUv(object.geometry);
        }
    });
    const holder = new Group();
    holder.add(group);
    holder.position.set(start.x * M, elevation * M, start.y * M);
    holder.rotation.y = Math.atan2(-axis.y, axis.x);

    return {
        group: holder,
        record: {
            polygon: (reverse
                ? [corners[2], corners[3], corners[0], corners[1]]
                : corners
            ).map((c) => ({ x: c.x * M, y: c.y * M })),
            start: { x: start.x * M, y: start.y * M },
            axis,
            side,
            length,
            breadth,
            fromY: elevation * M,
            toY: (elevation + rise) * M,
            risers,
        },
    };
}
