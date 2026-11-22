// Each piece of a storey made in IFC (#140): a door or window filling the
// opening that voids its wall, a room as an IfcSpace raised from its floor
// with its quantities, a stair and a piece of furniture as the box they
// fill, each with its property sets.
import { pieceOf } from '../furniture';
import type { Piece } from '../furniture';
import type { Polygon, RoomShape } from '../geometry';
import type {
    DoorStyle,
    Furniture,
    Opening,
    PlanItem,
    Room,
    Stair,
    Storey,
    Wall,
    WindowStyle,
} from '../model';
import { MAX_RISER, clampAt } from '../model';
import type { IfcKit } from './ifcKit';
import { ifcXY, m } from './ifcKit';
import type { Arg, Enum, Ref } from './stepWrite';
import { Typed, bool, e, int, label, positive, round9 } from './stepWrite';

/** How deep a door's leaf and a window's frame are drawn in their opening, board units. */
const LEAF = 5;
const FRAME = 10;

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

const perimeter = (polygon: Polygon) =>
    polygon.reduce((sum, p, i) => {
        const q = polygon[(i + 1) % polygon.length];

        return sum + Math.hypot(q.x - p.x, q.y - p.y);
    }, 0);

/** The makers of a storey's pieces, placed in `storeyPlacement`. */
export function storeyKinds(
    kit: IfcKit,
    storeyPlacement: Ref,
    storeys: Storey[],
) {
    const {
        add,
        id,
        history,
        local,
        shape,
        solid,
        extruded,
        rectangle,
        outline,
        polyline,
        footPrint,
        properties,
        quantities,
        quantityLength,
        quantityArea,
    } = kit;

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
            opening.kind === 'door' ? 'Pset_DoorCommon' : 'Pset_WindowCommon',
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
                quantityLength('NetPerimeter', perimeter(found.outline) / 100),
            );
        }

        quantities(room.id, ref, 'Qto_SpaceBaseQuantities', measured);
        properties(room.id, [ref], 'Pset_SpaceCommon', [
            ['IsExternal', bool(room.plan.use === 'balcony')],
        ]);
        properties(room.id, [ref], 'Pset_SpaceCoveringRequirements', [
            ['FloorCovering', label(room.plan.floor)],
            ...(room.plan.walls
                ? [['WallCovering', label(room.plan.walls)] as [string, Arg]]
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
            ...(kind === 'IFCFURNISHINGELEMENT' ? args : [...args, predefined]),
        );
        properties(item.id, [ref], 'Zyrenn_Furniture', [
            ['Piece', label(item.plan.piece)],
            ...(item.plan.colour
                ? [['Colour', label(item.plan.colour)] as [string, Arg]]
                : []),
        ]);

        return ref;
    }

    return { openingOf, spaceOf, stairOf, furnitureOf };
}
