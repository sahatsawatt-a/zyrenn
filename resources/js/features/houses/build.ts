// A house in 3D, raised from its floor plan (#140): each storey's walls
// stood up to their height with their doors' and windows' openings cut
// through (Manifold, from the outlines floorplans/geometry draws), the doors
// and windows fitted in them, floors and ceilings in each room, a concrete
// slab under it all, stairs up to the storey above with a hole in its floor,
// the furniture, and a roof over the top -- hipped, gabled, a lean-to or
// flat -- on a lawn.
//
// The plan is in centimetres with y down the screen; the 3D is in metres with
// y up (glTF's way): three's x is the plan's x, its z the plan's y, its y the
// height above the ground floor's finished floor. "Plan metres" below are the
// plan's x and y in metres: three's x and z.
//
// Everything is named as it goes out in a glTF -- "Ground floor / Wall w12"
// -- with its IFC class, its item's id and its storey in userData; ceilings
// are marked `ceiling` and roofs `roof`, so a view can take them off.
//
// The parts are in build/: the solids and their meshes (solids.ts), the
// walls (walls.ts), floors, ceilings and their lights (rooms.ts, lights.ts),
// doors and windows (fittings.ts), stairs (stairs.ts), furniture
// (furnish.ts), the roof (roof.ts, its shape in roofShape.ts).
import type { ManifoldToplevel } from 'manifold-3d/manifold';
import { Box3, Group, Mesh, PlaneGeometry } from 'three';
import type { BufferGeometry } from 'three';
import { inside, storeyShape } from '@/features/floorplans/geometry';
import type { Polygon } from '@/features/floorplans/geometry';
import { piecesOn, settingsOf } from '@/features/floorplans/model';
import type {
    PlanItem,
    PlanSettings,
    Point,
    Stair,
    Storey,
} from '@/features/floorplans/model';
import { fitOpenings } from './build/fittings';
import { furnish } from './build/furnish';
import { raiseRoofs } from './build/roof';
import { floorsAndCeilings } from './build/rooms';
import { boxCorners, kitOf, M, named, toPlanMetres } from './build/solids';
import { buildStair } from './build/stairs';
import type {
    Level,
    HouseModel,
    HouseOptions,
    HouseStair,
    Segment,
} from './build/types';
import { raiseWalls, walkerEdges } from './build/walls';
import { HouseMaterials, metreUv } from './materials';

export { FINISH, ROOF_THICKNESS, SLAB, boxCorners } from './build/solids';
export { coverWithRectangles, mainAngle } from './build/roofShape';
export type {
    HouseDoor,
    HouseModel,
    HouseOptions,
    HouseRoom,
    HouseStair,
    HouseStorey,
    Segment,
} from './build/types';

/**
 * Builds the house from a plan's items and settings. `wasm` is Manifold,
 * loaded (loadManifold from features/designs/engine/manifold).
 */
export function buildHouse(
    wasm: ManifoldToplevel,
    items: PlanItem[],
    saved: Partial<PlanSettings> | null | undefined,
    options: HouseOptions = {},
): HouseModel {
    const settings = settingsOf(saved);
    const m = options.materials ?? new HouseMaterials();
    const ownMaterials = !options.materials;
    const kit = kitOf(wasm, m, settings);
    const { made } = kit;
    const shown = items.filter((item) => !item.hidden);
    const storeys = [...settings.storeys].sort(
        (a, b) => a.elevation - b.elevation,
    );
    const house = named(new Group(), 'House', { ifc: 'IfcBuilding' });
    const result: HouseModel = {
        group: house,
        site: new Mesh(),
        storeys: [],
        doors: [],
        stairs: [],
        rooms: [],
        groundY: -settings.raised * M,
        colliders: () => [],
        bounds: new Box3(),
        dispose: () => {},
    };
    const colliders = new Map<string, Segment[]>();
    const footprints = new Map<string, Polygon[]>();
    const tops = new Map<string, number>();
    const exterior = m.finish(settings.walls.outside, settings.walls.colour);
    // What a building is clad in above its walls -- a warehouse's metal sheet
    // -- and so the ends under its roof too
    const clad = settings.walls.above
        ? m.finish(
              settings.walls.above,
              settings.walls.aboveColour ?? '#3a4354',
          )
        : null;

    /** The storey a stair arrives at. */
    const targetOf = (stair: Stair, index: number): Storey | null =>
        (stair.plan.to
            ? storeys.find(
                  (s) =>
                      s.id === stair.plan.to &&
                      s.elevation > storeys[index].elevation,
              )
            : null) ??
        storeys[index + 1] ??
        null;
    const stairsUp = storeys.map((_, index) =>
        piecesOn(shown, storeys[index].id).stairs.map((stair) => ({
            stair,
            to: targetOf(stair, index),
        })),
    );

    // Each storey's walls and rooms, and the rooms on it open to the one
    // below -- a mezzanine's void over a double-height hall -- where it has
    // no floor; the lowest storey has the ground under it all
    const shapes = storeys.map((storey) =>
        storeyShape(wasm, piecesOn(shown, storey.id)),
    );
    const voids = shapes.map((shape, index) =>
        index === 0
            ? []
            : shape.rooms
                  .filter((room) => room.room?.plan.void)
                  .map((room) => room.outline),
    );

    // Lifts rising from a storey through the ones above: each leaves a shaft
    // through their floors (and the ceilings under them), the walker kept out
    const lifts = storeys.flatMap((storey) =>
        piecesOn(shown, storey.id)
            .furniture.filter((item) => item.plan.piece === 'goods-lift')
            .map((item) => ({
                item,
                corners: boxCorners(item),
                from: storey.elevation,
                top: storey.elevation + (item.plan.height ?? 0),
            })),
    );
    /** The shafts of the lifts going up through a storey's floor. */
    const shaftsThrough = (storey: Storey | null) =>
        storey
            ? lifts.filter(
                  (lift) =>
                      storey.elevation > lift.from &&
                      storey.elevation < lift.top - 50,
              )
            : [];

    try {
        storeys.forEach((storey, index) => {
            const e = storey.elevation;
            const upper = storeys[index + 1] ?? null;
            const pieces = piecesOn(shown, storey.id);
            const shape = shapes[index];
            const group = named(new Group(), storey.name, {
                storey: storey.id,
                ifc: 'IfcBuildingStorey',
            });
            const label = (what: string) => `${storey.name} / ${what}`;
            const top =
                e +
                (upper
                    ? Math.min(storey.height, upper.elevation - e - 0.5)
                    : storey.height);
            // Stairs coming up into this storey leave a hole in its floor;
            // stairs going up from it, one in its ceilings
            const holesIn = [
                ...stairsUp
                    .flatMap((list) =>
                        list.filter((s) => s.to?.id === storey.id),
                    )
                    .map((s) => boxCorners(s.stair)),
                ...voids[index],
                ...shaftsThrough(storey).map((lift) => lift.corners),
            ];
            const holesUp = [
                ...stairsUp[index]
                    .filter((s) => s.to)
                    .map((s) => boxCorners(s.stair)),
                ...(voids[index + 1] ?? []),
                ...shaftsThrough(upper).map((lift) => lift.corners),
            ];
            const rooms = shape.rooms.map((room) => ({
                shape: room,
                metres: toPlanMetres(room.outline),
                // Blocks of walls standing free in it: not its floor
                islands: room.islands.map(toPlanMetres),
            }));
            const onFloor = (
                p: Point,
                room: { metres: Polygon; islands: Polygon[] },
            ) =>
                inside(p, room.metres) &&
                !room.islands.some((island) => inside(p, island));
            const footprint = shape.footprint.map(toPlanMetres);
            const roomAt = (p: Point) =>
                rooms.find((room) => onFloor(p, room))?.shape ?? null;
            const inFootprint = (p: Point) =>
                footprint.some((polygon) => inside(p, polygon));

            footprints.set(storey.id, shape.footprint);
            tops.set(storey.id, top);
            house.add(group);

            const level: Level = {
                storey,
                index,
                e,
                upper,
                pieces,
                shape,
                group,
                label,
                top,
                holesIn,
                holesUp,
                rooms,
                onFloor,
                roomAt,
                inFootprint,
                footprint,
            };

            // ---- walls ----

            const { walls, wallById } = raiseWalls(kit, level, exterior, clad);

            // ---- what the walker bumps into ----

            colliders.set(
                storey.id,
                walkerEdges(kit, level, walls, wallById, shaftsThrough(storey)),
            );

            // ---- floors and ceilings ----

            floorsAndCeilings(kit, level, result.rooms);

            // ---- doors and windows ----

            fitOpenings(m, level, wallById, result.doors);

            // ---- furniture ----

            furnish(kit, level, storeys);

            // ---- stairs ----

            for (const { stair, to } of stairsUp[index]) {
                const rise = (to ? to.elevation : e + storey.height) - e;

                if (rise < 10 || stair.width < 20 || stair.height < 20) {
                    continue;
                }

                const built = buildStair(stair, e, rise, m);
                named(built.group, label(`Stair ${stair.id}`), {
                    ifc: 'IfcStair',
                    id: stair.id,
                    storey: storey.id,
                });
                group.add(built.group);
                const record: HouseStair = {
                    ...built.record,
                    id: stair.id,
                    storey: storey.id,
                    to: to?.id ?? null,
                };
                result.stairs.push(record);
            }

            result.storeys.push({
                id: storey.id,
                name: storey.name,
                floorY: e * M,
                height: storey.height * M,
                top: top * M,
                footprint,
                group,
            });
        });

        // A stair's sides keep the walker on it; its top end is open on the
        // storey it reaches, its foot on the one it leaves
        for (const stair of result.stairs) {
            const [s0, s1, s2, s3] = stair.polygon;
            const sides: Segment[] = [
                [s0, s1],
                [s3, s2],
            ];
            colliders.get(stair.storey)?.push(...sides, [s1, s2]);

            if (stair.to) {
                colliders.get(stair.to)?.push(...sides, [s0, s3]);
            }
        }

        raiseRoofs(kit, {
            storeys,
            built: result.storeys,
            footprints,
            tops,
            exterior,
            clad,
        });

        // ---- the lawn, and what it all comes to ----

        house.updateMatrixWorld(true);
        result.bounds = new Box3().setFromObject(house);
        const middle = result.bounds.isEmpty()
            ? { x: 0, z: 0 }
            : {
                  x: (result.bounds.min.x + result.bounds.max.x) / 2,
                  z: (result.bounds.min.z + result.bounds.max.z) / 2,
              };
        const span = result.bounds.isEmpty()
            ? 10
            : Math.max(
                  result.bounds.max.x - result.bounds.min.x,
                  result.bounds.max.z - result.bounds.min.z,
              );
        const lawn = new PlaneGeometry(
            Math.max(60, span * 4),
            Math.max(60, span * 4),
        );
        lawn.rotateX(-Math.PI / 2);
        lawn.translate(middle.x, -settings.raised * M, middle.z);
        const plainLawn = lawn.toNonIndexed();
        lawn.dispose();
        metreUv(plainLawn);
        plainLawn.computeBoundingBox();
        result.site = named(new Mesh(plainLawn, m.grass()), 'Site / Ground', {
            ifc: 'IfcSite',
        });
        result.site.receiveShadow = true;
    } finally {
        made.forEach((thing) => thing.delete());
    }

    result.colliders = (storey: string) => colliders.get(storey) ?? [];
    result.dispose = () => {
        const geometries = new Set<BufferGeometry>();
        house.traverse((object) => {
            if (object instanceof Mesh) {
                geometries.add(object.geometry);
            }
        });
        geometries.add(result.site.geometry);
        geometries.forEach((geometry) => geometry.dispose());

        if (ownMaterials) {
            m.dispose();
        }
    };

    return result;
}
