// A storey's slab and each room's floor and ceiling: a hole where a stair
// comes up or a lift goes through, none under a room open to the one below,
// a ceiling of the room's own make (and its lights), and the room as the
// walker and the views know it.
import { wallsTop } from '@/features/floorplans/geometry';
import { ceilingKindOf } from '@/features/floorplans/model';
import { ceilingLights } from './lights';
import { FINISH, LID, M, meshOfSolid, named, SLAB } from './solids';
import type { Kit } from './solids';
import type { Level, HouseRoom } from './types';

/** The storey's slab, and its rooms' floors and ceilings; each room said in `rooms`. */
export function floorsAndCeilings(
    kit: Kit,
    level: Level,
    found: HouseRoom[],
): void {
    const { keep, section, prism, unionSections, m, settings } = kit;
    const {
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
    } = level;

    const concrete = m.concrete();

    if (shape.footprint.length) {
        let slab = unionSections(
            shape.footprint.map((polygon) => section([polygon])),
        );

        if (holesIn.length) {
            slab = keep(slab.subtract(section(holesIn)));
        }

        // The lowest storey's slab fills from a little into the
        // ground up to its floor, however high it is raised
        const lowest = index === 0;
        const mesh = meshOfSolid(
            prism(
                slab,
                lowest ? e - settings.raised - 5 : e - FINISH - SLAB,
                e - FINISH,
            ),
            concrete,
        );

        if (mesh) {
            named(mesh, label('Slab'), {
                ifc: 'IfcSlab',
                storey: storey.id,
            });
            mesh.receiveShadow = true;
            mesh.castShadow = true;
            group.add(mesh);
        }
    }

    const ceilingLimit = upper
        ? upper.elevation - e - FINISH - SLAB - 1
        : top - e - 2;

    rooms.forEach(({ shape: room, metres, islands }, k) => {
        const item = room.room;
        const name =
            item?.text?.trim() ||
            (item?.plan.use
                ? item.plan.use[0].toUpperCase() + item.plan.use.slice(1)
                : `Room ${k + 1}`);
        const id = item?.id ?? `${storey.id}-space-${k + 1}`;
        let floor = section([room.outline]);

        if (room.islands.length) {
            floor = keep(floor.subtract(section(room.islands)));
        }

        if (holesIn.length) {
            floor = keep(floor.subtract(section(holesIn)));
        }

        // Open to below: the hall under it rises through, no floor
        const floorMesh = item?.plan.void
            ? null
            : meshOfSolid(
                  prism(floor, e - FINISH, e),
                  m.finish(item?.plan.floor ?? 'tile'),
              );

        if (floorMesh) {
            named(floorMesh, label(`Floor ${name}`), {
                ifc: 'IfcCovering',
                id,
                storey: storey.id,
                floor: true,
            });
            floorMesh.receiveShadow = true;
            group.add(floorMesh);
        }

        // Its own ceiling as it says; else on its walls, where they
        // stop below the storey's (a unit in a hall); else the storey's
        const top =
            item?.plan.ceiling ??
            wallsTop(room.outline, pieces.walls, storey.height);
        const height = Math.min(top ?? storey.height, ceilingLimit);
        let ceiling = section([room.outline]);

        if (room.islands.length) {
            ceiling = keep(ceiling.subtract(section(room.islands)));
        }

        if (holesUp.length) {
            ceiling = keep(ceiling.subtract(section(holesUp)));
        }

        // Seen from below only, under the floor above or the roof;
        // a room with a ceiling of its own -- an office built inside
        // a warehouse -- has a lid seen from above too; a room open
        // to the roof -- a warehouse, a hall -- has none
        const own = top !== null && top !== undefined;
        // Its ceiling's make: as it says, else by its use -- an
        // office's suspended tiles with LED panels, a storage unit's
        // steel mesh letting the hall's light through, a concrete slab
        const kind = item ? ceilingKindOf(item.plan, own) : 'board';
        const suspended = !item?.plan.open && kind === 'tiles';
        const meshed = !item?.plan.open && kind === 'mesh';
        const slab = !item?.plan.open && kind === 'concrete';
        const ceilingMesh = item?.plan.open
            ? null
            : meshed
              ? meshOfSolid(
                    prism(ceiling, e + height, e + height + 2),
                    m.wireMesh(),
                    (f) => Math.abs(f.ny) > 0.9,
                )
              : own
                ? meshOfSolid(
                      prism(
                          ceiling,
                          e + height,
                          e + height + (slab ? SLAB : LID),
                      ),
                      suspended
                          ? m.ceilingGrid()
                          : slab
                            ? m.finish('concrete')
                            : m.ceiling(),
                  )
                : meshOfSolid(
                      prism(ceiling, e + height, e + height + 1),
                      suspended
                          ? m.ceilingGrid()
                          : slab
                            ? m.finish('concrete')
                            : m.ceiling(),
                      (f) => f.ny < -0.9,
                  );

        if (ceilingMesh) {
            named(ceilingMesh, label(`Ceiling ${name}`), {
                ifc: 'IfcCovering',
                id,
                storey: storey.id,
                ceiling: true,
            });
            ceilingMesh.receiveShadow = !meshed;
            ceilingMesh.castShadow = false;
            group.add(ceilingMesh);
        }

        ceilingLights(
            m,
            level,
            { shape: room, metres, islands },
            {
                name,
                height,
                own,
                kind,
                suspended,
                meshed,
            },
        );

        found.push({
            id: item?.id ?? null,
            storey: storey.id,
            name,
            polygon: metres,
            centre: { x: room.label.x * M, y: room.label.y * M },
            area: room.area * M * M,
            floorY: e * M,
            ceilingY: (e + height) * M,
        });
    });
}
