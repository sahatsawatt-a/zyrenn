// An IFC file read in as a floor plan: its storeys, walls, doors, windows,
// rooms, stairs and furniture, from IFC4 or IFC2x3 as Revit, ArchiCAD and
// Zyrenn's own exporter (ifc.ts) write them.
//
// The STEP file (ISO 10303-21) is read whole into its numbered entities
// (stepRead.ts), made a model of them (ifcModel.ts), and the plan is found
// from what the entities say. A wall is its Axis line (or, without one, its body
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

import type { V3 } from './ifcModel';
import {
    IfcModel,
    apply,
    dot,
    enumOf,
    minus,
    numberOf,
    plus,
    scale,
    textOf,
    unit,
    within,
} from './ifcModel';
import type { StepEntity, StepValue } from './stepRead';
import { StepRef, parseStep } from './stepRead';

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
