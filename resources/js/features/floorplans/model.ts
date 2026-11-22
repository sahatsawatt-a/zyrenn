// A floor plan (#140): a house drawn to scale on a board of kind floor_plan,
// one storey at a time, from which its 3D is built. What it holds follows the
// building industry's own model (IFC, ISO 16739) so that it goes out and comes
// back in whole: a wall is a centre line with a thickness and a height
// (IfcWall), a door or a window sits in an opening of one wall (IfcDoor,
// IfcWindow in an IfcOpeningElement), a room is a named space bounded by walls
// (IfcSpace), each on a storey (IfcBuildingStorey) -- plus stairs and
// furniture. Rooms aren't drawn: they are the spaces the walls close off, and
// a room's item only names one and says what its floor is.
//
// Everything is on the board, in its units: a centimetre each (UNITS_PER_M),
// with y growing down the screen as the board's does. The 3D and the files
// that go out turn that into metres with y up (IFC and DXF) or z up the
// screen's way round (glTF): see toMetres.

export const UNITS_PER_M = 100;

/** Board units as metres. */
export const metres = (units: number): number => units / UNITS_PER_M;

/** Metres as board units. */
export const units = (m: number): number => m * UNITS_PER_M;

/** A length for people to read: "3.25 m", or "85 cm" below a metre. */
export const lengthText = (u: number): string =>
    Math.abs(u) < UNITS_PER_M
        ? `${Math.round(u)} cm`
        : `${(Math.round(u) / UNITS_PER_M).toFixed(2)} m`;

/** An area for people to read, from square board units: "12.4 m²". */
export const areaText = (squareUnits: number): string =>
    `${(squareUnits / (UNITS_PER_M * UNITS_PER_M)).toFixed(1)} m²`;

export type Point = { x: number; y: number };

/**
 * A storey: a level of the house, at its elevation above the ground floor's
 * finished floor, as tall as from its floor to the next one's.
 */
export type Storey = {
    id: string;
    name: string;
    /** Board units (cm) above the ground floor. */
    elevation: number;
    /** Floor to floor, board units: a wall on it is this tall unless it says. */
    height: number;
};

/**
 * The storeys with one made so tall, floor to floor: every storey above it
 * moves up (or down) by as much, so each still stands on the one below.
 */
export const withHeight = (
    storeys: Storey[],
    id: string,
    height: number,
): Storey[] => {
    const changed = storeys.find((one) => one.id === id);

    if (!changed) {
        return storeys;
    }

    const by = height - changed.height;

    return storeys.map((one) =>
        one.id === id
            ? { ...one, height }
            : one.elevation > changed.elevation
              ? { ...one, elevation: one.elevation + by }
              : one,
    );
};

// An arch is a curved (barrel) roof, as a warehouse's: its pitch is how
// steeply it leaves the eaves
export type RoofKind = 'gable' | 'hip' | 'flat' | 'shed' | 'arch' | 'none';

/** What a surface is finished in: each a look in 3D and a word on the plan. */
export type Finish =
    | 'paint'
    | 'plaster'
    | 'brick'
    | 'concrete'
    | 'wood'
    | 'tile'
    | 'marble'
    | 'carpet'
    | 'vinyl'
    | 'stone'
    | 'metal'
    // An insulated metal panel, as a storage unit's walls
    | 'panel'
    // Polished concrete: a warehouse's, a showroom's floor
    | 'polished'
    | 'carpet-tile';

export type RoofFinish = 'tile' | 'metal' | 'concrete' | 'shingle';

/** The board's own settings for a floor plan (boards.plan). */
export type PlanSettings = {
    storeys: Storey[];
    /** New walls: how thick an outside and an inside wall is, board units. */
    exterior: number;
    interior: number;
    /** The roof over the top storey. */
    roof: {
        kind: RoofKind;
        /** Degrees from level. */
        pitch: number;
        /** How far past the outside walls the eaves reach, board units. */
        overhang: number;
        finish: RoofFinish;
        /** Which way a gable's or a shed's slope falls: along x or along y. */
        along: 'x' | 'y' | 'auto';
    };
    /** Which way north is on the plan: degrees clockwise from straight up. */
    north: number;
    /** How high the ground floor stands above the ground, board units: its slab fills it. */
    raised: number;
    /** Where the house is, for the sun: Bangkok unless said. */
    site: { lat: number; lng: number };
    /**
     * Outside walls' finish, and the inside walls' unless a room says; and,
     * on a building clad above its walls -- a warehouse's metal sheet -- what
     * is above: from `upTo` off the floor (left out, the walls' own top), and
     * the ends under its roof.
     */
    walls: {
        outside: Finish;
        inside: Finish;
        colour: string;
        above?: Finish | null;
        upTo?: number | null;
        /** The cladding's colour, when it takes one. */
        aboveColour?: string | null;
    };
};

export const PLAN_DEFAULTS: PlanSettings = {
    storeys: [
        { id: 'ground', name: 'Ground floor', elevation: 0, height: 280 },
    ],
    exterior: 20,
    interior: 10,
    roof: {
        kind: 'hip',
        pitch: 30,
        overhang: 60,
        finish: 'tile',
        along: 'auto',
    },
    north: 0,
    raised: 15,
    site: { lat: 13.7563, lng: 100.5018 },
    walls: { outside: 'plaster', inside: 'paint', colour: '#f5f2ec' },
};

/** A board's settings made whole: whatever an older one left out, filled in. */
export const settingsOf = (
    saved: Partial<PlanSettings> | null | undefined,
): PlanSettings => ({
    ...PLAN_DEFAULTS,
    ...saved,
    storeys: saved?.storeys?.length ? saved.storeys : PLAN_DEFAULTS.storeys,
    roof: { ...PLAN_DEFAULTS.roof, ...saved?.roof },
    site: { ...PLAN_DEFAULTS.site, ...saved?.site },
    walls: { ...PLAN_DEFAULTS.walls, ...saved?.walls },
});

// ------------------------------------------------------------- What is drawn

/**
 * A wall: its centre line from a to b, as thick as said either side of it
 * in half. Two walls whose ends meet are joined there; an end on another
 * wall's side meets it in a T.
 */
export type WallPart = {
    storey: string;
    a: Point;
    b: Point;
    thickness: number;
    /** Left out: as tall as its storey. */
    height?: number;
    /** An outside wall (IFC's IsExternal): finished outside as the house is. */
    exterior?: boolean;
    /**
     * Columns cast in it -- a frame's piles -- so many, spaced evenly from
     * end to end: hidden outside, a bump on its inside (geometry's piersOf).
     */
    piers?: number;
    /**
     * A fence's look, for a fence (kind "fence"): a line drawn and joined as
     * walls are, which closes no room.
     */
    style?: FenceStyle;
};

/** How a fence is made: steel mesh, palisade railings, or a clipped hedge. */
export type FenceStyle = 'mesh' | 'palisade' | 'hedge';

/** Each fence style's usual thickness and height, cm. */
export const FENCES: Record<
    FenceStyle,
    { thickness: number; height: number; label: string }
> = {
    mesh: { thickness: 10, height: 240, label: 'Security fence' },
    palisade: { thickness: 10, height: 200, label: 'Palisade fence' },
    hedge: { thickness: 60, height: 120, label: 'Hedge' },
};

/** How a gate opens: sliding along its fence, or two leaves swinging. */
export type GateStyle = 'sliding' | 'swing';

/** How a door opens (IFC's IfcDoorTypeOperationEnum, simplified). */
export type DoorStyle =
    | 'single'
    | 'double'
    | 'sliding'
    | 'double-sliding'
    | 'folding'
    // A roller shutter: metal slats rolling up into a box over it, as a
    // warehouse's gate and a storage unit's door are
    | 'roller'
    | 'opening';

/** How a window opens (IFC's IfcWindowTypePartitioningEnum + operation). */
export type WindowStyle =
    | 'casement'
    | 'double-casement'
    | 'sliding'
    | 'fixed'
    | 'awning';

/**
 * A door or a window, in an opening of its wall: its middle so far along the
 * wall from its a end, as wide and as tall as said, its bottom so high off
 * the floor (a door's at 0).
 */
export type OpeningPart = {
    storey: string;
    wall: string;
    /** From the wall's a end to the opening's middle, board units. */
    at: number;
    width: number;
    height: number;
    sill: number;
    style: DoorStyle | WindowStyle | GateStyle;
    /** Which end of the opening the leaf is hung from: the wall's a or b side. */
    hinge: 'a' | 'b';
    /** Which side of the wall it opens to, looking from a to b. */
    side: 'left' | 'right';
    /** A roller shutter's colour; left out, galvanised steel. */
    colour?: string;
    /** Open in the day (8 to 18), shut at night: a shop's shutter, a gate. */
    dayOpen?: boolean;
};

/**
 * A room's name and floor, placed inside the space its walls close off: the
 * space under the item's middle is the room.
 */
export type RoomPart = {
    storey: string;
    floor: Finish;
    /** Its walls inside, when not the house's own. */
    walls?: Finish;
    wallColour?: string;
    /**
     * A ceiling of its own, lower than the storey, board units off the floor:
     * a lid seen from above too -- an office built inside a warehouse.
     */
    ceiling?: number;
    /** No ceiling: open to the roof, as a warehouse is. */
    open?: boolean;
    /** What its ceiling is made of; left out, as its use and walls suggest (`ceilingKindOf`). */
    ceilingKind?: CeilingKind;
    /**
     * No floor: open to the storey below, which rises through it -- a
     * mezzanine's void over a double-height hall (IFC: an opening in the
     * slab). Not on the lowest storey.
     */
    void?: boolean;
    /** What it is, for its look and its light: IFC's ObjectType. */
    use?: RoomUse;
};

/**
 * A ceiling's make: plasterboard, a suspended grid of tiles with LED panels
 * (an office's), a steel security mesh (a storage unit's, letting the hall's
 * light and sprinklers through) or a concrete slab.
 */
export type CeilingKind = 'board' | 'tiles' | 'mesh' | 'concrete';

/** A room's ceiling's make: as it says, else by its use where it has a ceiling of its own. */
export const ceilingKindOf = (room: RoomPart, own: boolean): CeilingKind =>
    room.ceilingKind ??
    (!own
        ? 'board'
        : room.use === 'storage'
          ? 'mesh'
          : room.use === 'office' || room.use === 'hall'
            ? 'tiles'
            : 'board');

export type RoomUse =
    | 'living'
    | 'bedroom'
    | 'kitchen'
    | 'dining'
    | 'bathroom'
    | 'toilet'
    | 'hall'
    | 'garage'
    | 'office'
    | 'laundry'
    | 'storage'
    | 'balcony'
    | 'other';

/**
 * A piece of furniture or a fitting at its real size: the item's box is its
 * footprint, turned as the item is.
 */
export type FurniturePart = {
    storey: string;
    piece: string;
    /** How tall it stands, board units. */
    height: number;
    /** How high off the floor it starts (a wall cabinet), board units. */
    lift?: number;
    colour?: string;
};

/**
 * A flight of stairs, the item's box its footprint: it climbs along the box's
 * length (its width, turned as the item is), from this storey to the next.
 */
export type StairPart = {
    storey: string;
    /** The storey it arrives at; left out, the one above. */
    to?: string;
    /** How many risers. Left out, as many as keep each under 18 cm. */
    risers?: number;
    /** It climbs left to right across its box, or right to left. */
    reverse?: boolean;
};

export type PlanKind =
    | 'wall'
    | 'door'
    | 'window'
    | 'room'
    | 'furniture'
    | 'stair'
    | 'fence'
    | 'gate';

export const PLAN_KINDS: PlanKind[] = [
    'wall',
    'door',
    'window',
    'room',
    'furniture',
    'stair',
    'fence',
    'gate',
];

export type PlanPart =
    | WallPart
    | OpeningPart
    | RoomPart
    | FurniturePart
    | StairPart;

/** Item kinds the floor plan draws itself, rather than the board. */
export const DRAWN_BY_PLAN: string[] = [
    'wall',
    'door',
    'window',
    'fence',
    'gate',
];

/** Item kinds whose drawing comes from the plan, not their own box. */
export const drawnByPlan = (kind: string): boolean =>
    DRAWN_BY_PLAN.includes(kind);

export const isPlanKind = (kind: string): kind is PlanKind =>
    (PLAN_KINDS as string[]).includes(kind);

/**
 * A plan's own pieces, as the board keeps them: each an item, with what it
 * is in `plan`. Only the fields the plan reads are named here; the item has
 * all the board's as well.
 */
export type PlanItem<P extends PlanPart = PlanPart> = {
    id: string;
    kind: string;
    x: number;
    y: number;
    width: number;
    height: number;
    rotation: number;
    text: string;
    hidden?: boolean;
    plan?: P;
};

export type Wall = PlanItem<WallPart> & { kind: 'wall'; plan: WallPart };
export type Opening = PlanItem<OpeningPart> & {
    kind: 'door' | 'window';
    plan: OpeningPart;
};
/** A fence: a wall's part, drawn and joined as walls are; it closes no room. */
export type Fence = PlanItem<WallPart> & { kind: 'fence'; plan: WallPart };
/** A gate in a fence, as a door in a wall: its `wall` is the fence's id. */
export type Gate = PlanItem<OpeningPart> & { kind: 'gate'; plan: OpeningPart };
export type Room = PlanItem<RoomPart> & { kind: 'room'; plan: RoomPart };
export type Furniture = PlanItem<FurniturePart> & {
    kind: 'furniture';
    plan: FurniturePart;
};
export type Stair = PlanItem<StairPart> & { kind: 'stair'; plan: StairPart };

export const isWall = <T extends PlanItem>(item: T): item is T & Wall =>
    item.kind === 'wall' && !!item.plan;
export const isOpening = <T extends PlanItem>(item: T): item is T & Opening =>
    (item.kind === 'door' || item.kind === 'window') && !!item.plan;
export const isFence = <T extends PlanItem>(item: T): item is T & Fence =>
    item.kind === 'fence' && !!item.plan;
export const isGate = <T extends PlanItem>(item: T): item is T & Gate =>
    item.kind === 'gate' && !!item.plan;
/** A wall or a fence: a centre line with a thickness, ends joined to others'. */
export const isLine = <T extends PlanItem>(
    item: T,
): item is T & (Wall | Fence) => isWall(item) || isFence(item);
/** A door, a window or a gate: a gap in a wall or a fence. */
export const isGap = <T extends PlanItem>(
    item: T,
): item is T & (Opening | Gate) => isOpening(item) || isGate(item);
/** A fence's style, as said or the usual. */
export const fenceStyleOf = (part: WallPart): FenceStyle =>
    part.style && part.style in FENCES ? part.style : 'mesh';

export const isRoom = <T extends PlanItem>(item: T): item is T & Room =>
    item.kind === 'room' && !!item.plan;
export const isFurniture = <T extends PlanItem>(
    item: T,
): item is T & Furniture => item.kind === 'furniture' && !!item.plan;
export const isStair = <T extends PlanItem>(item: T): item is T & Stair =>
    item.kind === 'stair' && !!item.plan;

/**
 * Which phase a piece is built in: 1, the first, unless it says a later one
 * -- a building opened up bit by bit as demand grows.
 */
export const phaseOf = (item: { plan?: unknown }): number =>
    Math.max(
        1,
        Math.round((item.plan as { phase?: number } | undefined)?.phase ?? 1),
    );

/** The most phases a plan is built in. */
export const PHASES = 9;

/** A plan as it stands once a phase is built: what comes later left out. */
export const builtBy = <T extends { plan?: unknown }>(
    items: T[],
    phase: number | null,
): T[] =>
    phase === null ? items : items.filter((item) => phaseOf(item) <= phase);

/** Which storey an item is on: a plan piece's own, anything else's none. */
export const storeyOf = (item: PlanItem): string | null =>
    (item.plan as { storey?: string } | undefined)?.storey ?? null;

/** The pieces of a plan on one storey. */
export type StoreyPieces = {
    walls: Wall[];
    openings: Opening[];
    rooms: Room[];
    /**
     * The furniture, and -- built, sent out and checked as pieces of it --
     * each fence's runs between its gates and each gate (fenceRuns).
     */
    furniture: Furniture[];
    stairs: Stair[];
    fences: Fence[];
    gates: Gate[];
};

export function piecesOn(items: PlanItem[], storey: string): StoreyPieces {
    const on = items.filter((item) => storeyOf(item) === storey);
    const walls = on.filter(isWall);
    const wallIds = new Set(walls.map((wall) => wall.id));
    const fences = on.filter(isFence);
    const fenceIds = new Set(fences.map((fence) => fence.id));
    // A gate whose fence is gone has nowhere to be
    const gates = on.filter(isGate).filter((g) => fenceIds.has(g.plan.wall));

    return {
        walls,
        // A door whose wall is gone has nowhere to be
        openings: on.filter(isOpening).filter((o) => wallIds.has(o.plan.wall)),
        rooms: on.filter(isRoom),
        // A zone only names an area: nothing is built, sent out or checked of it
        furniture: [
            ...on
                .filter(isFurniture)
                .filter((piece) => piece.plan.piece !== 'zone'),
            ...fenceRuns(fences, gates),
        ],
        stairs: on.filter(isStair),
        fences,
        gates,
    };
}

// ----------------------------------------------------------- Wall arithmetic

export const length = (a: Point, b: Point): number =>
    Math.hypot(b.x - a.x, b.y - a.y);

export const wallLength = (wall: WallPart): number => length(wall.a, wall.b);

/** The unit vector along a wall, a to b. */
export const along = (wall: WallPart): Point => {
    const l = wallLength(wall) || 1;

    return { x: (wall.b.x - wall.a.x) / l, y: (wall.b.y - wall.a.y) / l };
};

/** The unit vector to a wall's left, looking from a to b (on screen, y down). */
export const leftOf = (wall: WallPart): Point => {
    const d = along(wall);

    return { x: d.y, y: -d.x };
};

/** The point so far along a wall from its a end. */
export const pointAlong = (wall: WallPart, distance: number): Point => {
    const d = along(wall);

    return { x: wall.a.x + d.x * distance, y: wall.a.y + d.y * distance };
};

/** How far along a wall a point lies, measured from a, and how far off it. */
export function project(
    wall: WallPart,
    point: Point,
): { at: number; off: number } {
    const d = along(wall);
    const dx = point.x - wall.a.x;
    const dy = point.y - wall.a.y;

    return {
        at: dx * d.x + dy * d.y,
        off: dx * d.y - dy * d.x,
    };
}

/** How tall a wall stands. */
export const wallHeight = (
    wall: WallPart,
    storey: Storey | undefined,
): number => wall.height ?? storey?.height ?? 280;

/**
 * The box a wall's item keeps, for what the board does with any item (what
 * is on screen, a marquee, fitting the view): its centre line's, grown by
 * half its thickness.
 */
export function wallBox(wall: WallPart): {
    x: number;
    y: number;
    width: number;
    height: number;
} {
    const half = wall.thickness / 2;
    const x = Math.min(wall.a.x, wall.b.x) - half;
    const y = Math.min(wall.a.y, wall.b.y) - half;

    return {
        x,
        y,
        width: Math.abs(wall.b.x - wall.a.x) + wall.thickness,
        height: Math.abs(wall.b.y - wall.a.y) + wall.thickness,
    };
}

/**
 * Where an opening may sit on its wall: kept off the wall's ends by half its
 * width and a little more, so a door never hangs past a corner.
 */
export function clampAt(wall: WallPart, width: number, at: number): number {
    const l = wallLength(wall);
    const margin = width / 2 + Math.min(wall.thickness / 2, 10);

    if (l <= margin * 2) {
        return l / 2;
    }

    return Math.min(l - margin, Math.max(margin, at));
}

// --------------------------------------------------------- Sizes to start at

/** A door as one starts: 80 cm, 2.0 m tall, a single leaf. */
export const DOOR = { width: 80, height: 200, sill: 0 };
/** A window as one starts: 1.2 m wide, 1.2 m tall, its sill at 90 cm. */
export const WINDOW = { width: 120, height: 120, sill: 90 };

/** The steepest a stair is drawn: a riser no taller than this, board units. */
export const MAX_RISER = 18;

// ---------------------------------------------------------------- Fences

/** A piece standing along a line from a to b, its middle on it: a run's box, turned. */
function boxAlong(
    a: Point,
    b: Point,
    depth: number,
): { x: number; y: number; width: number; rotation: number } {
    const turn = Math.atan2(b.y - a.y, b.x - a.x);
    const half = depth / 2;

    return {
        x: a.x + half * Math.sin(turn),
        y: a.y - half * Math.cos(turn),
        width: length(a, b),
        rotation: (turn * 180) / Math.PI,
    };
}

/**
 * Fences and their gates as the pieces they are built, sent out and checked
 * as: each fence's runs between its gates -- a fence piece, or a hedge -- and
 * each gate, a sliding or a swing gate, across its gap. The runs are made up
 * here, not kept: their ids are the fence's with the run's number.
 */
export function fenceRuns(fences: Fence[], gates: Gate[]): Furniture[] {
    const runs: Furniture[] = [];

    for (const fence of fences) {
        const part = fence.plan;
        const style = fenceStyleOf(part);
        const tall = part.height ?? FENCES[style].height;
        const total = wallLength(part);
        const on = gates
            .filter((gate) => gate.plan.wall === fence.id)
            .map((gate) => ({
                gate,
                from: Math.max(0, gate.plan.at - gate.plan.width / 2),
                to: Math.min(total, gate.plan.at + gate.plan.width / 2),
            }))
            .sort((m, n) => m.from - n.from);
        let from = 0;
        let k = 0;
        const run = (start: number, end: number) => {
            if (end - start < 5) {
                return;
            }

            runs.push({
                id: `${fence.id}~${k++}`,
                kind: 'furniture',
                ...boxAlong(
                    pointAlong(part, start),
                    pointAlong(part, end),
                    part.thickness,
                ),
                height: part.thickness,
                text: '',
                plan: {
                    storey: part.storey,
                    piece: style === 'hedge' ? 'hedge' : 'fence',
                    height: tall,
                },
            });
        };

        for (const { gate, from: gapFrom, to: gapTo } of on) {
            run(from, gapFrom);
            from = Math.max(from, gapTo);
            // The gate across its gap; a sliding gate's motor at its hinge end
            const flipped = gate.plan.hinge === 'a';
            const piece =
                gate.plan.style === 'swing' ? 'swing-gate' : 'sliding-gate';
            const depth =
                piece === 'sliding-gate' ? 30 : Math.max(part.thickness, 8);
            // A sliding gate's frame spans its gap; its motor stands past it
            const motor = piece === 'sliding-gate' ? 50 : 0;
            const [a, b] = flipped
                ? [pointAlong(part, gapTo), pointAlong(part, gapFrom - motor)]
                : [pointAlong(part, gapFrom), pointAlong(part, gapTo + motor)];
            runs.push({
                id: gate.id,
                kind: 'furniture',
                ...boxAlong(a, b, depth),
                height: depth,
                text: '',
                plan: {
                    storey: part.storey,
                    piece,
                    height: gate.plan.height,
                },
            });
        }

        run(from, total);
    }

    return runs;
}
