// Sample houses to start a plan from (#140), each laid out from typical
// proportions and sized to Thailand's usual rules (a bedroom of 8 m² and
// 2.5 m across, a corridor of 1 m, a stair's risers under 20 cm): a Bangkok
// condo, a two-bedroom flat, a Thai house of one storey, a house of three
// bedrooms, and a Thai townhouse of two storeys. They are written as rooms
// on their walls' centre lines in metres, north up and the front to the
// south, and made into walls, doors, windows, stairs and furniture by
// `sampleItems`: walls where rooms meet (inside ones) or face out (outside
// ones), none where two rooms are said to be open to each other.
import { pieceOf } from './furniture';
import type { PlanItem, PlanSettings, RoomUse, Storey } from './model';
import { DOOR, PLAN_DEFAULTS, project, wallBox } from './model';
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

const G = (
    id = 'ground',
    name = 'Ground floor',
    elevation = 0,
    height = 300,
): Storey => ({ id, name, elevation, height });

export const SAMPLES: Sample[] = [
    {
        id: 'condo-1bed',
        title: 'Condo, 1 bedroom (33 m²)',
        about: 'A Bangkok condo unit: living room, bedroom, kitchen by the door, bathroom and a balcony.',
        settings: { roof: { ...PLAN_DEFAULTS.roof, kind: 'flat' } },
        storeys: [
            {
                storey: G('ground', 'Unit', 0, 280),
                rooms: [
                    {
                        name: 'Living room',
                        use: 'living',
                        rect: [0, 0, 3.2, 3.6],
                        floor: 'vinyl',
                    },
                    {
                        name: 'Bedroom',
                        use: 'bedroom',
                        rect: [3.2, 0, 6.0, 3.6],
                        floor: 'wood',
                    },
                    {
                        name: 'Kitchen',
                        use: 'kitchen',
                        rect: [0, 3.6, 4.2, 5.5],
                        floor: 'tile',
                    },
                    {
                        name: 'Bathroom',
                        use: 'bathroom',
                        rect: [4.2, 3.6, 6.0, 5.5],
                        floor: 'tile',
                    },
                    {
                        name: 'Balcony',
                        use: 'balcony',
                        rect: [0, -1.5, 3.2, 0],
                        floor: 'tile',
                        outdoor: 'balcony',
                    },
                ],
                open: [[0, 3.6, 3.2, 3.6]],
                openings: [
                    { door: true, at: [3.5, 5.5], width: 0.9, into: 'Kitchen' },
                    { door: true, at: [3.7, 3.6], width: 0.8, into: 'Bedroom' },
                    {
                        door: true,
                        at: [4.2, 4.55],
                        width: 0.7,
                        into: 'Bathroom',
                    },
                    {
                        door: true,
                        at: [1.6, 0],
                        width: 2.0,
                        height: 2.1,
                        style: 'double-sliding',
                    },
                    { at: [4.6, 0], width: 1.6, sill: 0.6 },
                ],
                furniture: [
                    { piece: 'sofa-2', at: [1.6, 2.9], turn: 180 },
                    { piece: 'coffee-table', at: [1.6, 2.0] },
                    { piece: 'tv-unit', at: [1.6, 0.35] },
                    { piece: 'bed-queen', at: [4.6, 2.5], turn: 180 },
                    { piece: 'wardrobe', at: [5.6, 1.0], turn: 270 },
                    { piece: 'counter', at: [1.0, 5.15], turn: 180 },
                    { piece: 'fridge', at: [2.5, 5.1], turn: 180 },
                    { piece: 'toilet', at: [5.6, 5.05], turn: 180 },
                    { piece: 'basin', at: [5.0, 5.2], turn: 180 },
                ],
            },
        ],
    },
    {
        id: 'flat-2bed',
        title: 'Flat, 2 bedrooms (70 m²)',
        about: 'A two-bedroom apartment: living and dining room, kitchen, two bedrooms, a bathroom and a balcony.',
        settings: { roof: { ...PLAN_DEFAULTS.roof, kind: 'flat' } },
        storeys: [
            {
                storey: G('ground', 'Flat', 0, 280),
                rooms: [
                    {
                        name: 'Living room',
                        use: 'living',
                        rect: [0, 0, 5.2, 4.0],
                        floor: 'wood',
                    },
                    {
                        name: 'Main bedroom',
                        use: 'bedroom',
                        rect: [5.2, 0, 10.0, 4.0],
                        floor: 'wood',
                    },
                    {
                        name: 'Kitchen',
                        use: 'kitchen',
                        rect: [0, 4.0, 2.6, 7.0],
                        floor: 'tile',
                    },
                    {
                        name: 'Entrance',
                        use: 'hall',
                        rect: [2.6, 4.0, 4.0, 7.0],
                        floor: 'tile',
                    },
                    {
                        name: 'Corridor',
                        use: 'hall',
                        rect: [4.0, 4.0, 6.2, 5.2],
                        floor: 'wood',
                    },
                    {
                        name: 'Bathroom',
                        use: 'bathroom',
                        rect: [4.0, 5.2, 6.2, 7.0],
                        floor: 'tile',
                    },
                    {
                        name: 'Bedroom 2',
                        use: 'bedroom',
                        rect: [6.2, 4.0, 10.0, 7.0],
                        floor: 'wood',
                    },
                    {
                        name: 'Balcony',
                        use: 'balcony',
                        rect: [0, -1.5, 5.2, 0],
                        floor: 'tile',
                        outdoor: 'balcony',
                    },
                ],
                open: [
                    [2.6, 4.0, 4.0, 4.0],
                    [4.0, 4.0, 4.0, 5.2],
                    [0.5, 4.0, 2.1, 4.0],
                ],
                openings: [
                    {
                        door: true,
                        at: [3.3, 7.0],
                        width: 0.9,
                        into: 'Entrance',
                    },
                    {
                        door: true,
                        at: [5.7, 4.0],
                        width: 0.8,
                        into: 'Main bedroom',
                    },
                    {
                        door: true,
                        at: [5.1, 5.2],
                        width: 0.7,
                        into: 'Bathroom',
                    },
                    {
                        door: true,
                        at: [6.2, 4.6],
                        width: 0.8,
                        into: 'Bedroom 2',
                    },
                    {
                        door: true,
                        at: [2.6, 0],
                        width: 2.4,
                        height: 2.1,
                        style: 'double-sliding',
                    },
                    { at: [7.6, 0], width: 1.8, sill: 0.9 },
                    { at: [10.0, 2.0], width: 1.2, sill: 0.9 },
                    { at: [10.0, 5.5], width: 1.2, sill: 0.9 },
                    { at: [0, 5.5], width: 1.0, sill: 1.1 },
                ],
                furniture: [
                    { piece: 'sofa-3', at: [2.0, 2.9], turn: 180 },
                    { piece: 'coffee-table', at: [2.0, 2.0] },
                    { piece: 'tv-unit', at: [2.0, 0.35] },
                    { piece: 'dining-4', at: [4.1, 2.9], turn: 90 },
                    { piece: 'bed-king', at: [7.6, 2.8], turn: 180 },
                    { piece: 'nightstand', at: [6.3, 3.6] },
                    { piece: 'nightstand', at: [8.9, 3.6] },
                    { piece: 'wardrobe', at: [9.6, 1.2], turn: 270 },
                    { piece: 'counter', at: [0.4, 5.6], turn: 90 },
                    { piece: 'fridge', at: [2.0, 6.55], turn: 180 },
                    { piece: 'bed-single', at: [8.0, 5.9], turn: 270 },
                    { piece: 'desk', at: [6.95, 5.0], turn: 90 },
                    { piece: 'toilet', at: [5.75, 6.55], turn: 180 },
                    { piece: 'basin', at: [4.5, 6.7], turn: 180 },
                    { piece: 'shower', at: [4.55, 5.75] },
                ],
            },
        ],
    },
    {
        id: 'thai-house',
        title: 'Thai house, 2 bedrooms (72 m²)',
        about: 'A single-storey Thai house: living and dining room, a Thai kitchen with a back door, two bedrooms, a bathroom, a hip roof.',
        settings: {
            roof: {
                kind: 'hip',
                pitch: 30,
                overhang: 100,
                finish: 'tile',
                along: 'auto',
            },
            raised: 50,
        },
        storeys: [
            {
                storey: G('ground', 'Ground floor', 0, 300),
                rooms: [
                    {
                        name: 'Living room',
                        use: 'living',
                        rect: [0, 0, 4.6, 6.0],
                        floor: 'tile',
                    },
                    {
                        name: 'Kitchen',
                        use: 'kitchen',
                        rect: [0, 6.0, 4.6, 9.0],
                        floor: 'tile',
                    },
                    {
                        name: 'Bedroom 2',
                        use: 'bedroom',
                        rect: [4.6, 0, 8.0, 3.4],
                        floor: 'wood',
                    },
                    {
                        name: 'Hall',
                        use: 'hall',
                        rect: [4.6, 3.4, 6.0, 5.4],
                        floor: 'tile',
                    },
                    {
                        name: 'Bathroom',
                        use: 'bathroom',
                        rect: [6.0, 3.4, 8.0, 5.4],
                        floor: 'tile',
                    },
                    {
                        name: 'Main bedroom',
                        use: 'bedroom',
                        rect: [4.6, 5.4, 8.0, 9.0],
                        floor: 'wood',
                    },
                ],
                open: [[4.6, 3.4, 4.6, 5.4]],
                openings: [
                    {
                        door: true,
                        at: [2.3, 0],
                        width: 1.6,
                        style: 'double',
                        into: 'Living room',
                    },
                    { door: true, at: [2.3, 6.0], width: 0.8, into: 'Kitchen' },
                    { door: true, at: [3.8, 9.0], width: 0.8, into: 'Kitchen' },
                    {
                        door: true,
                        at: [5.3, 3.4],
                        width: 0.8,
                        into: 'Bedroom 2',
                    },
                    {
                        door: true,
                        at: [5.3, 5.4],
                        width: 0.8,
                        into: 'Main bedroom',
                    },
                    {
                        door: true,
                        at: [6.0, 4.4],
                        width: 0.7,
                        into: 'Bathroom',
                    },
                    {
                        at: [0, 3.0],
                        width: 1.8,
                        sill: 0.9,
                        style: 'double-casement',
                    },
                    { at: [0.9, 0], width: 1.0, sill: 0.9, style: 'casement' },
                    {
                        at: [6.3, 0],
                        width: 1.5,
                        sill: 0.9,
                        style: 'double-casement',
                    },
                    {
                        at: [8.0, 1.7],
                        width: 1.0,
                        sill: 0.9,
                        style: 'casement',
                    },
                    {
                        at: [8.0, 7.2],
                        width: 1.5,
                        sill: 0.9,
                        style: 'double-casement',
                    },
                    {
                        at: [6.3, 9.0],
                        width: 1.0,
                        sill: 0.9,
                        style: 'casement',
                    },
                    { at: [8.0, 4.4], width: 0.6, sill: 1.5, style: 'awning' },
                    { at: [0, 7.5], width: 1.2, sill: 1.05, style: 'sliding' },
                ],
                furniture: [
                    { piece: 'sofa-3', at: [2.3, 4.2], turn: 180 },
                    { piece: 'armchair', at: [0.7, 3.0], turn: 90 },
                    { piece: 'coffee-table', at: [2.3, 3.2] },
                    { piece: 'tv-unit', at: [2.3, 1.9] },
                    { piece: 'dining-4', at: [2.3, 7.3] },
                    { piece: 'counter', at: [0.4, 8.0], turn: 90 },
                    { piece: 'stove', at: [1.4, 8.6], turn: 180 },
                    { piece: 'sink', at: [2.3, 8.6], turn: 180 },
                    { piece: 'fridge', at: [4.1, 6.5], turn: 270 },
                    { piece: 'bed-queen', at: [6.5, 1.3] },
                    { piece: 'wardrobe', at: [7.6, 2.4], turn: 270 },
                    { piece: 'bed-king', at: [6.6, 7.6], turn: 180 },
                    { piece: 'wardrobe', at: [5.4, 5.85] },
                    { piece: 'toilet', at: [7.6, 3.85], turn: 270 },
                    { piece: 'basin', at: [7.65, 5.0], turn: 270 },
                    { piece: 'shower', at: [6.6, 3.95] },
                ],
            },
        ],
    },
    {
        id: 'house-3bed',
        title: 'House, 3 bedrooms (102 m²)',
        about: 'A single-storey family house: open living and kitchen, three bedrooms, the main one with its own bathroom, laundry and a gable roof.',
        settings: {
            roof: {
                kind: 'gable',
                pitch: 30,
                overhang: 60,
                finish: 'tile',
                along: 'x',
            },
        },
        storeys: [
            {
                storey: G('ground', 'Ground floor', 0, 300),
                rooms: [
                    {
                        name: 'Living room',
                        use: 'living',
                        rect: [0, 0, 5.0, 5.0],
                        floor: 'wood',
                    },
                    {
                        name: 'Kitchen',
                        use: 'kitchen',
                        rect: [0, 5.0, 5.0, 8.5],
                        floor: 'tile',
                    },
                    {
                        name: 'Corridor',
                        use: 'hall',
                        rect: [5.0, 3.8, 12.0, 5.0],
                        floor: 'wood',
                    },
                    {
                        name: 'Bedroom 2',
                        use: 'bedroom',
                        rect: [5.0, 0, 8.4, 3.8],
                        floor: 'wood',
                    },
                    {
                        name: 'Bedroom 3',
                        use: 'bedroom',
                        rect: [8.4, 0, 12.0, 3.8],
                        floor: 'wood',
                    },
                    {
                        name: 'Bathroom',
                        use: 'bathroom',
                        rect: [5.0, 5.0, 7.2, 7.0],
                        floor: 'tile',
                    },
                    {
                        name: 'Laundry',
                        use: 'laundry',
                        rect: [5.0, 7.0, 7.2, 8.5],
                        floor: 'tile',
                    },
                    {
                        name: 'Ensuite',
                        use: 'bathroom',
                        rect: [7.2, 5.0, 9.0, 8.5],
                        floor: 'tile',
                    },
                    {
                        name: 'Main bedroom',
                        use: 'bedroom',
                        rect: [9.0, 5.0, 12.0, 8.5],
                        floor: 'wood',
                    },
                ],
                open: [
                    [0, 5.0, 5.0, 5.0],
                    [5.0, 3.8, 5.0, 5.0],
                ],
                openings: [
                    {
                        door: true,
                        at: [3.5, 0],
                        width: 1.0,
                        into: 'Living room',
                    },
                    {
                        door: true,
                        at: [7.8, 3.8],
                        width: 0.8,
                        into: 'Bedroom 2',
                    },
                    {
                        door: true,
                        at: [9.0, 3.8],
                        width: 0.8,
                        into: 'Bedroom 3',
                    },
                    {
                        door: true,
                        at: [6.1, 5.0],
                        width: 0.7,
                        into: 'Bathroom',
                    },
                    {
                        door: true,
                        at: [9.6, 5.0],
                        width: 0.8,
                        into: 'Main bedroom',
                    },
                    { door: true, at: [9.0, 7.6], width: 0.7, into: 'Ensuite' },
                    {
                        door: true,
                        at: [5.0, 7.75],
                        width: 0.8,
                        into: 'Laundry',
                    },
                    { door: true, at: [6.1, 8.5], width: 0.8, into: 'Laundry' },
                    { at: [1.5, 0], width: 2.0, sill: 0.5, style: 'sliding' },
                    { at: [0, 2.5], width: 1.5, sill: 0.9 },
                    { at: [2.5, 8.5], width: 1.2, sill: 1.05 },
                    { at: [0, 6.75], width: 1.2, sill: 0.9 },
                    { at: [6.7, 0], width: 1.5, sill: 0.9 },
                    { at: [10.2, 0], width: 1.5, sill: 0.9 },
                    { at: [12.0, 1.9], width: 1.0, sill: 0.9 },
                    { at: [12.0, 6.75], width: 1.5, sill: 0.9 },
                    { at: [10.5, 8.5], width: 1.2, sill: 0.9 },
                    { at: [8.1, 8.5], width: 0.6, sill: 1.5, style: 'awning' },
                    { at: [12.0, 4.4], width: 0.8, sill: 0.9 },
                ],
                furniture: [
                    { piece: 'sofa-3', at: [2.5, 3.0], turn: 180 },
                    { piece: 'armchair', at: [0.65, 1.9], turn: 90 },
                    { piece: 'coffee-table', at: [2.5, 2.0] },
                    { piece: 'tv-unit', at: [2.5, 0.35] },
                    { piece: 'dining-6', at: [2.5, 6.3] },
                    { piece: 'counter', at: [1.2, 8.1], turn: 180 },
                    { piece: 'sink', at: [2.5, 8.1], turn: 180 },
                    { piece: 'stove', at: [3.4, 8.1], turn: 180 },
                    { piece: 'fridge', at: [4.5, 8.0], turn: 180 },
                    { piece: 'bed-queen', at: [6.7, 2.6], turn: 180 },
                    { piece: 'bed-queen', at: [10.2, 2.6], turn: 180 },
                    { piece: 'bed-king', at: [10.7, 6.9], turn: 270 },
                    { piece: 'toilet', at: [6.75, 5.4] },
                    { piece: 'bathtub', at: [6.1, 6.55] },
                    { piece: 'washer', at: [5.4, 8.1], turn: 180 },
                    { piece: 'shower', at: [8.5, 5.55] },
                    { piece: 'toilet', at: [7.55, 8.05], turn: 180 },
                    { piece: 'basin', at: [8.6, 8.15], turn: 180 },
                ],
            },
        ],
    },
    {
        id: 'townhouse',
        title: 'Townhouse, 2 storeys (100 m²)',
        about: 'A Thai townhouse on a 4 × 20 m lot: living, dining, kitchen and WC below; a stair up to two bedrooms, a bathroom and a study. No windows in the party walls.',
        settings: {
            roof: {
                kind: 'gable',
                pitch: 25,
                overhang: 80,
                finish: 'tile',
                along: 'x',
            },
            raised: 30,
        },
        storeys: [
            {
                storey: G('ground', 'Ground floor', 0, 300),
                rooms: [
                    {
                        name: 'Living room',
                        use: 'living',
                        rect: [0, 0, 4.0, 5.0],
                        floor: 'tile',
                    },
                    {
                        name: 'Dining',
                        use: 'dining',
                        rect: [0, 5.0, 2.9, 8.75],
                        floor: 'tile',
                    },
                    {
                        name: 'Stair',
                        use: 'hall',
                        rect: [2.9, 5.0, 4.0, 8.75],
                        floor: 'tile',
                    },
                    {
                        name: 'Kitchen',
                        use: 'kitchen',
                        rect: [0, 8.75, 2.6, 12.5],
                        floor: 'tile',
                    },
                    {
                        name: 'WC',
                        use: 'toilet',
                        rect: [2.6, 8.75, 4.0, 10.75],
                        floor: 'tile',
                    },
                    {
                        name: 'Laundry',
                        use: 'laundry',
                        rect: [2.6, 10.75, 4.0, 12.5],
                        floor: 'tile',
                    },
                ],
                open: [
                    [0, 5.0, 4.0, 5.0],
                    [2.9, 5.0, 2.9, 8.75],
                    [2.6, 10.75, 4.0, 10.75],
                    [2.6, 10.75, 2.6, 12.5],
                ],
                openings: [
                    {
                        door: true,
                        at: [0.9, 0],
                        width: 0.9,
                        height: 2.1,
                        into: 'Living room',
                    },
                    {
                        door: true,
                        at: [1.3, 8.75],
                        width: 0.8,
                        into: 'Kitchen',
                    },
                    { door: true, at: [2.6, 9.75], width: 0.7, into: 'WC' },
                    {
                        door: true,
                        at: [0.8, 12.5],
                        width: 0.8,
                        into: 'Kitchen',
                    },
                    { at: [2.8, 0], width: 1.8, sill: 0.5, style: 'sliding' },
                    { at: [1.9, 12.5], width: 0.8, sill: 1.1 },
                    { at: [3.3, 12.5], width: 0.8, sill: 1.4, style: 'awning' },
                ],
                stairs: [
                    { rect: [2.95, 5.0, 3.95, 8.75], climbs: 'N', risers: 16 },
                ],
                furniture: [
                    { piece: 'sofa-3', at: [1.4, 3.6], turn: 180 },
                    { piece: 'coffee-table', at: [1.4, 2.6] },
                    { piece: 'tv-unit', at: [1.4, 0.35] },
                    { piece: 'dining-4', at: [1.45, 6.9], turn: 90 },
                    { piece: 'counter', at: [0.4, 10.6], turn: 90 },
                    { piece: 'stove', at: [1.5, 12.1], turn: 180 },
                    { piece: 'fridge', at: [2.2, 9.25], turn: 270 },
                    { piece: 'toilet', at: [3.6, 9.3], turn: 270 },
                    { piece: 'washer', at: [3.6, 12.1], turn: 180 },
                    { piece: 'car', at: [2.0, -2.6], turn: 0 },
                ],
            },
            {
                storey: G('upper', 'Upper floor', 300, 300),
                rooms: [
                    {
                        name: 'Main bedroom',
                        use: 'bedroom',
                        rect: [0, 0, 4.0, 4.6],
                        floor: 'wood',
                    },
                    {
                        name: 'Balcony',
                        use: 'balcony',
                        rect: [0, -1.2, 4.0, 0],
                        floor: 'tile',
                        outdoor: 'balcony',
                    },
                    {
                        name: 'Corridor',
                        use: 'hall',
                        rect: [0, 4.6, 1.1, 9.75],
                        floor: 'wood',
                    },
                    {
                        name: 'Bathroom',
                        use: 'bathroom',
                        rect: [1.1, 4.6, 2.9, 6.8],
                        floor: 'tile',
                    },
                    {
                        name: 'Study',
                        use: 'office',
                        rect: [1.1, 6.8, 2.9, 8.75],
                        floor: 'wood',
                    },
                    {
                        name: 'Stair',
                        use: 'hall',
                        rect: [2.9, 4.6, 4.0, 8.75],
                        floor: 'wood',
                    },
                    {
                        name: 'Landing',
                        use: 'hall',
                        rect: [1.1, 8.75, 4.0, 9.75],
                        floor: 'wood',
                    },
                    {
                        name: 'Bedroom 2',
                        use: 'bedroom',
                        rect: [0, 9.75, 4.0, 12.5],
                        floor: 'wood',
                    },
                ],
                open: [
                    [1.1, 8.75, 1.1, 9.75],
                    [2.9, 8.75, 4.0, 8.75],
                ],
                openings: [
                    {
                        door: true,
                        at: [0.6, 4.6],
                        width: 0.8,
                        into: 'Main bedroom',
                    },
                    {
                        door: true,
                        at: [1.1, 5.7],
                        width: 0.7,
                        into: 'Bathroom',
                    },
                    { door: true, at: [1.1, 7.8], width: 0.7, into: 'Study' },
                    {
                        door: true,
                        at: [2.0, 9.75],
                        width: 0.8,
                        into: 'Bedroom 2',
                    },
                    {
                        door: true,
                        at: [2.0, 0],
                        width: 2.0,
                        height: 2.1,
                        style: 'double-sliding',
                    },
                    { at: [2.0, 12.5], width: 1.8, sill: 0.9 },
                ],
                furniture: [
                    { piece: 'bed-queen', at: [2.0, 3.2], turn: 180 },
                    { piece: 'nightstand', at: [0.6, 3.95] },
                    { piece: 'nightstand', at: [3.4, 3.95] },
                    { piece: 'wardrobe', at: [3.6, 1.3], turn: 270 },
                    { piece: 'bed-single', at: [2.0, 11.4], turn: 90 },
                    { piece: 'desk', at: [2.0, 8.3], turn: 180 },
                    { piece: 'toilet', at: [2.5, 5.0], turn: 270 },
                    { piece: 'basin', at: [1.45, 6.4], turn: 90 },
                    { piece: 'shower', at: [2.4, 6.3] },
                ],
            },
        ],
    },
    {
        id: 'warehouse',
        title: 'Warehouse, 30 × 50 m',
        about: 'A self-storage warehouse: concrete walls 8 m high (room for two floors inside), a curved metal roof reaching 1.5 m past the walls, 6 columns spaced evenly along its 30 m front and back (in the walls, a small bump inside), metal sheet above the walls, and a 4 m roller shutter gate between the second and third columns. Nothing inside yet.',
        settings: {
            roof: {
                kind: 'arch',
                pitch: 15,
                overhang: 150,
                finish: 'metal',
                along: 'auto',
            },
            raised: 20,
            walls: {
                outside: 'concrete',
                inside: 'concrete',
                colour: '#d9d6d0',
                // Concrete to the walls' top; the ends under the roof in metal sheet
                above: 'metal',
            },
        },
        storeys: [
            {
                storey: G('ground', 'Warehouse', 0, 800),
                rooms: [
                    {
                        name: 'Warehouse',
                        use: 'storage',
                        rect: [0, 0, 30, 50],
                        floor: 'concrete',
                        open: true,
                    },
                ],
                openings: [
                    {
                        door: true,
                        at: [9, 0],
                        width: 4,
                        height: 5,
                        style: 'roller',
                        into: 'Warehouse',
                    },
                ],
                // Its piles: columns cast in the 30 m front and back walls,
                // spaced evenly -- hidden outside, a bump inside
                piers: [
                    { at: [15, 0], count: 6 },
                    { at: [15, 50], count: 6 },
                ],
            },
        ],
    },
];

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
