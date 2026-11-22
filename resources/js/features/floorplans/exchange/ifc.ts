// A floor plan out as IFC4 (ISO 16739-1:2018), the building industry's own
// model, in its STEP physical file (ISO 10303-21): what Revit, ArchiCAD,
// Vectorworks, BIMcollab, Solibri and every IFC viewer open.
//
// The file says what each thing is, not only its shape: a project in metres
// (SI units, plane angles in degrees) with true north and the site's latitude
// and longitude; one building of storeys at their elevations; each wall an
// IfcWall with its centre line (the Axis) and its body (its outline, mitred
// where walls meet, raised to its height), its thickness as a material layer
// set and whether it is outside (Pset_WallCommon); each door or window an
// IfcDoor or IfcWindow filling an IfcOpeningElement that voids its wall, with
// its overall size and how it opens; each room an IfcSpace raised from the
// floor its walls close off, with its net floor area and height
// (Qto_SpaceBaseQuantities); a floor slab under each storey; the roof; the
// stairs (Pset_StairCommon) and the furniture, each as its catalogue's IFC
// class. What IFC has no word for -- a door's style beyond its operation, the
// roof's pitch and finish, which catalogue piece a thing is -- goes in a
// property set of Zyrenn's own (Zyrenn_*), so the file comes back whole.
//
// The plan is in centimetres with y down the screen; IFC is in metres with x
// east and y north, so a board point (x, y) is (x / 100, -y / 100). Every
// entity's GlobalId is made from the item's id and a salt (the board's), so
// sending the same plan out again gives the same ids.
import { loadManifold } from '@/features/designs/engine/manifold';
import { pieceOf } from '../furniture';
import type { Piece } from '../furniture';
import type { Polygon, RoomShape } from '../geometry';
import { area, storeyShape, wallOutlines } from '../geometry';
import type {
    DoorStyle,
    Furniture,
    Opening,
    PlanItem,
    PlanSettings,
    Point,
    Room,
    Stair,
    Storey,
    Wall,
    WindowStyle,
} from '../model';
import {
    MAX_RISER,
    clampAt,
    piecesOn,
    settingsOf,
    wallHeight,
    wallLength,
} from '../model';

// ------------------------------------------------------------ GlobalIds

/** The 64 characters IFC writes a GlobalId in, six bits each. */
export const IFC_BASE64 =
    '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$';

/** A GUID (32 hex digits, dashes or not) as IFC's 22-character GlobalId. */
export function compressGuid(guid: string): string {
    const hex = guid.replace(/[^0-9a-f]/gi, '');

    if (hex.length !== 32) {
        throw new Error(`Not a GUID: ${guid}`);
    }

    const bytes = Array.from({ length: 16 }, (_, i) =>
        parseInt(hex.slice(i * 2, i * 2 + 2), 16),
    );
    const digits = (value: number, count: number) => {
        let out = '';

        for (let i = 0; i < count; i++) {
            out = IFC_BASE64[value % 64] + out;
            value = Math.floor(value / 64);
        }

        return out;
    };
    // The first byte in two characters, then each three bytes in four
    let out = digits(bytes[0], 2);

    for (let i = 1; i < 16; i += 3) {
        out += digits((bytes[i] << 16) + (bytes[i + 1] << 8) + bytes[i + 2], 4);
    }

    return out;
}

/** An IFC GlobalId back as the GUID's 32 hex digits. */
export function expandGuid(id: string): string {
    if (id.length !== 22) {
        throw new Error(`Not an IFC GlobalId: ${id}`);
    }

    const value = (chars: string) =>
        Array.from(chars).reduce((sum, char) => {
            const at = IFC_BASE64.indexOf(char);

            if (at < 0) {
                throw new Error(`Not an IFC GlobalId: ${id}`);
            }

            return sum * 64 + at;
        }, 0);
    const hex = (n: number, length: number) =>
        n.toString(16).padStart(length, '0');
    let out = hex(value(id.slice(0, 2)), 2);

    for (let i = 2; i < 22; i += 4) {
        out += hex(value(id.slice(i, i + 4)), 6);
    }

    return out;
}

/** 128 bits from a text, well mixed (cyrb128): the same text, the same bits. */
function hash128(text: string): number[] {
    let h1 = 1779033703;
    let h2 = 3144134277;
    let h3 = 1013904242;
    let h4 = 2773480762;

    for (let i = 0; i < text.length; i++) {
        const k = text.charCodeAt(i);
        h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
        h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
        h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
        h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
    }

    h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
    h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
    h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
    h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
    h1 ^= h2 ^ h3 ^ h4;
    h2 ^= h1;
    h3 ^= h1;
    h4 ^= h1;

    return [h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0];
}

/**
 * A GlobalId for one thing in one plan: a GUID (RFC 9562 version 8, its bits
 * from the salt and the key) in IFC's 22 characters. The same salt and key
 * give the same id, so a plan sent out again keeps its ids.
 */
export function globalId(salt: string, key: string): string {
    const words = hash128(`${salt}\u0000${key}`);
    const bytes = words.flatMap((word) => [
        word >>> 24,
        (word >>> 16) & 255,
        (word >>> 8) & 255,
        word & 255,
    ]);
    bytes[6] = (bytes[6] & 0x0f) | 0x80;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;

    return compressGuid(
        bytes.map((b) => b.toString(16).padStart(2, '0')).join(''),
    );
}

// ------------------------------------------------------------- STEP writing

type Ref = { readonly ref: number };

class Enum {
    constructor(readonly name: string) {}
}

class Typed {
    constructor(
        readonly type: string,
        readonly value: Arg,
    ) {}
}

class Int {
    constructor(readonly value: number) {}
}

const DERIVED = Symbol('derived');

type Arg =
    | Ref
    | Enum
    | Typed
    | Int
    | number
    | string
    | null
    | undefined
    | typeof DERIVED
    | Arg[];

const e = (name: string) => new Enum(name);
const int = (value: number) => new Int(Math.round(value) || 0);
const label = (value: string) => new Typed('IFCLABEL', value);
const bool = (value: boolean) => new Typed('IFCBOOLEAN', e(value ? 'T' : 'F'));
const length = (metres: number) => new Typed('IFCLENGTHMEASURE', metres);
const positive = (metres: number) =>
    new Typed('IFCPOSITIVELENGTHMEASURE', metres);

/** A text as STEP writes it: quoted, quotes and backslashes doubled, all but plain ASCII as \X2\ (UTF-16) or \X4\. */
export function stepString(text: string): string {
    let out = "'";
    let wide: string[] = [];
    const flush = () => {
        if (wide.length) {
            out += `\\X2\\${wide.join('')}\\X0\\`;
            wide = [];
        }
    };

    for (const char of text) {
        const code = char.codePointAt(0)!;

        if (code >= 0x20 && code <= 0x7e) {
            flush();
            out += char === "'" ? "''" : char === '\\' ? '\\\\' : char;
        } else if (code > 0xffff) {
            flush();
            out += `\\X4\\${code.toString(16).toUpperCase().padStart(8, '0')}\\X0\\`;
        } else {
            wide.push(code.toString(16).toUpperCase().padStart(4, '0'));
        }
    }

    flush();

    return `${out}'`;
}

/** A real number as STEP writes one: always with its point ("2.", "0.15", "1.E-05"). */
export function stepReal(value: number): string {
    // Fifteen figures, and nothing below a trillionth: floating-point noise left out
    const rounded =
        Number.isFinite(value) && Math.abs(value) > 1e-12
            ? Number(value.toPrecision(15))
            : 0;
    const text = String(Object.is(rounded, -0) ? 0 : rounded);

    if (text.includes('e')) {
        const [mantissa, exponent] = text.split('e');

        return `${mantissa.includes('.') ? mantissa : `${mantissa}.`}E${exponent}`;
    }

    return text.includes('.') ? text : `${text}.`;
}

function format(arg: Arg): string {
    if (arg === null || arg === undefined) {
        return '$';
    }

    if (arg === DERIVED) {
        return '*';
    }

    if (typeof arg === 'number') {
        return stepReal(arg);
    }

    if (typeof arg === 'string') {
        return stepString(arg);
    }

    if (Array.isArray(arg)) {
        return `(${arg.map(format).join(',')})`;
    }

    if (arg instanceof Enum) {
        return `.${arg.name}.`;
    }

    if (arg instanceof Int) {
        return String(arg.value);
    }

    if (arg instanceof Typed) {
        return `${arg.type}(${format(arg.value)})`;
    }

    return `#${(arg as Ref).ref}`;
}

/** The DATA section being written: each entity a numbered line. */
class Step {
    readonly lines: string[] = [];

    add(type: string, ...args: Arg[]): Ref {
        const ref = { ref: this.lines.length + 1 };
        this.lines.push(`#${ref.ref}=${type}(${args.map(format).join(',')});`);

        return ref;
    }
}

// ------------------------------------------------------------- The export

export type IfcOptions = {
    /** Mixed into every GlobalId: the board's own id keeps a board's ids its own. */
    salt?: string;
    /** When the file is made (FILE_NAME and the owner history). */
    date?: Date;
    /** Who made it, for FILE_NAME and the owner history. */
    author?: string;
};

/** The application's name in the file. */
const APPLICATION = 'Zyrenn floor plans';

/** How thick a storey's floor slab is drawn, board units. */
const SLAB = 15;

/** How deep a door's leaf and a window's frame are drawn in their opening, board units. */
const LEAF = 5;
const FRAME = 10;

const m = (units: number) => units / 100;

/** A board point as IFC's x east, y north, in metres. */
const ifcXY = (p: Point): [number, number] => [m(p.x), -m(p.y)];

/** How each style of door opens, as IFC's IfcDoorTypeOperationEnum names it. */
export function doorOperation(
    style: DoorStyle,
    hinge: 'a' | 'b',
    side: 'left' | 'right',
): string {
    // The door's own y runs the way it opens, and IFC's left and right are
    // as one sees them looking that way: hung from the wall's a end and
    // opening to its left, the hinges are on one's left
    const left = (side === 'left') === (hinge === 'a');

    switch (style) {
        case 'single':
            return left ? 'SINGLE_SWING_LEFT' : 'SINGLE_SWING_RIGHT';
        case 'double':
            return 'DOUBLE_DOOR_SINGLE_SWING';
        case 'sliding':
            return left ? 'SLIDING_TO_LEFT' : 'SLIDING_TO_RIGHT';
        case 'double-sliding':
            return 'DOUBLE_DOOR_SLIDING';
        case 'folding':
            return left ? 'FOLDING_TO_LEFT' : 'FOLDING_TO_RIGHT';
        case 'roller':
            return 'ROLLINGUP';
        default:
            return 'NOTDEFINED';
    }
}

/** How a window's panes are divided, as IFC's IfcWindowTypePartitioningEnum names it. */
export const windowPartitioning = (style: WindowStyle): string =>
    style === 'double-casement' || style === 'sliding'
        ? 'DOUBLE_PANEL_VERTICAL'
        : 'SINGLE_PANEL';

const ROOF_TYPES: Record<string, string> = {
    gable: 'GABLE_ROOF',
    hip: 'HIP_ROOF',
    flat: 'FLAT_ROOF',
    shed: 'SHED_ROOF',
    arch: 'BARREL_ROOF',
};

/** What kind of furniture or fitting a catalogue piece is, in its class's own enumeration. */
function predefinedOf(piece: Piece | undefined): Enum | null {
    const id = piece?.id ?? '';
    const types: [RegExp, string][] =
        piece?.ifc === 'IfcSanitaryTerminal'
            ? [
                  [/toilet/, 'TOILETPAN'],
                  [/basin|vanity/, 'WASHHANDBASIN'],
                  [/bathtub/, 'BATH'],
                  [/shower/, 'SHOWER'],
                  [/sink/, 'SINK'],
              ]
            : piece?.ifc === 'IfcElectricAppliance'
              ? [
                    [/stove/, 'ELECTRICCOOKER'],
                    [/fridge/, 'FRIDGE_FREEZER'],
                    [/washer/, 'WASHINGMACHINE'],
                    [/dryer/, 'HANDDRYER'],
                ]
              : [
                    [/bed/, 'BED'],
                    [/sofa|armchair/, 'SOFA'],
                    [/chair/, 'CHAIR'],
                    [/desk/, 'DESK'],
                    [/table|dining/, 'TABLE'],
                    [/shelf/, 'SHELF'],
                ];

    if (piece?.ifc === 'IfcFurnishingElement') {
        return null;
    }

    if (piece?.ifc === 'IfcColumn') {
        return e('COLUMN');
    }

    return e(types.find(([pattern]) => pattern.test(id))?.[1] ?? 'NOTDEFINED');
}

/**
 * The plan as an IFC4 file: every storey, wall, door, window, room, stair
 * and piece of furniture on it. Async because the rooms' floors come from
 * the walls joined (geometry.ts, on Manifold), which is loaded here.
 */
export async function exportIfc(
    items: PlanItem[],
    saved: Partial<PlanSettings>,
    title: string,
    options: IfcOptions = {},
): Promise<string> {
    const settings = settingsOf(saved);
    const wasm = await loadManifold();
    const salt = options.salt ?? 'zyrenn';
    const date = options.date ?? new Date();
    const author = options.author ?? 'Zyrenn';
    const id = (key: string) => globalId(salt, key);
    const step = new Step();
    const add = step.add.bind(step);

    // ---------------------------------------------------- Who made it, units
    const person = add(
        'IFCPERSON',
        null,
        author,
        null,
        null,
        null,
        null,
        null,
        null,
    );
    const organisation = add(
        'IFCORGANIZATION',
        null,
        'Zyrenn',
        null,
        null,
        null,
    );
    const owner = add('IFCPERSONANDORGANIZATION', person, organisation, null);
    const application = add(
        'IFCAPPLICATION',
        organisation,
        '1.0',
        APPLICATION,
        'Zyrenn',
    );
    const history = add(
        'IFCOWNERHISTORY',
        owner,
        application,
        null,
        e('NOCHANGE'),
        null,
        null,
        null,
        int(Math.floor(date.getTime() / 1000)),
    );
    const radian = add(
        'IFCSIUNIT',
        DERIVED,
        e('PLANEANGLEUNIT'),
        null,
        e('RADIAN'),
    );
    const units = add('IFCUNITASSIGNMENT', [
        add('IFCSIUNIT', DERIVED, e('LENGTHUNIT'), null, e('METRE')),
        add('IFCSIUNIT', DERIVED, e('AREAUNIT'), null, e('SQUARE_METRE')),
        add('IFCSIUNIT', DERIVED, e('VOLUMEUNIT'), null, e('CUBIC_METRE')),
        add(
            'IFCCONVERSIONBASEDUNIT',
            add(
                'IFCDIMENSIONALEXPONENTS',
                int(0),
                int(0),
                int(0),
                int(0),
                int(0),
                int(0),
                int(0),
            ),
            e('PLANEANGLEUNIT'),
            'DEGREE',
            add(
                'IFCMEASUREWITHUNIT',
                new Typed('IFCPLANEANGLEMEASURE', Math.PI / 180),
                radian,
            ),
        ),
    ]);

    // ------------------------------------------------------------ Geometry
    const point2 = (x: number, y: number) => add('IFCCARTESIANPOINT', [x, y]);
    const point3 = (x: number, y: number, z: number) =>
        add('IFCCARTESIANPOINT', [x, y, z]);
    const direction = (...xyz: number[]) => add('IFCDIRECTION', xyz);
    const origin = point3(0, 0, 0);
    const up = direction(0, 0, 1);
    const placement3 = (
        at: [number, number, number] | null,
        x?: [number, number],
    ) =>
        add(
            'IFCAXIS2PLACEMENT3D',
            at ? point3(...at) : origin,
            x ? up : null,
            x ? direction(x[0], x[1], 0) : null,
        );
    const local = (
        relTo: Ref | null,
        at: [number, number, number] | null,
        x?: [number, number],
    ) => add('IFCLOCALPLACEMENT', relTo, placement3(at, x));
    const polyline = (points: [number, number][], closed: boolean) => {
        const refs = points.map(([x, y]) => point2(x, y));

        return add('IFCPOLYLINE', closed ? [...refs, refs[0]] : refs);
    };
    const rectangle = (x: number, y: number, width: number, depth: number) =>
        add(
            'IFCRECTANGLEPROFILEDEF',
            e('AREA'),
            null,
            add('IFCAXIS2PLACEMENT2D', point2(x, y), null),
            width,
            depth,
        );
    const outline = (points: [number, number][]) =>
        add(
            'IFCARBITRARYCLOSEDPROFILEDEF',
            e('AREA'),
            null,
            polyline(points, true),
        );
    const extruded = (profile: Ref, depth: number, z = 0) =>
        add(
            'IFCEXTRUDEDAREASOLID',
            profile,
            placement3(z ? [0, 0, z] : null),
            up,
            depth,
        );

    const north = (settings.north * Math.PI) / 180;
    const context = add(
        'IFCGEOMETRICREPRESENTATIONCONTEXT',
        null,
        'Model',
        int(3),
        1e-5,
        placement3(null),
        // North, clockwise from the plan's up: in IFC's x east, y north
        direction(round9(Math.sin(north)), round9(Math.cos(north))),
    );
    const subContext = (name: string, view: string) =>
        add(
            'IFCGEOMETRICREPRESENTATIONSUBCONTEXT',
            name,
            'Model',
            DERIVED,
            DERIVED,
            DERIVED,
            DERIVED,
            context,
            null,
            e(view),
            null,
        );
    const body = subContext('Body', 'MODEL_VIEW');
    const axis = subContext('Axis', 'GRAPH_VIEW');
    const footPrint = subContext('FootPrint', 'PLAN_VIEW');
    const shape = (...representations: Ref[]) =>
        add('IFCPRODUCTDEFINITIONSHAPE', null, null, representations);
    const solid = (...solids: Ref[]) =>
        add('IFCSHAPEREPRESENTATION', body, 'Body', 'SweptSolid', solids);

    // ------------------------------------------------------- Properties
    const properties = (
        key: string,
        objects: Ref[],
        name: string,
        values: [string, Arg][],
    ) => {
        const set = add(
            'IFCPROPERTYSET',
            id(`pset:${name}:${key}`),
            history,
            name,
            null,
            values.map(([n, value]) =>
                add('IFCPROPERTYSINGLEVALUE', n, null, value, null),
            ),
        );
        add(
            'IFCRELDEFINESBYPROPERTIES',
            id(`defines:${name}:${key}`),
            history,
            null,
            null,
            objects,
            set,
        );
    };
    const quantities = (
        key: string,
        object: Ref,
        name: string,
        values: Ref[],
    ) => {
        const set = add(
            'IFCELEMENTQUANTITY',
            id(`qto:${name}:${key}`),
            history,
            name,
            null,
            null,
            values,
        );
        add(
            'IFCRELDEFINESBYPROPERTIES',
            id(`defines:${name}:${key}`),
            history,
            null,
            null,
            [object],
            set,
        );
    };
    const quantityLength = (name: string, metres: number) =>
        add('IFCQUANTITYLENGTH', name, null, null, metres, null);
    const quantityArea = (name: string, squareMetres: number) =>
        add('IFCQUANTITYAREA', name, null, null, squareMetres, null);

    // ------------------------------------------------- Project to storeys
    const project = add(
        'IFCPROJECT',
        id('project'),
        history,
        title || 'House',
        null,
        null,
        null,
        null,
        [context],
        units,
    );
    const sitePlacement = local(null, null);
    const site = add(
        'IFCSITE',
        id('site'),
        history,
        'Site',
        null,
        null,
        sitePlacement,
        null,
        null,
        e('ELEMENT'),
        compound(settings.site.lat),
        compound(settings.site.lng),
        0,
        null,
        null,
    );
    const buildingPlacement = local(sitePlacement, null);
    const building = add(
        'IFCBUILDING',
        id('building'),
        history,
        title || 'House',
        null,
        null,
        buildingPlacement,
        null,
        null,
        e('ELEMENT'),
        null,
        null,
        null,
    );
    add(
        'IFCRELAGGREGATES',
        id('aggregates:project'),
        history,
        null,
        null,
        project,
        [site],
    );
    add('IFCRELAGGREGATES', id('aggregates:site'), history, null, null, site, [
        building,
    ]);

    const storeys = [...settings.storeys].sort(
        (p, q) => p.elevation - q.elevation,
    );
    const storeyRefs = new Map<string, { ref: Ref; placement: Ref }>();

    for (const storey of storeys) {
        const placement = local(buildingPlacement, [0, 0, m(storey.elevation)]);
        const ref = add(
            'IFCBUILDINGSTOREY',
            id(`storey:${storey.id}`),
            history,
            storey.name,
            null,
            null,
            placement,
            null,
            storey.name,
            e('ELEMENT'),
            m(storey.elevation),
        );
        storeyRefs.set(storey.id, { ref, placement });
    }

    add(
        'IFCRELAGGREGATES',
        id('aggregates:building'),
        history,
        null,
        null,
        building,
        storeys.map((s) => storeyRefs.get(s.id)!.ref),
    );

    // Walls of one thickness share one layer set, used the same way
    const material = add('IFCMATERIAL', 'Masonry', null, 'Masonry');
    const layerSets = new Map<number, { usage: Ref; walls: Ref[] }>();
    const layerSetOf = (thickness: number) => {
        let set = layerSets.get(thickness);

        if (!set) {
            const layers = add(
                'IFCMATERIALLAYERSET',
                [
                    add(
                        'IFCMATERIALLAYER',
                        material,
                        m(thickness),
                        null,
                        'Core',
                        null,
                        null,
                        null,
                    ),
                ],
                `Wall ${round9(thickness)} cm`,
                null,
            );
            // The layers lie across the wall's axis (its y), centred on it
            set = {
                usage: add(
                    'IFCMATERIALLAYERSETUSAGE',
                    layers,
                    e('AXIS2'),
                    e('POSITIVE'),
                    -m(thickness) / 2,
                    null,
                ),
                walls: [],
            };
            layerSets.set(thickness, set);
        }

        return set;
    };

    const roofStorey = storeys[storeys.length - 1];

    for (const storey of storeys) {
        const { ref: storeyRef, placement: storeyPlacement } = storeyRefs.get(
            storey.id,
        )!;
        const pieces = piecesOn(items, storey.id);
        const shapeOf = storeyShape(wasm, pieces);
        const outlines = wallOutlines(pieces.walls);
        const contained: Ref[] = [];
        const spaces: Ref[] = [];
        const wallRefs = new Map<
            string,
            { ref: Ref; placement: Ref; wall: Wall }
        >();

        quantities(storey.id, storeyRef, 'Qto_BuildingStoreyBaseQuantities', [
            quantityLength('GrossHeight', m(storey.height)),
            quantityArea('GrossFloorArea', shapeOf.gross / 10000),
        ]);

        // ------------------------------------------------------------ Walls
        for (const wall of pieces.walls) {
            const l = wallLength(wall.plan);

            if (l < 1) {
                continue;
            }

            const [ax, ay] = ifcXY(wall.plan.a);
            const [bx, by] = ifcXY(wall.plan.b);
            const dx = (bx - ax) / m(l);
            const dy = (by - ay) / m(l);
            // A board point in the wall's own frame: x along it, y to its left
            const inWall = (p: Point): [number, number] => {
                const [x, y] = ifcXY(p);

                return [
                    (x - ax) * dx + (y - ay) * dy,
                    -(x - ax) * dy + (y - ay) * dx,
                ];
            };
            const placement = local(storeyPlacement, [ax, ay, 0], [dx, dy]);
            const height = wallHeight(wall.plan, storey);
            const drawn = outlines.get(wall.id);
            const profile =
                drawn && area(drawn) > 0.5
                    ? outline(drawn.map(inWall))
                    : rectangle(m(l) / 2, 0, m(l), m(wall.plan.thickness));
            const ref = add(
                'IFCWALL',
                id(wall.id),
                history,
                wall.text || 'Wall',
                null,
                null,
                placement,
                shape(
                    add('IFCSHAPEREPRESENTATION', axis, 'Axis', 'Curve2D', [
                        polyline(
                            [
                                [0, 0],
                                [m(l), 0],
                            ],
                            false,
                        ),
                    ]),
                    solid(extruded(profile, m(height))),
                ),
                null,
                e(wall.plan.exterior ? 'STANDARD' : 'PARTITIONING'),
            );
            properties(wall.id, [ref], 'Pset_WallCommon', [
                ['IsExternal', bool(!!wall.plan.exterior)],
            ]);
            layerSetOf(wall.plan.thickness).walls.push(ref);
            wallRefs.set(wall.id, { ref, placement, wall });
            contained.push(ref);
        }

        // --------------------------------------------- Doors and windows
        for (const opening of pieces.openings) {
            const host = wallRefs.get(opening.plan.wall);

            if (!host) {
                continue;
            }

            contained.push(...openingOf(opening, host));
        }

        // ------------------------------------------------------------ Rooms
        for (const room of pieces.rooms) {
            spaces.push(
                spaceOf(
                    room,
                    shapeOf.rooms.find((r) => r.room?.id === room.id) ?? null,
                    storey,
                ),
            );
        }

        // ----------------------------------------------- Floor and roof
        if (shapeOf.footprint.length) {
            const slab = add(
                'IFCSLAB',
                id(`slab:${storey.id}`),
                history,
                `Floor, ${storey.name}`,
                null,
                null,
                local(storeyPlacement, null),
                shape(
                    solid(
                        ...shapeOf.footprint.map((polygon) =>
                            extruded(
                                outline(polygon.map(ifcXY)),
                                m(SLAB),
                                -m(SLAB),
                            ),
                        ),
                    ),
                ),
                null,
                e('FLOOR'),
            );
            properties(`slab:${storey.id}`, [slab], 'Pset_SlabCommon', [
                ['IsExternal', bool(false)],
            ]);
            contained.push(slab);
        }

        if (storey === roofStorey && settings.roof.kind !== 'none') {
            const roof = add(
                'IFCROOF',
                id('roof'),
                history,
                'Roof',
                null,
                null,
                local(storeyPlacement, [0, 0, m(storey.height)]),
                null,
                null,
                e(ROOF_TYPES[settings.roof.kind] ?? 'NOTDEFINED'),
            );
            properties('roof', [roof], 'Pset_RoofCommon', [
                ['IsExternal', bool(true)],
            ]);
            properties('roof', [roof], 'Zyrenn_Roof', [
                ['Kind', label(settings.roof.kind)],
                [
                    'Pitch',
                    new Typed('IFCPLANEANGLEMEASURE', settings.roof.pitch),
                ],
                ['Overhang', length(m(settings.roof.overhang))],
                ['Finish', label(settings.roof.finish)],
                ['Along', label(settings.roof.along)],
            ]);
            contained.push(roof);
        }

        // -------------------------------------------- Stairs, furniture
        for (const stair of pieces.stairs) {
            contained.push(stairOf(stair, storey));
        }

        for (const piece of pieces.furniture) {
            contained.push(furnitureOf(piece));
        }

        if (contained.length) {
            add(
                'IFCRELCONTAINEDINSPATIALSTRUCTURE',
                id(`contains:${storey.id}`),
                history,
                null,
                null,
                contained,
                storeyRef,
            );
        }

        if (spaces.length) {
            add(
                'IFCRELAGGREGATES',
                id(`aggregates:${storey.id}`),
                history,
                null,
                null,
                storeyRef,
                spaces,
            );
        }

        // ----------------------------------------- Each kind, made
        function openingOf(
            opening: Opening,
            host: { ref: Ref; placement: Ref; wall: Wall },
        ): Ref[] {
            const { wall } = host;
            const part = opening.plan;
            const at = clampAt(wall.plan, part.width, part.at);
            const sill = opening.kind === 'door' ? 0 : part.sill;
            // The hole: across the whole wall and a centimetre either side
            const placement = local(host.placement, [m(at), 0, m(sill)]);
            const hole = add(
                'IFCOPENINGELEMENT',
                id(`opening:${opening.id}`),
                history,
                opening.kind === 'door' ? 'Door opening' : 'Window opening',
                null,
                null,
                placement,
                shape(
                    solid(
                        extruded(
                            rectangle(
                                0,
                                0,
                                m(part.width),
                                m(wall.plan.thickness + 2),
                            ),
                            m(part.height),
                        ),
                    ),
                ),
                null,
                e('OPENING'),
            );
            add(
                'IFCRELVOIDSELEMENT',
                id(`voids:${opening.id}`),
                history,
                null,
                null,
                host.ref,
                hole,
            );
            const style = [
                ['Style', label(part.style)],
                ['Hinge', label(part.hinge)],
                ['Side', label(part.side)],
            ] as [string, Arg][];

            if (opening.kind === 'door' && part.style === 'opening') {
                // A doorway with no door: the hole is all there is
                properties(opening.id, [hole], 'Zyrenn_Opening', style);

                return [];
            }

            // The door's own y is the way it opens: the wall's left, or turned round to its right
            const fill = local(
                placement,
                [0, 0, 0],
                part.side === 'left' ? [1, 0] : [-1, 0],
            );
            const depth = Math.min(
                wall.plan.thickness,
                opening.kind === 'door' ? LEAF : FRAME,
            );
            const look = shape(
                solid(
                    extruded(
                        rectangle(0, 0, m(part.width), m(depth)),
                        m(part.height),
                    ),
                ),
            );
            const external = !!wall.plan.exterior;
            const ref =
                opening.kind === 'door'
                    ? add(
                          'IFCDOOR',
                          id(opening.id),
                          history,
                          opening.text || 'Door',
                          null,
                          null,
                          fill,
                          look,
                          null,
                          m(part.height),
                          m(part.width),
                          e('DOOR'),
                          e(
                              doorOperation(
                                  part.style as DoorStyle,
                                  part.hinge,
                                  part.side,
                              ),
                          ),
                          null,
                      )
                    : add(
                          'IFCWINDOW',
                          id(opening.id),
                          history,
                          opening.text || 'Window',
                          null,
                          null,
                          fill,
                          look,
                          null,
                          m(part.height),
                          m(part.width),
                          e('WINDOW'),
                          e(windowPartitioning(part.style as WindowStyle)),
                          null,
                      );
            add(
                'IFCRELFILLSELEMENT',
                id(`fills:${opening.id}`),
                history,
                null,
                null,
                hole,
                ref,
            );
            properties(
                opening.id,
                [ref],
                opening.kind === 'door'
                    ? 'Pset_DoorCommon'
                    : 'Pset_WindowCommon',
                [['IsExternal', bool(external)]],
            );
            properties(opening.id, [ref], 'Zyrenn_Opening', style);

            return [ref];
        }

        function spaceOf(room: Room, found: RoomShape | null, on: Storey): Ref {
            // Placed where its name is; its floor drawn from there
            const middle = {
                x: room.x + room.width / 2,
                y: room.y + room.height / 2,
            };
            const [cx, cy] = ifcXY(middle);
            const polygon: Polygon | null = found?.outline ?? null;
            const points = polygon?.map((p): [number, number] => {
                const [x, y] = ifcXY(p);

                return [x - cx, y - cy];
            });
            const height = room.plan.ceiling ?? on.height;
            const ref = add(
                'IFCSPACE',
                id(room.id),
                history,
                room.text || 'Room',
                null,
                room.plan.use ?? null,
                local(storeyPlacement, [cx, cy, 0]),
                points
                    ? shape(
                          add(
                              'IFCSHAPEREPRESENTATION',
                              footPrint,
                              'FootPrint',
                              'Curve2D',
                              [polyline(points, true)],
                          ),
                          solid(extruded(outline(points), m(height))),
                      )
                    : null,
                room.text || 'Room',
                e('ELEMENT'),
                e(room.plan.use === 'balcony' ? 'EXTERNAL' : 'SPACE'),
                null,
            );
            const measured = [quantityLength('Height', m(height))];

            if (room.plan.ceiling !== undefined) {
                measured.push(
                    quantityLength('FinishCeilingHeight', m(room.plan.ceiling)),
                );
            }

            if (found) {
                measured.push(
                    quantityArea('NetFloorArea', found.area / 10000),
                    quantityLength(
                        'NetPerimeter',
                        perimeter(found.outline) / 100,
                    ),
                );
            }

            quantities(room.id, ref, 'Qto_SpaceBaseQuantities', measured);
            properties(room.id, [ref], 'Pset_SpaceCommon', [
                ['IsExternal', bool(room.plan.use === 'balcony')],
            ]);
            properties(room.id, [ref], 'Pset_SpaceCoveringRequirements', [
                ['FloorCovering', label(room.plan.floor)],
                ...(room.plan.walls
                    ? [
                          ['WallCovering', label(room.plan.walls)] as [
                              string,
                              Arg,
                          ],
                      ]
                    : []),
            ]);

            if (room.plan.wallColour) {
                properties(room.id, [ref], 'Zyrenn_Space', [
                    ['WallColour', label(room.plan.wallColour)],
                ]);
            }

            return ref;
        }

        /** A box's placement: its top left on the board, turned as it is, so high off the floor. */
        function boxPlacement(item: PlanItem, z: number): Ref {
            const turn = (item.rotation * Math.PI) / 180;

            return local(
                storeyPlacement,
                [...ifcXY(item), m(z)],
                [round9(Math.cos(turn)), round9(-Math.sin(turn))],
            );
        }

        /** A box's body: the item's footprint (y down the board is the box's -y) raised so tall. */
        function boxBody(item: PlanItem, height: number): Ref {
            return shape(
                solid(
                    extruded(
                        rectangle(
                            m(item.width) / 2,
                            -m(item.height) / 2,
                            m(item.width),
                            m(item.height),
                        ),
                        m(height),
                    ),
                ),
            );
        }

        function stairOf(stair: Stair, on: Storey): Ref {
            const to =
                storeys.find((s) => s.id === stair.plan.to) ??
                storeys.find((s) => s.elevation > on.elevation);
            const rise = to ? to.elevation - on.elevation : on.height;
            const risers =
                stair.plan.risers ?? Math.max(1, Math.ceil(rise / MAX_RISER));
            const ref = add(
                'IFCSTAIR',
                id(stair.id),
                history,
                stair.text || 'Stair',
                null,
                null,
                boxPlacement(stair, 0),
                boxBody(stair, rise),
                null,
                e('STRAIGHT_RUN_STAIR'),
            );
            properties(stair.id, [ref], 'Pset_StairCommon', [
                ['NumberOfRiser', new Typed('IFCCOUNTMEASURE', int(risers))],
                ['RiserHeight', positive(m(rise / risers))],
                ['TreadLength', positive(m(stair.width / risers))],
            ]);
            properties(stair.id, [ref], 'Zyrenn_Stair', [
                ['Reverse', bool(!!stair.plan.reverse)],
                ...(stair.plan.to && to
                    ? [['To', label(to.name)] as [string, Arg]]
                    : []),
            ]);

            return ref;
        }

        function furnitureOf(item: Furniture): Ref {
            const piece = pieceOf(item.plan.piece);
            const kind = (piece?.ifc ?? 'IfcFurniture').toUpperCase();
            const predefined = predefinedOf(piece);
            const args: Arg[] = [
                id(item.id),
                history,
                item.text || piece?.label || 'Furniture',
                piece?.label ?? null,
                null,
                boxPlacement(item, item.plan.lift ?? 0),
                boxBody(item, item.plan.height),
                null,
            ];
            const ref = add(
                kind,
                ...(kind === 'IFCFURNISHINGELEMENT'
                    ? args
                    : [...args, predefined]),
            );
            properties(item.id, [ref], 'Zyrenn_Furniture', [
                ['Piece', label(item.plan.piece)],
                ...(item.plan.colour
                    ? [['Colour', label(item.plan.colour)] as [string, Arg]]
                    : []),
            ]);

            return ref;
        }
    }

    for (const [thickness, set] of layerSets) {
        if (set.walls.length) {
            add(
                'IFCRELASSOCIATESMATERIAL',
                id(`material:wall:${thickness}`),
                history,
                null,
                null,
                set.walls,
                set.usage,
            );
        }
    }

    const stamp = date.toISOString().slice(0, 19);
    const name = `${(title.trim() || 'house').replace(/[\\/:*?"<>|]+/g, '-')}.ifc`;

    return [
        'ISO-10303-21;',
        'HEADER;',
        // Walls with their axis and layers, openings cut by relationship: a
        // model to go on working on, not only to look at
        `FILE_DESCRIPTION(('ViewDefinition [DesignTransferView_V1.0]'),'2;1');`,
        `FILE_NAME(${stepString(name)},'${stamp}',(${stepString(author)}),('Zyrenn'),${stepString(APPLICATION)},'Zyrenn','');`,
        `FILE_SCHEMA(('IFC4'));`,
        'ENDSEC;',
        'DATA;',
        ...step.lines,
        'ENDSEC;',
        'END-ISO-10303-21;',
        '',
    ].join('\n');
}

/** A number without the noise below a billionth. */
const round9 = (value: number) => {
    const r = Math.round(value * 1e9) / 1e9;

    return Object.is(r, -0) ? 0 : r;
};

/** Degrees as IFC's compound plane angle: degrees, minutes, seconds, millionths of a second, all signed alike. */
export function compound(degrees: number): Int[] {
    const sign = degrees < 0 ? -1 : 1;
    let micro = Math.round(Math.abs(degrees) * 3600 * 1e6);
    const millionths = micro % 1e6;
    micro = (micro - millionths) / 1e6;
    const seconds = micro % 60;
    const minutes = ((micro - seconds) / 60) % 60;
    const whole = Math.floor(micro / 3600);

    return [whole, minutes, seconds, millionths].map((n) => int(sign * n));
}

const perimeter = (polygon: Polygon) =>
    polygon.reduce((sum, p, i) => {
        const q = polygon[(i + 1) % polygon.length];

        return sum + Math.hypot(q.x - p.x, q.y - p.y);
    }, 0);
