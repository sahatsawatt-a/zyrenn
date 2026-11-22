// An IFC file read in as a floor plan: its storeys, walls, doors, windows,
// rooms, stairs and furniture, from IFC4 or IFC2x3 as Revit, ArchiCAD and
// Zyrenn's own exporter (ifc.ts) write them.
//
// The STEP file (ISO 10303-21) is read whole into its numbered entities --
// strings with their '' and \X2\ escapes, nested lists, $ and *, .ENUM.s and
// typed values such as IFCLENGTHMEASURE(2.5) -- and the plan is found from
// what the entities say. A wall is its Axis line (or, without one, its body
// along its placement's x) moved by its material layers to their middle, as
// thick as its layers; a door or window sits where the opening it fills cuts
// its wall; a room's name goes where its space is placed, or in the middle of
// its floor; stairs and furniture are the box their body fills, turned as
// their placement is. Every placement is followed up its chain, and lengths
// are scaled by the file's own length unit (millimetres, feet...). IFC has x
// east and y north in its units; the board has centimetres with y down.
import { centroid, inside, labelPoint } from '../geometry';
import type { Polygon } from '../geometry';
import { pieceOf } from '../furniture';
import type { Piece } from '../furniture';
import type {
    DoorStyle,
    FurniturePart,
    OpeningPart,
    PlanItem,
    PlanSettings,
    Point,
    RoofKind,
    RoomPart,
    StairPart,
    Storey,
    WallPart,
    WindowStyle,
} from '../model';
import { MAX_RISER, leftOf, project, wallLength } from '../model';
import type { Imported } from './common';
import {
    boxItem,
    finishOf,
    floorFor,
    idMaker,
    isDoorStyle,
    isWindowStyle,
    matchPiece,
    openingItem,
    pieceLabel,
    roomItem,
    round,
    useOf,
    wallItem,
} from './common';

// ---------------------------------------------------------------- STEP

/** A reference to another entity: #12. */
export class StepRef {
    constructor(readonly id: number) {}
}

/** An enumeration's value: .ELEMENT., .T. */
export class StepEnum {
    constructor(readonly name: string) {}
}

/** A value with its type said: IFCLABEL('Kitchen'). */
export class StepTyped {
    constructor(
        readonly type: string,
        readonly value: StepValue,
    ) {}
}

/** An attribute a supertype works out: *. */
export const STEP_DERIVED = Symbol('derived');

export type StepValue =
    | number
    | string
    | null
    | StepRef
    | StepEnum
    | StepTyped
    | typeof STEP_DERIVED
    | StepValue[];

export type StepEntity = { id: number; type: string; args: StepValue[] };

/** A STEP string's escapes undone: \X2\ (UTF-16), \X4\, \X\ (ISO 8859-1), \S\ and doubled backslashes. */
export function decodeStepString(raw: string): string {
    let out = '';

    for (let i = 0; i < raw.length; i++) {
        const char = raw[i];

        if (char !== '\\') {
            out += char;
            continue;
        }

        const rest = raw.slice(i);

        if (rest.startsWith('\\\\')) {
            out += '\\';
            i += 1;
        } else if (/^\\X2\\/i.test(rest) || /^\\X4\\/i.test(rest)) {
            const width = rest[2] === '2' ? 4 : 8;
            const end = raw.toUpperCase().indexOf('\\X0\\', i + 4);
            const hex = raw.slice(i + 4, end < 0 ? raw.length : end);

            for (let k = 0; k + width <= hex.length; k += width) {
                const code = parseInt(hex.slice(k, k + width), 16);
                out +=
                    width === 4
                        ? String.fromCharCode(code)
                        : String.fromCodePoint(code);
            }

            i = end < 0 ? raw.length : end + 3;
        } else if (/^\\X\\[0-9A-F]{2}/i.test(rest)) {
            out += String.fromCharCode(parseInt(rest.slice(3, 5), 16));
            i += 4;
        } else if (/^\\S\\./.test(rest)) {
            out += String.fromCharCode(rest.charCodeAt(3) + 128);
            i += 3;
        } else if (/^\\P[A-I]\\/.test(rest)) {
            i += 3;
        } else {
            out += char;
        }
    }

    return out;
}

/** A STEP physical file's entities, by their numbers. */
export function parseStep(text: string): Map<number, StepEntity> {
    const entities = new Map<number, StepEntity>();
    let i = 0;
    const n = text.length;

    const skip = () => {
        while (i < n) {
            const c = text[i];

            if (c === ' ' || c === '\n' || c === '\r' || c === '\t') {
                i++;
            } else if (c === '/' && text[i + 1] === '*') {
                const end = text.indexOf('*/', i + 2);
                i = end < 0 ? n : end + 2;
            } else {
                break;
            }
        }
    };
    const word = () => {
        const start = i;

        while (i < n && /[A-Za-z0-9_]/.test(text[i])) {
            i++;
        }

        return text.slice(start, i).toUpperCase();
    };
    const string = (): string => {
        // Past the opening quote; '' is a quote within
        i++;
        let raw = '';

        while (i < n) {
            const c = text[i];

            if (c === "'") {
                if (text[i + 1] === "'") {
                    raw += "'";
                    i += 2;
                    continue;
                }

                i++;
                break;
            }

            raw += c;
            i++;
        }

        return decodeStepString(raw);
    };
    const value = (): StepValue => {
        skip();
        const c = text[i];

        if (c === '$') {
            i++;

            return null;
        }

        if (c === '*') {
            i++;

            return STEP_DERIVED;
        }

        if (c === "'") {
            return string();
        }

        if (c === '"') {
            const end = text.indexOf('"', i + 1);
            const binary = text.slice(i + 1, end);
            i = end + 1;

            return binary;
        }

        if (c === '#') {
            i++;

            return new StepRef(Number(word()));
        }

        if (c === '(') {
            return list();
        }

        if (c === '.' && /[A-Za-z_]/.test(text[i + 1] ?? '')) {
            const end = text.indexOf('.', i + 1);
            const name = text.slice(i + 1, end).toUpperCase();
            i = end + 1;

            return new StepEnum(name);
        }

        if (/[A-Za-z]/.test(c)) {
            const type = word();
            skip();

            if (text[i] === '(') {
                i++;
                const inner = value();
                skip();

                // A typed value holds one; anything more is read and dropped
                while (i < n && text[i] === ',') {
                    i++;
                    value();
                    skip();
                }

                i++;

                return new StepTyped(type, inner);
            }

            return new StepEnum(type);
        }

        const match = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(
            text.slice(i, i + 40),
        );

        if (match) {
            i += match[0].length;

            return Number(match[0]);
        }

        // Something this reader doesn't know: step over it
        i++;

        return null;
    };
    const list = (): StepValue[] => {
        // Past the opening bracket
        i++;
        const items: StepValue[] = [];
        skip();

        if (text[i] === ')') {
            i++;

            return items;
        }

        while (i < n) {
            items.push(value());
            skip();

            if (text[i] === ',') {
                i++;
            } else {
                i++;
                break;
            }
        }

        return items;
    };
    /** On to just past the next ; outside a string. */
    const toEnd = () => {
        while (i < n && text[i] !== ';') {
            if (text[i] === "'") {
                string();
            } else if (text[i] === '/' && text[i + 1] === '*') {
                skip();
            } else {
                i++;
            }
        }

        i++;
    };

    while (i < n) {
        skip();

        if (text[i] !== '#') {
            toEnd();
            continue;
        }

        i++;
        const id = Number(word());
        skip();

        if (text[i] !== '=') {
            toEnd();
            continue;
        }

        i++;
        skip();

        if (text[i] === '(') {
            // A complex instance, (A(...) B(...)): kept as its parts' names only
            const parts: string[] = [];
            i++;

            while (i < n) {
                skip();

                if (text[i] === ')') {
                    i++;
                    break;
                }

                parts.push(word());
                skip();

                if (text[i] === '(') {
                    list();
                }
            }

            entities.set(id, { id, type: parts.join('+'), args: [] });
            toEnd();
            continue;
        }

        const type = word();
        skip();
        const args = text[i] === '(' ? list() : [];
        entities.set(id, { id, type, args });
        toEnd();
    }

    return entities;
}

// ------------------------------------------------------------ The model

type V3 = [number, number, number];

/** A frame: its origin and axes, each in the world's coordinates. */
type Frame = { o: V3; x: V3; y: V3; z: V3 };

const IDENTITY: Frame = {
    o: [0, 0, 0],
    x: [1, 0, 0],
    y: [0, 1, 0],
    z: [0, 0, 1],
};

const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
];
const scale = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const plus = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const minus = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const unit = (a: V3): V3 => {
    const l = Math.hypot(...a) || 1;

    return scale(a, 1 / l);
};

/** A point in a frame, in the world. */
const apply = (f: Frame, p: V3): V3 =>
    plus(f.o, plus(scale(f.x, p[0]), plus(scale(f.y, p[1]), scale(f.z, p[2]))));
/** A direction in a frame, in the world. */
const turnBy = (f: Frame, d: V3): V3 =>
    plus(scale(f.x, d[0]), plus(scale(f.y, d[1]), scale(f.z, d[2])));
/** A frame within a frame, in the world. */
const within = (outer: Frame, inner: Frame): Frame => ({
    o: apply(outer, inner.o),
    x: turnBy(outer, inner.x),
    y: turnBy(outer, inner.y),
    z: turnBy(outer, inner.z),
});

const PREFIXES: Record<string, number> = {
    EXA: 1e18,
    PETA: 1e15,
    TERA: 1e12,
    GIGA: 1e9,
    MEGA: 1e6,
    KILO: 1e3,
    HECTO: 1e2,
    DECA: 1e1,
    DECI: 1e-1,
    CENTI: 1e-2,
    MILLI: 1e-3,
    MICRO: 1e-6,
    NANO: 1e-9,
    PICO: 1e-12,
};

const BODY_SKIP = new Set([
    'IFCAXIS2PLACEMENT3D',
    'IFCAXIS2PLACEMENT2D',
    'IFCDIRECTION',
    'IFCSTYLEDITEM',
]);

/** An IFC file's entities, with the relationships between them looked up once. */
class IfcModel {
    readonly byType = new Map<string, StepEntity[]>();
    /** Each element's or space's spatial parent: a storey, a building, a space. */
    readonly parent = new Map<number, number>();
    /** Each element's parts (a stair's flights). */
    readonly parts = new Map<number, number[]>();
    readonly psets = new Map<number, StepEntity[]>();
    readonly materials = new Map<number, StepEntity>();
    readonly voids = new Map<number, number>();
    readonly fills = new Map<number, number>();
    readonly lengthUnit: number;
    readonly angleUnit: number;
    private frames = new Map<number, Frame>();

    constructor(readonly entities: Map<number, StepEntity>) {
        for (const entity of entities.values()) {
            const list = this.byType.get(entity.type);

            if (list) {
                list.push(entity);
            } else {
                this.byType.set(entity.type, [entity]);
            }
        }

        const refs = (value: StepValue): number[] =>
            Array.isArray(value)
                ? value.flatMap(refs)
                : value instanceof StepRef
                  ? [value.id]
                  : [];
        const one = (value: StepValue): number | null =>
            value instanceof StepRef ? value.id : null;
        const addTo = <K, V>(map: Map<K, V[]>, key: K, value: V) => {
            const list = map.get(key);

            if (list) {
                list.push(value);
            } else {
                map.set(key, [value]);
            }
        };

        for (const rel of this.of('IFCRELCONTAINEDINSPATIALSTRUCTURE')) {
            const structure = one(rel.args[5]);

            for (const element of refs(rel.args[4])) {
                if (structure !== null) {
                    this.parent.set(element, structure);
                }
            }
        }

        for (const rel of this.of('IFCRELAGGREGATES', 'IFCRELNESTS')) {
            const whole = one(rel.args[4]);

            for (const part of refs(rel.args[5])) {
                if (whole === null) {
                    continue;
                }

                const kind = this.entities.get(whole)?.type ?? '';

                if (/STOREY|BUILDING|SITE|SPACE|PROJECT/.test(kind)) {
                    this.parent.set(part, whole);
                } else {
                    addTo(this.parts, whole, part);
                }
            }
        }

        for (const rel of this.of('IFCRELDEFINESBYPROPERTIES')) {
            const set = this.get(rel.args[5]);

            for (const object of set ? refs(rel.args[4]) : []) {
                addTo(this.psets, object, set!);
            }
        }

        for (const rel of this.of('IFCRELDEFINESBYTYPE')) {
            const type = this.get(rel.args[5]);
            const sets = type
                ? refs(type.args[5]).map((id) => this.entities.get(id)!)
                : [];

            for (const object of refs(rel.args[4])) {
                // The occurrence's own sets come first and so win
                for (const set of sets.filter(Boolean)) {
                    addTo(this.psets, object, set);
                }
            }
        }

        for (const rel of this.of('IFCRELASSOCIATESMATERIAL')) {
            const material = this.get(rel.args[5]);

            for (const object of material ? refs(rel.args[4]) : []) {
                this.materials.set(object, material!);
            }
        }

        // A type's layer set, for occurrences that only name their type
        for (const rel of this.of('IFCRELDEFINESBYTYPE')) {
            const type = one(rel.args[5]);
            const material =
                type !== null ? this.materials.get(type) : undefined;

            for (const object of material ? refs(rel.args[4]) : []) {
                if (!this.materials.has(object)) {
                    this.materials.set(object, material!);
                }
            }
        }

        for (const rel of this.of('IFCRELVOIDSELEMENT')) {
            const element = one(rel.args[4]);
            const opening = one(rel.args[5]);

            if (element !== null && opening !== null) {
                this.voids.set(opening, element);
            }
        }

        for (const rel of this.of('IFCRELFILLSELEMENT')) {
            const opening = one(rel.args[4]);
            const element = one(rel.args[5]);

            if (element !== null && opening !== null) {
                this.fills.set(opening, element);
            }
        }

        this.lengthUnit = this.unitOf('LENGTHUNIT', 1);
        this.angleUnit = this.unitOf('PLANEANGLEUNIT', 1);
    }

    of(...types: string[]): StepEntity[] {
        return types.flatMap((type) => this.byType.get(type) ?? []);
    }

    get(value: StepValue | undefined): StepEntity | undefined {
        return value instanceof StepRef
            ? this.entities.get(value.id)
            : undefined;
    }

    /** How many metres (or radians) one of the file's units is. */
    private unitOf(kind: string, fallback: number): number {
        const assignment = this.of('IFCUNITASSIGNMENT')[0];
        const units = Array.isArray(assignment?.args[0])
            ? (assignment.args[0] as StepValue[])
            : [];

        for (const ref of units) {
            const unit = this.get(ref);
            const factor = unit ? this.factorOf(unit, kind) : null;

            if (factor !== null) {
                return factor;
            }
        }

        return fallback;
    }

    private factorOf(unit: StepEntity, kind?: string): number | null {
        const type = unit.args[1];

        if (kind && !(type instanceof StepEnum && type.name === kind)) {
            return null;
        }

        if (unit.type === 'IFCSIUNIT') {
            const prefix =
                unit.args[2] instanceof StepEnum
                    ? (PREFIXES[unit.args[2].name] ?? 1)
                    : 1;

            return prefix;
        }

        if (unit.type.startsWith('IFCCONVERSIONBASEDUNIT')) {
            const measure = this.get(unit.args[3]);
            const value = measure ? numberOf(measure.args[0]) : null;
            const base = measure ? this.get(measure.args[1]) : undefined;

            return value !== null
                ? value * ((base && this.factorOf(base)) || 1)
                : null;
        }

        return null;
    }

    point(value: StepValue): V3 {
        const coordinates = this.get(value)?.args[0];
        const list = Array.isArray(coordinates)
            ? coordinates.map((c) => numberOf(c) ?? 0)
            : [];

        return [list[0] ?? 0, list[1] ?? 0, list[2] ?? 0];
    }

    direction(value: StepValue, fallback: V3): V3 {
        const entity = this.get(value);

        if (!entity) {
            return fallback;
        }

        const ratios = Array.isArray(entity.args[0])
            ? entity.args[0].map((c) => numberOf(c) ?? 0)
            : [];

        return unit([ratios[0] ?? 0, ratios[1] ?? 0, ratios[2] ?? 0]);
    }

    /** An IfcAxis2Placement (3D or 2D) as a frame. */
    axes(value: StepValue): Frame {
        const entity = this.get(value);

        if (!entity) {
            return IDENTITY;
        }

        const o = this.point(entity.args[0]);
        const z =
            entity.type === 'IFCAXIS2PLACEMENT3D'
                ? this.direction(entity.args[1], [0, 0, 1])
                : ([0, 0, 1] as V3);
        const ref = this.direction(
            entity.type === 'IFCAXIS2PLACEMENT3D'
                ? entity.args[2]
                : entity.args[1],
            [1, 0, 0],
        );
        const x = unit(minus(ref, scale(z, dot(ref, z))));

        return { o, x, y: cross(z, x), z };
    }

    /** A cartesian transformation operator (a mapped item's target) as a frame. */
    operator(value: StepValue): Frame {
        const entity = this.get(value);

        if (!entity) {
            return IDENTITY;
        }

        const three = entity.type.includes('3D');
        const z = three
            ? this.direction(entity.args[4], [0, 0, 1])
            : ([0, 0, 1] as V3);
        const ref = this.direction(entity.args[0], [1, 0, 0]);
        const x = unit(minus(ref, scale(z, dot(ref, z))));
        const k = numberOf(entity.args[3]) ?? 1;

        return {
            o: this.point(entity.args[2]),
            x: scale(x, k),
            y: scale(cross(z, x), k),
            z: scale(z, k),
        };
    }

    /** Where an object placement puts things, followed up its chain to the world. */
    frame(value: StepValue): Frame {
        const entity = this.get(value);

        if (!entity) {
            return IDENTITY;
        }

        const known = this.frames.get(entity.id);

        if (known) {
            return known;
        }

        // Guard against a placement relative to itself
        this.frames.set(entity.id, IDENTITY);
        const made =
            entity.type === 'IFCLOCALPLACEMENT'
                ? within(this.frame(entity.args[0]), this.axes(entity.args[1]))
                : IDENTITY;
        this.frames.set(entity.id, made);

        return made;
    }

    /** A product's frame. */
    placed(product: StepEntity): Frame {
        return this.frame(product.args[5]);
    }

    /** A product's representations, by identifier ("Body", "Axis", "FootPrint"). */
    representations(
        product: StepEntity,
    ): { id: string; items: StepEntity[] }[] {
        const shape = this.get(product.args[6]);
        const list = shape && Array.isArray(shape.args[2]) ? shape.args[2] : [];

        return list.flatMap((ref) => {
            const rep = this.get(ref);

            if (!rep) {
                return [];
            }

            const items = Array.isArray(rep.args[3])
                ? rep.args[3].map((r) => this.get(r)!).filter(Boolean)
                : [];

            return [
                {
                    id: typeof rep.args[1] === 'string' ? rep.args[1] : '',
                    items,
                },
            ];
        });
    }

    /** A curve's points in its own plane, as given (polylines, composite and indexed curves, trimmed lines, circles). */
    curve(entity: StepEntity | undefined): V3[] {
        if (!entity) {
            return [];
        }

        switch (entity.type) {
            case 'IFCPOLYLINE':
                return (entity.args[0] as StepValue[]).map((p) =>
                    this.point(p),
                );
            case 'IFCINDEXEDPOLYCURVE': {
                const list = this.get(entity.args[0]);
                const coordinates = Array.isArray(list?.args[0])
                    ? list.args[0]
                    : [];

                return coordinates.map((c) => {
                    const xyz = Array.isArray(c)
                        ? c.map((v) => numberOf(v) ?? 0)
                        : [];

                    return [xyz[0] ?? 0, xyz[1] ?? 0, xyz[2] ?? 0] as V3;
                });
            }
            case 'IFCCOMPOSITECURVE': {
                const points: V3[] = [];

                for (const ref of entity.args[0] as StepValue[]) {
                    const segment = this.get(ref);
                    let part = this.curve(this.get(segment?.args[2]));

                    if (
                        segment?.args[1] instanceof StepEnum &&
                        segment.args[1].name === 'F'
                    ) {
                        part = [...part].reverse();
                    }

                    for (const p of part) {
                        const last = points[points.length - 1];

                        if (!last || Math.hypot(...minus(p, last)) > 1e-9) {
                            points.push(p);
                        }
                    }
                }

                return points;
            }
            case 'IFCTRIMMEDCURVE': {
                const basis = this.get(entity.args[0]);
                const ends = [entity.args[1], entity.args[2]].map((trim) => {
                    const values = Array.isArray(trim) ? trim : [];
                    const point = values.find((v) => v instanceof StepRef);
                    const parameter = values
                        .map(numberOf)
                        .find((v) => v !== null);

                    return {
                        point: point ? this.point(point) : null,
                        parameter: parameter ?? null,
                    };
                });

                if (basis?.type === 'IFCLINE') {
                    const start = this.point(basis.args[0]);
                    const vector = this.get(basis.args[1]);
                    const d = scale(
                        this.direction(vector?.args[0] ?? null, [1, 0, 0]),
                        numberOf(vector?.args[1] ?? null) ?? 1,
                    );

                    return ends.map(
                        (end) =>
                            end.point ??
                            plus(start, scale(d, end.parameter ?? 0)),
                    );
                }

                if (basis?.type === 'IFCCIRCLE') {
                    const frame = this.axes(basis.args[0]);
                    const r = numberOf(basis.args[1]) ?? 0;
                    const [from, to] = ends.map((end) =>
                        end.point
                            ? Math.atan2(
                                  dot(minus(end.point, frame.o), frame.y),
                                  dot(minus(end.point, frame.o), frame.x),
                              )
                            : (end.parameter ?? 0) * this.angleUnit,
                    );
                    const sense = !(
                        entity.args[3] instanceof StepEnum &&
                        entity.args[3].name === 'F'
                    );
                    let sweep = sense ? to - from : from - to;
                    sweep =
                        ((sweep % (2 * Math.PI)) + 2 * Math.PI) %
                            (2 * Math.PI) || 2 * Math.PI;

                    return Array.from({ length: 9 }, (_, k) => {
                        const a = from + ((sense ? 1 : -1) * sweep * k) / 8;

                        return apply(frame, [
                            r * Math.cos(a),
                            r * Math.sin(a),
                            0,
                        ]);
                    });
                }

                return ends.flatMap((end) => (end.point ? [end.point] : []));
            }
            case 'IFCCIRCLE': {
                const frame = this.axes(entity.args[0]);
                const r = numberOf(entity.args[1]) ?? 0;

                return Array.from({ length: 16 }, (_, k) =>
                    apply(frame, [
                        r * Math.cos((k * Math.PI) / 8),
                        r * Math.sin((k * Math.PI) / 8),
                        0,
                    ]),
                );
            }
            default:
                return [];
        }
    }

    /** A profile's outline in its own plane. */
    profile(entity: StepEntity | undefined): V3[] {
        if (!entity) {
            return [];
        }

        if (entity.type.includes('RECTANGLEPROFILEDEF')) {
            const f = this.axes(entity.args[2]);
            const x = (numberOf(entity.args[3]) ?? 0) / 2;
            const y = (numberOf(entity.args[4]) ?? 0) / 2;

            return [
                [-x, -y, 0],
                [x, -y, 0],
                [x, y, 0],
                [-x, y, 0],
            ].map((p) => apply(f, p as V3));
        }

        if (entity.type === 'IFCCIRCLEPROFILEDEF') {
            const f = this.axes(entity.args[2]);
            const r = numberOf(entity.args[3]) ?? 0;

            return Array.from({ length: 16 }, (_, k) =>
                apply(f, [
                    r * Math.cos((k * Math.PI) / 8),
                    r * Math.sin((k * Math.PI) / 8),
                    0,
                ]),
            );
        }

        if (entity.type.startsWith('IFCARBITRARY')) {
            return this.curve(this.get(entity.args[2]));
        }

        return this.reachable(entity);
    }

    /** The first extruded solid a representation holds, through any booleans cutting it. */
    extrusion(items: StepEntity[]): { solid: StepEntity; frame: Frame } | null {
        for (let item of items) {
            let frame = IDENTITY;

            for (let depth = 0; depth < 8 && item; depth++) {
                if (item.type === 'IFCEXTRUDEDAREASOLID') {
                    return { solid: item, frame };
                }

                if (item.type.startsWith('IFCBOOLEAN')) {
                    item = this.get(item.args[1])!;
                } else if (item.type === 'IFCMAPPEDITEM') {
                    const source = this.get(item.args[0]);
                    frame = within(
                        frame,
                        within(
                            this.operator(item.args[1]),
                            this.axes(source?.args[0] ?? null),
                        ),
                    );
                    const mapped = this.get(source?.args[1] ?? null);
                    item = this.get(
                        Array.isArray(mapped?.args[3])
                            ? mapped.args[3][0]
                            : null,
                    )!;
                } else {
                    break;
                }
            }
        }

        return null;
    }

    /** Every point a representation item reaches, in the frame given. */
    points(item: StepEntity, frame: Frame, depth = 0): V3[] {
        if (depth > 6) {
            return [];
        }

        switch (item.type) {
            case 'IFCEXTRUDEDAREASOLID': {
                const at = within(frame, this.axes(item.args[1]));
                const d = scale(
                    this.direction(item.args[2], [0, 0, 1]),
                    numberOf(item.args[3]) ?? 0,
                );

                return this.profile(this.get(item.args[0])).flatMap((p) => [
                    apply(at, p),
                    apply(at, plus(p, d)),
                ]);
            }
            case 'IFCBOOLEANRESULT':
            case 'IFCBOOLEANCLIPPINGRESULT': {
                const first = this.get(item.args[1]);

                return first ? this.points(first, frame, depth + 1) : [];
            }
            case 'IFCMAPPEDITEM': {
                const source = this.get(item.args[0]);
                const mapped = this.get(source?.args[1] ?? null);
                const at = within(
                    frame,
                    within(
                        this.operator(item.args[1]),
                        this.axes(source?.args[0] ?? null),
                    ),
                );
                const items = Array.isArray(mapped?.args[3])
                    ? mapped.args[3]
                    : [];

                return items.flatMap((ref) => {
                    const one = this.get(ref);

                    return one ? this.points(one, at, depth + 1) : [];
                });
            }
            default:
                return this.reachable(item).map((p) => apply(frame, p));
        }
    }

    /** The points an entity reaches through its references (a brep's, a face set's). */
    reachable(start: StepEntity): V3[] {
        const seen = new Set<number>();
        const out: V3[] = [];
        const queue = [start];

        while (queue.length && seen.size < 50000) {
            const entity = queue.pop()!;

            if (seen.has(entity.id) || BODY_SKIP.has(entity.type)) {
                continue;
            }

            seen.add(entity.id);

            if (entity.type === 'IFCCARTESIANPOINT') {
                out.push(this.point(new StepRef(entity.id)));
                continue;
            }

            if (
                entity.type === 'IFCCARTESIANPOINTLIST3D' ||
                entity.type === 'IFCCARTESIANPOINTLIST2D'
            ) {
                for (const c of Array.isArray(entity.args[0])
                    ? entity.args[0]
                    : []) {
                    const xyz = Array.isArray(c)
                        ? c.map((v) => numberOf(v) ?? 0)
                        : [];
                    out.push([xyz[0] ?? 0, xyz[1] ?? 0, xyz[2] ?? 0]);
                }

                continue;
            }

            const visit = (value: StepValue) => {
                if (value instanceof StepRef) {
                    const next = this.entities.get(value.id);

                    if (next) {
                        queue.push(next);
                    }
                } else if (Array.isArray(value)) {
                    value.forEach(visit);
                }
            };
            entity.args.forEach(visit);
        }

        return out;
    }

    /** A product's body in the world, with its parts' (a stair's flights). */
    bodyOf(product: StepEntity): V3[] {
        const frame = this.placed(product);
        const reps = this.representations(product);
        const body = reps.filter(
            (r) =>
                r.id === 'Body' ||
                r.id === 'Facetation' ||
                r.id === 'Tessellation',
        );
        const own = (
            body.length
                ? body
                : reps.filter(
                      (r) =>
                          r.id !== 'Axis' &&
                          r.id !== 'FootPrint' &&
                          r.id !== 'Box',
                  )
        )
            .flatMap((r) => r.items)
            .flatMap((item) => this.points(item, frame));
        const parts = (this.parts.get(product.id) ?? []).flatMap((id) => {
            const part = this.entities.get(id);

            return part ? this.bodyOf(part) : [];
        });

        return [...own, ...parts];
    }

    /** A property (or quantity) from one of an object's sets, by the set's name and its own. */
    property(
        object: number,
        set: string,
        name: string,
    ): { value: StepValue; type: string } | null {
        for (const pset of this.psets.get(object) ?? []) {
            if (pset.args[2] !== set) {
                continue;
            }

            const list =
                pset.type === 'IFCELEMENTQUANTITY'
                    ? pset.args[5]
                    : pset.args[4];

            for (const ref of Array.isArray(list) ? list : []) {
                const property = this.get(ref);

                if (!property || property.args[0] !== name) {
                    continue;
                }

                if (property.type === 'IFCPROPERTYSINGLEVALUE') {
                    const nominal = property.args[2];

                    return nominal instanceof StepTyped
                        ? { value: nominal.value, type: nominal.type }
                        : { value: nominal, type: '' };
                }

                if (property.type.startsWith('IFCQUANTITY')) {
                    return { value: property.args[3], type: property.type };
                }
            }
        }

        return null;
    }

    text(object: number, set: string, name: string): string | null {
        const found = this.property(object, set, name);

        return typeof found?.value === 'string' ? found.value : null;
    }

    flag(object: number, set: string, name: string): boolean | null {
        const found = this.property(object, set, name);

        return found?.value instanceof StepEnum
            ? found.value.name === 'T'
            : null;
    }

    number(object: number, set: string, name: string): number | null {
        return numberOf(this.property(object, set, name)?.value ?? null);
    }
}

const numberOf = (value: StepValue): number | null =>
    typeof value === 'number'
        ? value
        : value instanceof StepTyped
          ? numberOf(value.value)
          : null;

const textOf = (value: StepValue): string | null =>
    typeof value === 'string' && value.trim()
        ? value
        : value instanceof StepTyped
          ? textOf(value.value)
          : null;

const enumOf = (value: StepValue): string | null =>
    value instanceof StepEnum ? value.name : null;

// --------------------------------------------------------------- Reading

const WALLS = ['IFCWALL', 'IFCWALLSTANDARDCASE', 'IFCWALLELEMENTEDCASE'];
const FURNITURE: Record<string, Piece['ifc']> = {
    IFCFURNITURE: 'IfcFurniture',
    IFCFURNISHINGELEMENT: 'IfcFurnishingElement',
    IFCSYSTEMFURNITUREELEMENT: 'IfcFurniture',
    IFCSANITARYTERMINAL: 'IfcSanitaryTerminal',
    IFCELECTRICAPPLIANCE: 'IfcElectricAppliance',
};
const ROOF_KINDS: Record<string, RoofKind> = {
    GABLE_ROOF: 'gable',
    HIP_ROOF: 'hip',
    HIPPED_GABLE_ROOF: 'hip',
    PAVILION_ROOF: 'hip',
    MANSARD_ROOF: 'hip',
    FLAT_ROOF: 'flat',
    SHED_ROOF: 'shed',
    BARREL_ROOF: 'arch',
};

/** A door's style and which way it is hung, from IFC's IfcDoorTypeOperationEnum. */
export function doorFromOperation(operation: string | null): {
    style: DoorStyle;
    left: boolean | null;
} {
    const op = operation ?? '';
    const left = /LEFT/.test(op) ? true : /RIGHT/.test(op) ? false : null;

    if (op.startsWith('DOUBLE_DOOR_SLIDING')) {
        return { style: 'double-sliding', left };
    }

    if (op.startsWith('DOUBLE_DOOR')) {
        return { style: 'double', left };
    }

    if (op.startsWith('SLIDING')) {
        return { style: 'sliding', left };
    }

    if (op.includes('ROLLING')) {
        return { style: 'roller', left: null };
    }

    if (op.includes('FOLDING')) {
        return { style: 'folding', left };
    }

    return { style: 'single', left };
}

export type IfcSummary = {
    schema: string;
    storeys: number;
    walls: number;
    doors: number;
    windows: number;
    rooms: number;
    stairs: number;
    furniture: number;
};

/**
 * An IFC file's plan: the storeys (settings.storeys), the house's north,
 * site and roof, and every wall, door, window, room, stair and piece of
 * furniture as items with fresh ids. Walls an IFC file draws some other
 * way (curved, or with neither an axis nor a body), and anything else in
 * it, are left out.
 */
export function importIfc(text: string): Imported & { summary: IfcSummary } {
    const model = new IfcModel(parseStep(text));
    const nextId = idMaker();
    const f = model.lengthUnit;
    // A world point (file units, x east, y north) on the board
    const board = (p: V3): Point => ({
        x: round(p[0] * f * 100),
        y: round(-p[1] * f * 100),
    });
    const cm = (value: number) => value * f * 100;
    const items: PlanItem[] = [];

    // ------------------------------------------------------------ Storeys
    const storeyEntities = model
        .of('IFCBUILDINGSTOREY')
        .map((entity) => {
            const placed = entity.args[5] ? model.placed(entity).o[2] : null;

            return { entity, z: placed ?? numberOf(entity.args[9]) ?? 0 };
        })
        .sort((p, q) => p.z - q.z);
    const storeys: Storey[] = storeyEntities.map(({ entity, z }, i) => ({
        id: `storey${i + 1}`,
        name:
            textOf(entity.args[2]) ??
            textOf(entity.args[7]) ??
            `Storey ${i + 1}`,
        elevation: round(cm(z)),
        height: 0,
    }));
    const storeyOfEntity = new Map(
        storeyEntities.map(({ entity }, i) => [entity.id, storeys[i]]),
    );
    const zOf = new Map(storeys.map((s, i) => [s.id, storeyEntities[i].z]));

    if (!storeys.length) {
        storeys.push({
            id: 'storey1',
            name: 'Ground floor',
            elevation: 0,
            height: 0,
        });
        zOf.set('storey1', 0);
    }

    /** The storey a thing is on: up its spatial parents, or the highest at or below it. */
    const storeyOf = (entity: StepEntity): Storey => {
        let at: number | undefined = entity.id;

        for (let depth = 0; depth < 8 && at !== undefined; depth++) {
            const storey = storeyOfEntity.get(at);

            if (storey) {
                return storey;
            }

            // An element's part is where the element is
            const whole = [...model.parts].find(([, parts]) =>
                parts.includes(at!),
            )?.[0];
            at = model.parent.get(at) ?? whole;
        }

        const z = entity.args[5] ? model.placed(entity).o[2] : 0;

        return (
            [...storeys].reverse().find((s) => zOf.get(s.id)! <= z + 1e-6) ??
            storeys[0]
        );
    };

    // -------------------------------------------------------------- Walls
    const wallsOf = new Map<number, PlanItem<WallPart>[]>();
    const wallHeights = new Map<string, number[]>();

    for (const entity of model.of(...WALLS)) {
        const storey = storeyOf(entity);
        const frame = model.placed(entity);
        const reps = model.representations(entity);
        const bodyItems = reps
            .filter((r) => r.id === 'Body')
            .flatMap((r) => r.items);
        const solid = model.extrusion(bodyItems);
        const material = model.materials.get(entity.id);
        const usage =
            material?.type === 'IFCMATERIALLAYERSETUSAGE' ? material : null;
        const layerSet = usage
            ? model.get(usage.args[0])
            : material?.type === 'IFCMATERIALLAYERSET'
              ? material
              : null;
        const layered = layerSet
            ? (Array.isArray(layerSet.args[0])
                  ? layerSet.args[0]
                  : []
              ).reduce<number>(
                  (sum, ref) =>
                      sum + (numberOf(model.get(ref)?.args[1] ?? null) ?? 0),
                  0,
              )
            : 0;
        const profile = solid ? model.get(solid.solid.args[0]) : undefined;
        const rectangular = profile?.type.includes('RECTANGLEPROFILEDEF')
            ? numberOf(profile.args[4])
            : null;
        const body = model.bodyOf(entity);
        const zs = body.map((p) => p[2]);
        const height = solid
            ? (numberOf(solid.solid.args[3]) ?? 0) *
              Math.abs(model.direction(solid.solid.args[2], [0, 0, 1])[2] || 1)
            : zs.length
              ? Math.max(...zs) - Math.min(...zs)
              : 0;
        let thickness = layered || rectangular || 0;
        let lines: [V3, V3][] = [];
        const axis = reps.find((r) => r.id === 'Axis')?.items[0];
        const axisPoints = model.curve(axis);

        if (axisPoints.length >= 2) {
            // Where the layers lie off the axis: their middle is the wall's centre line
            let shift = 0;

            if (usage && layered) {
                const offset = numberOf(usage.args[3]) ?? 0;
                const positive = enumOf(usage.args[2]) !== 'NEGATIVE';
                shift = positive ? offset + layered / 2 : offset - layered / 2;
            }

            const points = simplify(axisPoints).map((p) =>
                apply(frame, [p[0], p[1] + shift, 0]),
            );

            for (let i = 0; i + 1 < points.length; i++) {
                lines.push([points[i], points[i + 1]]);
            }
        } else if (body.length) {
            // No axis: the body's extent along the wall's own x, through its middle
            const u = unit([frame.x[0], frame.x[1], 0]);
            const v: V3 = [-u[1], u[0], 0];
            const us = body.map((p) => dot(minus(p, frame.o), u));
            const vs = body.map((p) => dot(minus(p, frame.o), v));
            const [u0, u1, v0, v1] = [
                Math.min(...us),
                Math.max(...us),
                Math.min(...vs),
                Math.max(...vs),
            ];
            const middle = (v0 + v1) / 2;

            thickness ||= v1 - v0;
            lines = [
                [
                    plus(frame.o, plus(scale(u, u0), scale(v, middle))),
                    plus(frame.o, plus(scale(u, u1), scale(v, middle))),
                ],
            ];
        }

        thickness = round(cm(thickness || 0.2));
        const exterior = model.flag(entity.id, 'Pset_WallCommon', 'IsExternal');
        const name = textOf(entity.args[2]);
        const made: PlanItem<WallPart>[] = [];

        for (const [p, q] of lines) {
            const part: WallPart = {
                storey: storey.id,
                a: board(p),
                b: board(q),
                thickness,
            };

            if (wallLength(part) < 1) {
                continue;
            }

            if (height > 0) {
                part.height = round(cm(height));
                wallHeights.set(storey.id, [
                    ...(wallHeights.get(storey.id) ?? []),
                    part.height,
                ]);
            }

            if (exterior !== null) {
                part.exterior = exterior;
            }

            made.push(
                wallItem(nextId(), part, name && name !== 'Wall' ? name : ''),
            );
        }

        wallsOf.set(entity.id, made);
        items.push(...made);
    }

    // Each storey's height: as said, or up to the next one, or its walls'
    storeys.forEach((storey, i) => {
        const entity = storeyEntities[i]?.entity;
        const said = entity
            ? model.number(
                  entity.id,
                  'Qto_BuildingStoreyBaseQuantities',
                  'GrossHeight',
              )
            : null;
        const next = storeys[i + 1];
        const walls = wallHeights.get(storey.id) ?? [];

        storey.height = round(
            said
                ? cm(said)
                : next
                  ? next.elevation - storey.elevation
                  : walls.length
                    ? Math.max(...walls)
                    : 280,
        );
    });

    // Walls as tall as their storey say nothing of it
    for (const item of items) {
        const part = item.plan as WallPart;
        const storey = storeys.find((s) => s.id === part.storey)!;

        if (
            part.height !== undefined &&
            Math.abs(part.height - storey.height) < 0.5
        ) {
            delete part.height;
        }
    }

    // --------------------------------------------------- Doors and windows
    for (const [openingId, hostId] of model.voids) {
        const walls = wallsOf.get(hostId);
        const hole = model.entities.get(openingId);

        if (!walls?.length || !hole) {
            continue;
        }

        const fillerId = model.fills.get(openingId);
        const filler =
            fillerId !== undefined ? model.entities.get(fillerId) : undefined;
        const kind =
            filler?.type === 'IFCWINDOW' ||
            filler?.type === 'IFCWINDOWSTANDARDCASE'
                ? 'window'
                : 'door';

        if (filler && !filler.type.startsWith('IFCDOOR') && kind !== 'window') {
            continue;
        }

        const points = model.bodyOf(hole);
        const shown = points.length
            ? points
            : filler
              ? model.bodyOf(filler)
              : [];
        const middle: V3 = shown.length
            ? scale(
                  shown.reduce((sum, p) => plus(sum, p), [0, 0, 0] as V3),
                  1 / shown.length,
              )
            : model.placed(filler ?? hole).o;
        const centre = board(middle);
        // On the nearest of its wall's runs
        const wall = walls.reduce((best, w) =>
            Math.abs(project(w.plan!, centre).off) <
            Math.abs(project(best.plan!, centre).off)
                ? w
                : best,
        );
        const host = wall.plan!;
        const storey = storeys.find((s) => s.id === host.storey)!;
        const along = shown.map((p) => project(host, board(p)).at);
        const zs = shown.map((p) => p[2]);
        const said = (index: number) =>
            filler ? numberOf(filler.args[index]) : null;
        const width = said(9)
            ? cm(said(9)!)
            : along.length
              ? Math.max(...along) - Math.min(...along)
              : 90;
        const height = said(8)
            ? cm(said(8)!)
            : zs.length
              ? cm(Math.max(...zs) - Math.min(...zs))
              : 200;
        const bottom = zs.length
            ? cm(Math.min(...zs) - zOf.get(storey.id)!)
            : 0;
        const at = along.length
            ? (Math.max(...along) + Math.min(...along)) / 2
            : project(host, centre).at;

        if (!filler && bottom > 30) {
            // A hole that is no doorway: a niche, a hatch
            continue;
        }

        // Which way it opens: its own y, against the wall's left
        const turned = model.placed(filler ?? hole).y;
        const left = leftOf(host);
        const side: 'left' | 'right' =
            turned[0] * left.x - turned[1] * left.y >= 0 ? 'left' : 'right';
        const ours = (name: string) =>
            model.text(fillerId ?? openingId, 'Zyrenn_Opening', name) ??
            model.text(openingId, 'Zyrenn_Opening', name);
        let style: DoorStyle | WindowStyle;
        let hinge: 'a' | 'b' = 'a';

        if (!filler) {
            style = 'opening';
        } else if (kind === 'door') {
            const { style: s, left: handed } = doorFromOperation(
                enumOf(filler.args[11] ?? null),
            );
            style = s;
            hinge = handed === null || handed === (side === 'left') ? 'a' : 'b';
        } else {
            const partitioning = enumOf(filler.args[11] ?? null) ?? '';
            style =
                partitioning.startsWith('DOUBLE') ||
                partitioning.startsWith('TRIPLE')
                    ? 'double-casement'
                    : 'casement';
        }

        const ourStyle = ours('Style');

        if (
            ourStyle &&
            (kind === 'door' ? isDoorStyle(ourStyle) : isWindowStyle(ourStyle))
        ) {
            style = ourStyle as DoorStyle | WindowStyle;
        }

        const part: OpeningPart = {
            storey: storey.id,
            wall: wall.id,
            at: round(Math.min(Math.max(at, 0), wallLength(host))),
            width: round(width),
            height: round(height),
            sill: kind === 'door' ? 0 : round(Math.max(0, bottom)),
            style,
            hinge:
                (ours('Hinge') as 'a' | 'b' | null) === 'b'
                    ? 'b'
                    : ours('Hinge') === 'a'
                      ? 'a'
                      : hinge,
            side:
                ours('Side') === 'left' || ours('Side') === 'right'
                    ? (ours('Side') as 'left' | 'right')
                    : side,
        };
        const name = filler ? textOf(filler.args[2]) : null;

        items.push(
            openingItem(
                nextId(),
                kind,
                host,
                part,
                name && name !== 'Door' && name !== 'Window' ? name : '',
            ),
        );
    }

    // -------------------------------------------------------------- Rooms
    for (const entity of model.of('IFCSPACE')) {
        const storey = storeyOf(entity);
        const frame = model.placed(entity);
        const reps = model.representations(entity);
        const foot = reps.find((r) => r.id === 'FootPrint')?.items[0];
        let outline: V3[] = foot
            ? model.curve(foot).map((p) => apply(frame, p))
            : [];

        if (outline.length < 3) {
            const solid = model.extrusion(
                reps.filter((r) => r.id === 'Body').flatMap((r) => r.items),
            );

            if (solid) {
                const at = within(
                    frame,
                    within(solid.frame, model.axes(solid.solid.args[1])),
                );
                outline = model
                    .profile(model.get(solid.solid.args[0]))
                    .map((p) => apply(at, p));
            }
        }

        let polygon: Polygon | null =
            outline.length >= 3 ? outline.map(board) : null;

        if (!polygon) {
            const body = model.bodyOf(entity).map(board);

            if (body.length) {
                const xs = body.map((p) => p.x);
                const ys = body.map((p) => p.y);
                const [x0, x1, y0, y1] = [
                    Math.min(...xs),
                    Math.max(...xs),
                    Math.min(...ys),
                    Math.max(...ys),
                ];
                polygon = [
                    { x: x0, y: y0 },
                    { x: x1, y: y0 },
                    { x: x1, y: y1 },
                    { x: x0, y: y1 },
                ];
            }
        }

        const placedAt = board(frame.o);
        const at = polygon
            ? inside(placedAt, polygon)
                ? placedAt
                : labelPoint(polygon)
            : placedAt;
        const name = textOf(entity.args[7]) ?? textOf(entity.args[2]) ?? 'Room';
        const use = useOf(textOf(entity.args[4]), name);
        const part: RoomPart = {
            storey: storey.id,
            floor:
                finishOf(
                    model.text(
                        entity.id,
                        'Pset_SpaceCoveringRequirements',
                        'FloorCovering',
                    ),
                ) ?? floorFor(use),
        };
        const walls = finishOf(
            model.text(
                entity.id,
                'Pset_SpaceCoveringRequirements',
                'WallCovering',
            ),
        );
        const ceiling = model.number(
            entity.id,
            'Qto_SpaceBaseQuantities',
            'FinishCeilingHeight',
        );
        const colour = model.text(entity.id, 'Zyrenn_Space', 'WallColour');

        if (walls) {
            part.walls = walls;
        }

        if (colour) {
            part.wallColour = colour;
        }

        if (ceiling) {
            part.ceiling = round(cm(ceiling));
        }

        if (use) {
            part.use = use;
        }

        items.push(
            roomItem(
                nextId(),
                polygon && !Number.isFinite(at.x) ? centroid(polygon) : at,
                name,
                part,
            ),
        );
    }

    // ------------------------------------------------ Stairs, furniture
    /** The box a product fills, in its placement's turn: top left on the board, size, turn, bottom and top. */
    const boxOf = (entity: StepEntity) => {
        const frame = model.placed(entity);
        const body = model.bodyOf(entity);

        if (!body.length) {
            return null;
        }

        const u = unit([frame.x[0], frame.x[1], 0]);
        const v: V3 = [-u[1], u[0], 0];
        const us = body.map((p) => dot(minus(p, frame.o), u));
        const vs = body.map((p) => dot(minus(p, frame.o), v));
        const zs = body.map((p) => p[2]);
        const [u0, u1, v0, v1] = [
            Math.min(...us),
            Math.max(...us),
            Math.min(...vs),
            Math.max(...vs),
        ];
        // The board's y runs against IFC's, so the box's top is its far side in v
        const corner = plus(frame.o, plus(scale(u, u0), scale(v, v1)));

        return {
            topLeft: board(corner),
            width: cm(u1 - u0),
            height: cm(v1 - v0),
            rotation: (-Math.atan2(u[1], u[0]) * 180) / Math.PI,
            bottom: Math.min(...zs),
            top: Math.max(...zs),
        };
    };

    const flights = new Set(
        model
            .of('IFCSTAIR')
            .flatMap((stair) => model.parts.get(stair.id) ?? []),
    );

    for (const entity of model
        .of('IFCSTAIR', 'IFCSTAIRFLIGHT')
        .filter((e) => !flights.has(e.id))) {
        const box = boxOf(entity);

        if (!box) {
            continue;
        }

        const storey = storeyOf(entity);
        const toName = model.text(entity.id, 'Zyrenn_Stair', 'To');
        const to = toName ? storeys.find((s) => s.name === toName) : undefined;
        const above = storeys.find((s) => s.elevation > storey.elevation);
        const rise =
            (to ?? above)
                ? (to ?? above)!.elevation - storey.elevation
                : storey.height;
        const risers =
            model.number(entity.id, 'Pset_StairCommon', 'NumberOfRiser') ??
            (entity.type === 'IFCSTAIRFLIGHT'
                ? numberOf(entity.args[8])
                : null);
        const part: StairPart = { storey: storey.id };

        if (to) {
            part.to = to.id;
        }

        if (risers && risers !== Math.max(1, Math.ceil(rise / MAX_RISER))) {
            part.risers = risers;
        }

        if (model.flag(entity.id, 'Zyrenn_Stair', 'Reverse')) {
            part.reverse = true;
        }

        const name = textOf(entity.args[2]);
        items.push(
            boxItem(
                nextId(),
                'stair',
                box.topLeft,
                box.width,
                box.height,
                box.rotation,
                name && name !== 'Stair' ? name : '',
                part,
            ),
        );
    }

    for (const [type, ifc] of Object.entries(FURNITURE)) {
        for (const entity of model.of(type)) {
            const box = boxOf(entity);

            if (!box) {
                continue;
            }

            const storey = storeyOf(entity);
            const name = textOf(entity.args[2]);
            const said = model.text(entity.id, 'Zyrenn_Furniture', 'Piece');
            const piece =
                said && (pieceOf(said) || said === 'box')
                    ? said
                    : matchPiece(
                          name,
                          { width: box.width, depth: box.height },
                          ifc,
                      );
            const lift = cm(box.bottom - zOf.get(storey.id)!);
            const part: FurniturePart = {
                storey: storey.id,
                piece,
                height: round(cm(box.top - box.bottom)),
            };
            const colour = model.text(entity.id, 'Zyrenn_Furniture', 'Colour');

            if (lift > 1) {
                part.lift = round(lift);
            }

            if (colour) {
                part.colour = colour;
            }

            items.push(
                boxItem(
                    nextId(),
                    'furniture',
                    box.topLeft,
                    box.width,
                    box.height,
                    box.rotation,
                    name && name !== pieceLabel(piece) ? name : '',
                    part,
                ),
            );
        }
    }

    // ------------------------------------------------------- The settings
    const settings: Partial<PlanSettings> = { storeys };
    const context = model
        .of('IFCGEOMETRICREPRESENTATIONCONTEXT')
        .find((c) => c.args[1] === 'Model' || c.args[1] === undefined);
    const north = context ? model.get(context.args[5]) : undefined;

    if (north) {
        const d = model.direction(new StepRef(north.id), [0, 1, 0]);
        settings.north = round(
            ((((Math.atan2(d[0], d[1]) * 180) / Math.PI) % 360) + 360) % 360,
            3,
        );
    }

    const site = model.of('IFCSITE')[0];
    const lat = site ? compoundOf(site.args[9]) : null;
    const lng = site ? compoundOf(site.args[10]) : null;

    if (lat !== null && lng !== null) {
        settings.site = { lat: round(lat, 7), lng: round(lng, 7) };
    }

    const roof = model.of('IFCROOF')[0];

    if (roof) {
        const kind = model.text(
            roof.id,
            'Zyrenn_Roof',
            'Kind',
        ) as RoofKind | null;
        const pitch = model.number(roof.id, 'Zyrenn_Roof', 'Pitch');
        const overhang = model.number(roof.id, 'Zyrenn_Roof', 'Overhang');
        const finish = model.text(roof.id, 'Zyrenn_Roof', 'Finish');
        const along = model.text(roof.id, 'Zyrenn_Roof', 'Along');

        settings.roof = {
            kind:
                kind ??
                ROOF_KINDS[enumOf(roof.args[8] ?? null) ?? ''] ??
                'gable',
            pitch:
                pitch !== null
                    ? round((pitch * model.angleUnit * 180) / Math.PI, 3)
                    : 30,
            overhang: overhang !== null ? round(cm(overhang)) : 60,
            finish:
                finish === 'metal' ||
                finish === 'concrete' ||
                finish === 'shingle'
                    ? finish
                    : 'tile',
            along: along === 'x' || along === 'y' ? along : 'auto',
        };
    } else {
        settings.roof = {
            kind: 'none',
            pitch: 30,
            overhang: 60,
            finish: 'tile',
            along: 'auto',
        };
    }

    // New walls as thick as most of this file's are
    const common = (outside: boolean) => {
        const counts = new Map<number, number>();

        for (const item of items) {
            const part = item.plan as WallPart;

            if (item.kind === 'wall' && !!part.exterior === outside) {
                counts.set(
                    part.thickness,
                    (counts.get(part.thickness) ?? 0) + 1,
                );
            }
        }

        return [...counts].sort((p, q) => q[1] - p[1])[0]?.[0];
    };
    const exterior = common(true);
    const interior = common(false);

    if (exterior) {
        settings.exterior = exterior;
    }

    if (interior) {
        settings.interior = interior;
    }

    const count = (kind: string) =>
        items.filter((item) => item.kind === kind).length;
    const schema = /FILE_SCHEMA\s*\(\s*\(\s*'([^']*)'/i.exec(text)?.[1] ?? '';

    return {
        settings,
        items,
        summary: {
            schema,
            storeys: storeys.length,
            walls: count('wall'),
            doors: count('door'),
            windows: count('window'),
            rooms: count('room'),
            stairs: count('stair'),
            furniture: count('furniture'),
        },
    };
}

/** IFC's compound plane angle (degrees, minutes, seconds, millionths) as degrees. */
function compoundOf(value: StepValue): number | null {
    if (!Array.isArray(value) || !value.length) {
        return null;
    }

    const [d = 0, mins = 0, s = 0, micro = 0] = value.map(
        (v) => numberOf(v) ?? 0,
    );

    return d + mins / 60 + s / 3600 + micro / 3.6e9;
}

/** A line's points with those along the way (on a straight run) left out. */
function simplify(points: V3[]): V3[] {
    const out: V3[] = [];

    for (const p of points) {
        const last = out[out.length - 1];

        if (last && Math.hypot(p[0] - last[0], p[1] - last[1]) < 1e-9) {
            continue;
        }

        if (out.length >= 2) {
            const a = out[out.length - 2];
            const turn =
                (last[0] - a[0]) * (p[1] - a[1]) -
                (last[1] - a[1]) * (p[0] - a[0]);
            const reach = Math.hypot(p[0] - a[0], p[1] - a[1]);

            if (Math.abs(turn) / (reach || 1) < 1e-6) {
                out[out.length - 1] = p;
                continue;
            }
        }

        out.push(p);
    }

    return out;
}
