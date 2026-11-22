// An IFC file's entities as a model (#140): looked up by type, the
// relationships between them (spatial parents, parts, property sets,
// materials, openings and what fills them) found once, every placement
// followed up its chain into a frame in the world, lengths and angles in the
// file's own units, and the curves, bodies and boxes its shapes are drawn
// with. ifcRead.ts reads a floor plan from it.
import type { StepEntity, StepValue } from './stepRead';
import { StepEnum, StepRef, StepTyped } from './stepRead';

export type V3 = [number, number, number];

/** A frame: its origin and axes, each in the world's coordinates. */
type Frame = { o: V3; x: V3; y: V3; z: V3 };

const IDENTITY: Frame = {
    o: [0, 0, 0],
    x: [1, 0, 0],
    y: [0, 1, 0],
    z: [0, 0, 1],
};

export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
];
export const scale = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
export const plus = (a: V3, b: V3): V3 => [
    a[0] + b[0],
    a[1] + b[1],
    a[2] + b[2],
];
export const minus = (a: V3, b: V3): V3 => [
    a[0] - b[0],
    a[1] - b[1],
    a[2] - b[2],
];
export const unit = (a: V3): V3 => {
    const l = Math.hypot(...a) || 1;

    return scale(a, 1 / l);
};

/** A point in a frame, in the world. */
export const apply = (f: Frame, p: V3): V3 =>
    plus(f.o, plus(scale(f.x, p[0]), plus(scale(f.y, p[1]), scale(f.z, p[2]))));
/** A direction in a frame, in the world. */
const turnBy = (f: Frame, d: V3): V3 =>
    plus(scale(f.x, d[0]), plus(scale(f.y, d[1]), scale(f.z, d[2])));
/** A frame within a frame, in the world. */
export const within = (outer: Frame, inner: Frame): Frame => ({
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
export class IfcModel {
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

export const numberOf = (value: StepValue): number | null =>
    typeof value === 'number'
        ? value
        : value instanceof StepTyped
          ? numberOf(value.value)
          : null;

export const textOf = (value: StepValue): string | null =>
    typeof value === 'string' && value.trim()
        ? value
        : value instanceof StepTyped
          ? textOf(value.value)
          : null;

export const enumOf = (value: StepValue): string | null =>
    value instanceof StepEnum ? value.name : null;
