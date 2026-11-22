// What every part of the IFC export stands on (#140): who made the file and
// its units, the geometry each thing is drawn with (points, placements,
// polylines, profiles, extrusions, the representation contexts) and property
// and quantity sets. ifc.ts makes one kit a file and builds the plan with it.
import type { PlanSettings, Point } from '../model';
import { globalId } from './ifcIds';
import type { Arg, Ref, Step } from './stepWrite';
import { DERIVED, Typed, e, int, round9 } from './stepWrite';

/** The application's name in the file. */
export const APPLICATION = 'Zyrenn floor plans';

export const m = (units: number) => units / 100;

/** A board point as IFC's x east, y north, in metres. */
export const ifcXY = (p: Point): [number, number] => [m(p.x), -m(p.y)];

/** The file's own entities, and the makers of the rest, adding to `step`. */
export function ifcKit(
    step: Step,
    settings: PlanSettings,
    salt: string,
    date: Date,
    author: string,
) {
    const id = (key: string) => globalId(salt, key);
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

    return {
        id,
        add,
        history,
        units,
        context,
        local,
        polyline,
        rectangle,
        outline,
        extruded,
        axis,
        footPrint,
        shape,
        solid,
        properties,
        quantities,
        quantityLength,
        quantityArea,
    };
}

export type IfcKit = ReturnType<typeof ifcKit>;
