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
import { area, storeyShape, wallOutlines } from '../geometry';
import type { PlanItem, PlanSettings, Point, Wall } from '../model';
import { piecesOn, settingsOf, wallHeight, wallLength } from '../model';
import { ifcKit, APPLICATION, ifcXY, m } from './ifcKit';
import { storeyKinds } from './ifcPieces';
import type { Ref } from './stepWrite';
import {
    Step,
    Typed,
    bool,
    compound,
    e,
    label,
    length,
    round9,
    stepString,
} from './stepWrite';

// ------------------------------------------------------------- The export

export type IfcOptions = {
    /** Mixed into every GlobalId: the board's own id keeps a board's ids its own. */
    salt?: string;
    /** When the file is made (FILE_NAME and the owner history). */
    date?: Date;
    /** Who made it, for FILE_NAME and the owner history. */
    author?: string;
};

/** How thick a storey's floor slab is drawn, board units. */
const SLAB = 15;

const ROOF_TYPES: Record<string, string> = {
    gable: 'GABLE_ROOF',
    hip: 'HIP_ROOF',
    flat: 'FLAT_ROOF',
    shed: 'SHED_ROOF',
    arch: 'BARREL_ROOF',
};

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
    const step = new Step();
    const kit = ifcKit(step, settings, salt, date, author);
    const {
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
        shape,
        solid,
        properties,
        quantities,
        quantityLength,
        quantityArea,
    } = kit;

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
        const { openingOf, spaceOf, stairOf, furnitureOf } = storeyKinds(
            kit,
            storeyPlacement,
            storeys,
        );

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
