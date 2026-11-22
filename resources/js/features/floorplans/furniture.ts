// Furniture and fittings put on a plan, each at the size it really is (board
// units, a centimetre each): as wide as its item's box across, as deep as
// its box down, standing so tall. Sizes follow common Thai and European
// stock -- a 5 ft bed is 152 × 198 cm, a kitchen counter 60 cm deep and
// 90 cm high -- and each can be resized once placed. Its picture on the plan
// is a few lines drawn in its box, as plans draw furniture (the `look`, each
// shape in fractions of the box); its 3D is built from the same piece name
// (features/houses/furniture3d). `ifc` is the class it goes out as.
import SIZES from './pieces.json';

export type Look =
    | { r: [number, number, number, number]; round?: number; fill?: boolean }
    | { l: [number, number, number, number] }
    | { o: [number, number, number, number] }
    | { a: [number, number, number]; from: number; to: number };

export type Piece = {
    id: string;
    label: string;
    group: FurnitureGroup;
    width: number;
    depth: number;
    height: number;
    /** Off the floor: a wall cabinet hangs at 145 cm. */
    lift?: number;
    colour: string;
    /** IFC class it goes out as (IfcFurniture unless a fitting). */
    ifc:
        | 'IfcFurniture'
        | 'IfcSanitaryTerminal'
        | 'IfcElectricAppliance'
        | 'IfcFurnishingElement'
        | 'IfcColumn'
        | 'IfcEnergyConversionDevice'
        // any other IFC class, keeping the names above offered as you type
        | (string & {});
    look: Look[];
    /**
     * How it is put down: as it comes, clicked where it goes; "area" dragged
     * out to the size wanted (paving, a parking lot, a zone); "run" clicked
     * corner to corner along a line (a fence, a hedge) -- drawn by the plan's
     * fence tool, joined as walls are; "gate" dropped on a fence, a gap in it.
     */
    draw?: 'area' | 'run' | 'gate';
};

export type FurnitureGroup =
    | 'Bedroom'
    | 'Living'
    | 'Dining'
    | 'Kitchen'
    | 'Bathroom'
    | 'Office'
    | 'Building'
    | 'Storage'
    | 'Site';

export const FURNITURE_GROUPS: FurnitureGroup[] = [
    'Site',
    'Building',
    'Storage',
    'Office',
    'Living',
    'Bedroom',
    'Dining',
    'Kitchen',
    'Bathroom',
];

/** A zone: a named area of the plan, grouping what is in it; never built. */
export const ZONE = 'zone';

/**
 * Which way a piece faces. Unturned, its front looks south (down the plan,
 * +y): the side one stands or sits at, a sign's face, a camera's eye. Turned
 * clockwise: 90 faces west, 180 north, 270 east -- `turnFacing` says it.
 */
export const FACINGS = { south: 0, west: 90, north: 180, east: 270 } as const;
export type Facing = keyof typeof FACINGS;

/** The turn that makes a piece face a way. */
export const turnFacing = (facing: Facing): number => FACINGS[facing];

/** The way a piece faces, from how it is turned (to the nearest quarter). */
export const facingOf = (turn: number): Facing => {
    const quarter =
        ((Math.round((((turn % 360) + 360) % 360) / 90) % 4) + 4) % 4;

    return (['south', 'west', 'north', 'east'] as const)[quarter];
};

/** Pieces hung on a wall: their back on its face, their front into the room. */
export const WALL_HUNG = new Set([
    'wall-sign',
    'mirror',
    'whiteboard',
    'wall-screen',
    'cctv-camera',
    'light-line',
    'wall-cabinet',
    'artwork',
    'hand-dryer',
    'wall-light',
    'urinal',
]);

/** Seats: their front is the way the person on them faces. */
export const SEATS = new Set([
    'chair',
    'office-chair',
    'executive-chair',
    'bar-stool',
]);

/**
 * What one sits at, and on which side: a desk's seat is at its front (its
 * screen at the back); a shop's counter is the other way round -- its high
 * front faces the customers, the staff sit behind it.
 */
export const SEATED_AT: Record<string, 'front' | 'back'> = {
    desk: 'front',
    workstation: 'front',
    'monitor-wall': 'front',
    'reception-desk': 'back',
    'bar-counter': 'front',
};

/** What the walker dragged onto the plan carries: the 3D walks from where it lands. */
export const PLAN_WALKER = 'application/x-zyrenn-plan-walker';

/** What a piece dragged from the catalogue onto the plan carries: its id. */
export const PLAN_PIECE = 'application/x-zyrenn-plan-piece';

/** Whether a board's item is a zone. */
export const isZone = (item: { kind: string; plan?: unknown }): boolean =>
    item.kind === 'furniture' &&
    (item.plan as { piece?: string } | undefined)?.piece === ZONE;

// The few looks most pieces share
const box: Look = { r: [0, 0, 1, 1] };
const pillows = (n: number): Look[] =>
    Array.from({ length: n }, (_, i) => ({
        r: [0.06 + (i * 0.88) / n, 0.04, 0.88 / n - 0.04, 0.13] as [
            number,
            number,
            number,
            number,
        ],
        round: 4,
    }));
const bed = (n: number): Look[] => [
    { r: [0, 0, 1, 1], round: 3 },
    ...pillows(n),
    { l: [0, 0.3, 1, 0.3] },
    { l: [0.0, 0.3, 0.25, 0.45] },
];
const sofa = (seats: number): Look[] => [
    { r: [0, 0, 1, 1], round: 6 },
    { r: [0, 0, 1, 0.25], round: 4 },
    { r: [0, 0, 0.1, 1], round: 4 },
    { r: [0.9, 0, 0.1, 1], round: 4 },
    ...Array.from({ length: seats - 1 }, (_, i) => ({
        l: [
            0.1 + ((i + 1) * 0.8) / seats,
            0.25,
            0.1 + ((i + 1) * 0.8) / seats,
            1,
        ] as [number, number, number, number],
    })),
];
const chairAt = (x: number, y: number, w: number, h: number): Look => ({
    r: [x, y, w, h],
    round: 3,
});

// Each piece's size, name and class are shared with the server (pieces.json,
// read by App\Support\FloorPlan\Furniture); how it is drawn is here, by its id
const LOOKS: Record<string, Look[]> = {
    'sofa-3': sofa(3),
    'sofa-2': sofa(2),
    armchair: sofa(1),
    'coffee-table': [{ r: [0, 0, 1, 1], round: 4 }],
    'tv-unit': [box, { r: [0.2, 0.15, 0.6, 0.12], fill: true }],
    bookshelf: [box, { l: [0.33, 0, 0.33, 1] }, { l: [0.66, 0, 0.66, 1] }],
    rug: [{ r: [0, 0, 1, 1] }, { r: [0.05, 0.07, 0.9, 0.86] }],
    plant: [{ o: [0, 0, 1, 1] }, { o: [0.25, 0.25, 0.5, 0.5] }],
    'bed-king': bed(2),
    'bed-queen': bed(2),
    'bed-single': bed(1),
    nightstand: [box],
    wardrobe: [box, { l: [0.5, 0, 0.5, 1] }, { l: [0, 0.15, 1, 0.15] }],
    dresser: [box, chairAt(0.3, 1.1, 0.4, 0.8)],
    'dining-4': [
        box,
        chairAt(0.15, -0.5, 0.3, 0.45),
        chairAt(0.55, -0.5, 0.3, 0.45),
        chairAt(0.15, 1.05, 0.3, 0.45),
        chairAt(0.55, 1.05, 0.3, 0.45),
    ],
    'dining-6': [
        box,
        chairAt(0.08, -0.45, 0.22, 0.4),
        chairAt(0.39, -0.45, 0.22, 0.4),
        chairAt(0.7, -0.45, 0.22, 0.4),
        chairAt(0.08, 1.05, 0.22, 0.4),
        chairAt(0.39, 1.05, 0.22, 0.4),
        chairAt(0.7, 1.05, 0.22, 0.4),
    ],
    'round-table': [{ o: [0, 0, 1, 1] }],
    chair: [{ r: [0, 0, 1, 1], round: 3 }, { l: [0, 0.18, 1, 0.18] }],
    counter: [box, { l: [0.333, 0, 0.333, 1] }, { l: [0.666, 0, 0.666, 1] }],
    sink: [
        box,
        { r: [0.15, 0.15, 0.7, 0.65], round: 6 },
        { o: [0.46, 0.05, 0.08, 0.13] },
    ],
    stove: [
        box,
        { o: [0.1, 0.1, 0.35, 0.35] },
        { o: [0.55, 0.1, 0.35, 0.35] },
        { o: [0.1, 0.55, 0.35, 0.35] },
        { o: [0.55, 0.55, 0.35, 0.35] },
    ],
    fridge: [box, { l: [0, 0.12, 1, 0.12] }, { l: [0.2, 0.5, 0.8, 0.5] }],
    'wall-cabinet': [
        { r: [0, 0, 1, 1] },
        { l: [0, 0, 1, 1] },
        { l: [0, 1, 1, 0] },
    ],
    island: [box, { r: [0.05, 0.08, 0.9, 0.84] }],
    washer: [box, { o: [0.2, 0.25, 0.6, 0.6] }],
    toilet: [
        { r: [0.05, 0, 0.9, 0.28], round: 3 },
        { o: [0.1, 0.3, 0.8, 0.68] },
    ],
    basin: [{ r: [0, 0, 1, 1], round: 4 }, { o: [0.15, 0.2, 0.7, 0.65] }],
    // A counter, two basins set in it
    vanity: [box, { o: [0.12, 0.25, 0.3, 0.6] }, { o: [0.58, 0.25, 0.3, 0.6] }],
    mirror: [{ r: [0, 0, 1, 1], fill: true }],
    'hand-dryer': [{ r: [0, 0, 1, 1], fill: true, round: 3 }],
    bathtub: [
        { r: [0, 0, 1, 1], round: 4 },
        { r: [0.05, 0.1, 0.9, 0.8], round: 18 },
        { o: [0.08, 0.42, 0.05, 0.16] },
    ],
    shower: [
        box,
        { l: [0, 0, 1, 1] },
        { l: [0, 1, 1, 0] },
        { o: [0.42, 0.42, 0.16, 0.16] },
    ],
    desk: [box, chairAt(0.35, 0.95, 0.3, 0.55)],
    'office-chair': [{ o: [0, 0, 1, 1] }, { r: [0.15, 0, 0.7, 0.2], round: 3 }],
    // A desk with its screen at the back, its drawers under the right
    workstation: [
        box,
        { r: [0.32, 0.18, 0.36, 0.05], fill: true },
        { r: [0.34, 0.55, 0.32, 0.16] },
        { r: [0.66, 0.2, 0.26, 0.72] },
    ],
    'meeting-table': [{ r: [0, 0, 1, 1], round: 6 }],
    'executive-chair': [
        { o: [0, 0, 1, 1] },
        { r: [0.12, 0, 0.76, 0.24], round: 4 },
    ],
    'floor-lamp': [
        { o: [0, 0, 1, 1] },
        { o: [0.4, 0.4, 0.2, 0.2], fill: true },
    ],
    artwork: [{ r: [0, 0, 1, 1], fill: true }],
    credenza: [
        box,
        { l: [0.25, 0, 0.25, 1] },
        { l: [0.5, 0, 0.5, 1] },
        { l: [0.75, 0, 0.75, 1] },
    ],
    whiteboard: [{ r: [0, 0, 1, 1], fill: true }],
    'wall-screen': [{ r: [0, 0, 1, 1], fill: true }],
    // The high counter along its front, the work top behind it
    'reception-desk': [box, { l: [0, 0.7, 1, 0.7] }],
    // Screens along its back, the desk before them, a chair at it
    'monitor-wall': [
        box,
        { r: [0.05, 0.05, 0.9, 0.12], fill: true },
        chairAt(0.4, 0.95, 0.2, 0.35),
    ],
    // Small boxes to rent, four across, their doors along its front
    'locker-bank': [
        box,
        { l: [0.25, 0, 0.25, 1] },
        { l: [0.5, 0, 0.5, 1] },
        { l: [0.75, 0, 0.75, 1] },
        { r: [0, 0.85, 1, 0.15], fill: true },
    ],
    'filing-cabinet': [
        box,
        { l: [0, 0.33, 1, 0.33] },
        { l: [0, 0.66, 1, 0.66] },
    ],
    car: [
        { r: [0, 0, 1, 1], round: 30 },
        { r: [0.1, 0.25, 0.8, 0.2], round: 6 },
        { r: [0.1, 0.62, 0.8, 0.14], round: 6 },
    ],
    bollard: [{ o: [0, 0, 1, 1] }],
    'bollard-light': [
        { o: [0, 0, 1, 1] },
        { o: [0.3, 0.3, 0.4, 0.4], fill: true },
    ],
    'wall-sign': [{ r: [0, 0, 1, 1], fill: true }],
    cladding: [{ r: [0, 0, 1, 1], fill: true }],
    // Its slab off the wall, the rods back to it
    canopy: [box, { l: [0.05, 1, 0.15, 0] }, { l: [0.95, 1, 0.85, 0] }],
    'wall-light': [{ r: [0, 0, 1, 1], fill: true }],
    // Its landing at the back, the treads' edges across, an arrow up
    'entry-steps': [
        box,
        { l: [0, 0.55, 1, 0.55] },
        { l: [0, 0.7, 1, 0.7] },
        { l: [0, 0.85, 1, 0.85] },
        { l: [0.5, 0.95, 0.5, 0.2] },
        { l: [0.4, 0.32, 0.5, 0.2] },
        { l: [0.6, 0.32, 0.5, 0.2] },
    ],
    // Shelves seen from above: the back, the front edge, things on it
    'retail-shelf': [
        box,
        { r: [0, 0, 1, 0.12], fill: true },
        { l: [0.05, 0.6, 0.95, 0.6] },
    ],
    'stock-rack': [box, { l: [0, 0, 1, 1] }, { l: [0, 1, 1, 0] }],
    // Boxes seen from above, taped across
    'carton-stack': [
        box,
        { l: [0.33, 0, 0.33, 1] },
        { l: [0.66, 0, 0.66, 1] },
        { l: [0, 0.5, 1, 0.5] },
    ],
    // Its wire shelf, a castor at each corner
    'mobile-rack': [
        box,
        { l: [0.25, 0, 0.25, 1] },
        { l: [0.5, 0, 0.5, 1] },
        { l: [0.75, 0, 0.75, 1] },
        { o: [0, 0, 0.12, 0.25] },
        { o: [0.88, 0, 0.12, 0.25] },
        { o: [0, 0.75, 0.12, 0.25] },
        { o: [0.88, 0.75, 0.12, 0.25] },
    ],
    // Its cabinets across, a gap for each lane
    'speed-gate': [
        { r: [0, 0, 0.05, 1], fill: true },
        { r: [0.32, 0, 0.05, 1], fill: true },
        { r: [0.63, 0, 0.05, 1], fill: true },
        { r: [0.95, 0, 0.05, 1], fill: true },
        { l: [0, 0.5, 1, 0.5] },
    ],
    kiosk: [
        { r: [0, 0, 1, 1], round: 4 },
        { r: [0.1, 0.75, 0.8, 0.25], fill: true },
    ],
    'cctv-camera': [
        { r: [0.2, 0, 0.6, 0.3], fill: true },
        { r: [0.1, 0.3, 0.8, 0.7] },
    ],
    'access-pillar': [
        { r: [0, 0, 1, 1], round: 3 },
        { r: [0.15, 0.7, 0.7, 0.3], fill: true },
    ],
    'light-line': [{ r: [0, 0, 1, 1], fill: true }],
    // Its posts along a line
    fence: [
        { l: [0, 0.5, 1, 0.5] },
        { r: [0, 0.2, 0.01, 0.6], fill: true },
        { r: [0.99, 0.2, 0.01, 0.6], fill: true },
    ],
    // A charger: its pillar, its screen on the face
    'ev-charger': [box, { r: [0.15, 0.6, 0.7, 0.3], fill: true }],
    // A pole, and its arm out to the camera
    'camera-pole': [{ o: [0.1, 0.1, 0.8, 0.8] }, { l: [0.5, 0.5, 0.5, 1] }],
    // Two leaves meeting in the middle, each swinging
    'swing-gate': [
        { r: [0, 0, 0.03, 1], fill: true },
        { r: [0.97, 0, 0.03, 1], fill: true },
        { l: [0.03, 0.5, 0.97, 0.5] },
        { l: [0.5, 0, 0.5, 1] },
    ],
    // The gate's frame and its motor at the closing end
    'sliding-gate': [
        { r: [0, 0.35, 0.93, 0.3] },
        { r: [0.94, 0, 0.06, 1], fill: true },
    ],
    // Its kerbs along the sides, an arrow up to the door
    ramp: [
        box,
        { l: [0.06, 0, 0.06, 1] },
        { l: [0.94, 0, 0.94, 1] },
        { l: [0.5, 0.92, 0.5, 0.1] },
        { l: [0.42, 0.2, 0.5, 0.1] },
        { l: [0.58, 0.2, 0.5, 0.1] },
    ],
    'floor-zone': [
        { r: [0, 0, 1, 1] },
        { r: [0.06, 0.06, 0.88, 0.88] },
        { l: [0.06, 0.06, 0.94, 0.94] },
        { l: [0.06, 0.94, 0.94, 0.06] },
    ],
    forklift: [
        { r: [0.05, 0.25, 0.9, 0.75], round: 4 },
        { r: [0.15, 0, 0.12, 0.3] },
        { r: [0.73, 0, 0.12, 0.3] },
    ],
    'goods-lift': [
        { r: [0, 0, 1, 1], fill: false },
        { l: [0, 0, 1, 1] },
        { l: [0, 1, 1, 0] },
        { r: [0.1, 0.9, 0.8, 0.1], fill: true },
    ],
    tree: [
        { o: [0, 0, 1, 1] },
        { o: [0.2, 0.2, 0.6, 0.6] },
        { o: [0.45, 0.45, 0.1, 0.1] },
    ],
    planter: [
        { r: [0, 0, 1, 1], round: 4 },
        { o: [0.1, 0.15, 0.3, 0.7] },
        { o: [0.6, 0.15, 0.3, 0.7] },
    ],
    'parking-bay': [
        { l: [0, 0, 0, 1] },
        { l: [1, 0, 1, 1] },
        { l: [0, 1, 1, 1] },
    ],
    paving: [{ r: [0, 0, 1, 1] }],
    // Grass: a few tufts across it
    lawn: [
        { r: [0, 0, 1, 1] },
        { l: [0.2, 0.3, 0.24, 0.22] },
        { l: [0.6, 0.25, 0.64, 0.17] },
        { l: [0.35, 0.7, 0.39, 0.62] },
        { l: [0.75, 0.68, 0.79, 0.6] },
    ],
    // Clipped bushes in a row
    hedge: [{ r: [0, 0.1, 1, 0.8], round: 20 }],
    zone: [],
    sign: [{ r: [0, 0, 1, 1], fill: true }],
    // A column, cut through, filled as a plan fills what it cuts
    column: [{ r: [0, 0, 1, 1], fill: true }],
    'concrete-column': [{ r: [0, 0, 1, 1], fill: true }],
    'shoe-cabinet': [box, { l: [0.5, 0, 0.5, 1] }],
    'swimming-pool': [
        { r: [0, 0, 1, 1], round: 8 },
        { r: [0.06, 0.03, 0.88, 0.94], round: 4 },
        { l: [0.35, 0.06, 0.65, 0.06] },
        { l: [0.35, 0.1, 0.65, 0.1] },
        { l: [0.35, 0.14, 0.65, 0.14] },
    ],
    'sun-lounger': [
        { r: [0, 0, 1, 1], round: 4 },
        { r: [0.08, 0.05, 0.84, 0.28], round: 2 },
        { l: [0.08, 0.45, 0.92, 0.45] },
        { l: [0.08, 0.6, 0.92, 0.6] },
        { l: [0.08, 0.75, 0.92, 0.75] },
    ],
    'bar-counter': [
        box,
        { l: [0.05, 0.82, 0.95, 0.82] },
        { l: [0.05, 0.2, 0.95, 0.2] },
    ],
    'bar-stool': [{ o: [0, 0, 1, 1] }, { o: [0.25, 0.25, 0.5, 0.5] }],
    treadmill: [
        { r: [0, 0.12, 1, 0.88], round: 4 },
        { r: [0.15, 0.18, 0.7, 0.76] },
        { r: [0.05, 0.02, 0.9, 0.12], round: 2, fill: true },
        { l: [0.1, 0.12, 0.1, 0.55] },
        { l: [0.9, 0.12, 0.9, 0.55] },
    ],
    'solar-panel': [
        box,
        { l: [0.166, 0, 0.166, 1] },
        { l: [0.333, 0, 0.333, 1] },
        { l: [0.5, 0, 0.5, 1] },
        { l: [0.666, 0, 0.666, 1] },
        { l: [0.833, 0, 0.833, 1] },
        { l: [0, 0.5, 1, 0.5] },
    ],
    urinal: [
        { r: [0.05, 0, 0.9, 0.15], fill: true },
        { r: [0, 0.12, 1, 0.88], round: 6 },
        { o: [0.18, 0.25, 0.64, 0.6] },
    ],
    'server-rack': [
        box,
        { r: [0.05, 0.88, 0.9, 0.1], fill: true },
        { l: [0.1, 0.2, 0.9, 0.2] },
        { l: [0.1, 0.4, 0.9, 0.4] },
        { l: [0.1, 0.6, 0.9, 0.6] },
        { l: [0.1, 0.8, 0.9, 0.8] },
    ],
};

export const PIECES: Piece[] = (SIZES as Omit<Piece, 'look'>[]).map(
    (piece) => ({
        ...piece,
        look: LOOKS[piece.id] ?? [box],
    }),
);

const BY_ID = new Map(PIECES.map((piece) => [piece.id, piece]));

/** A piece by its name; an unknown one is drawn as a plain box. */
export const pieceOf = (id: string): Piece | undefined => BY_ID.get(id);

/** A parking bay's width and depth, and the aisle between two rows of them. */
export const BAY = { width: 250, depth: 500, aisle: 600 };

/** A parking line, in board units of the lot's box: [x1, y1, x2, y2]. */
export type BayLine = [number, number, number, number];

/**
 * How a parking lot is laid out in its box: its bays side by side along its
 * longer side, one row -- or, deep enough, a second facing it over an aisle.
 * The lines between the bays and along their ends, in board units.
 */
export function parkingLines(width: number, depth: number): BayLine[] {
    // Laid out along x; a lot taller than wide is laid out the same, turned
    const long = Math.max(width, depth);
    const across = Math.min(width, depth);
    const count = Math.max(1, Math.floor(long / BAY.width));
    const rows =
        across >= BAY.depth * 2 + BAY.aisle / 2
            ? [
                  { y: 0, depth: BAY.depth },
                  { y: across - BAY.depth, depth: BAY.depth },
              ]
            : [{ y: 0, depth: Math.min(across, BAY.depth) }];
    const lines: BayLine[] = [];

    for (const row of rows) {
        for (let i = 1; i < count; i++) {
            const x = (i * long) / count;
            lines.push([x, row.y, x, row.y + row.depth]);
        }

        // The bays' end line, on the aisle's side
        const edge = row.y === 0 ? row.depth : row.y;
        lines.push([0, edge, long, edge]);
    }

    return width >= depth
        ? lines
        : lines.map(([x1, y1, x2, y2]) => [y1, x1, y2, x2]);
}

/**
 * How a piece is drawn in a box so big: most the same at any size; a parking
 * lot its bays, as many as fit.
 */
export function lookOf(id: string, width: number, depth: number): Look[] {
    if (id !== 'parking-lot') {
        return pieceOf(id)?.look ?? [box];
    }

    return [
        { r: [0, 0, 1, 1] },
        ...parkingLines(width, depth).map(([x1, y1, x2, y2]): Look => ({
            l: [x1 / width, y1 / depth, x2 / width, y2 / depth],
        })),
    ];
}
