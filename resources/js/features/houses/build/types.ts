// What a built house is made of, as the rest of the 3D reads it (the stage,
// the walker, the views), and the storey being built as its parts share it.
import type { Box3, Group, Mesh } from 'three';
import type {
    Polygon,
    RoomShape,
    StoreyShape,
} from '@/features/floorplans/geometry';
import type { Point, Storey, StoreyPieces } from '@/features/floorplans/model';
import type { HouseMaterials } from '../materials';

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

/** One storey as it is being built: what each part of it reads. */
export type Level = {
    storey: Storey;
    index: number;
    /** Its elevation, board units. */
    e: number;
    upper: Storey | null;
    pieces: StoreyPieces;
    shape: StoreyShape;
    group: Group;
    /** A part's name, after the storey's. */
    label: (what: string) => string;
    /** Where its walls stop, board units. */
    top: number;
    /** Holes in its floor (stairs up into it, voids, lift shafts) and in its ceilings. */
    holesIn: Polygon[];
    holesUp: Polygon[];
    rooms: { shape: RoomShape; metres: Polygon; islands: Polygon[] }[];
    onFloor: (
        p: Point,
        room: { metres: Polygon; islands: Polygon[] },
    ) => boolean;
    roomAt: (p: Point) => RoomShape | null;
    inFootprint: (p: Point) => boolean;
    /** Its footprint, plan metres. */
    footprint: Polygon[];
};
