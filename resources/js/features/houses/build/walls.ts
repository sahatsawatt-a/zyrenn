// A storey's walls stood up to their height, the columns cast in them and
// their doors' and windows' openings cut through, each face finished as the
// room in front of it says; and the edges of them the walker can't pass.
import { Mesh } from 'three';
import type { Material } from 'three';
import {
    area as polygonArea,
    inside,
    insideOf,
    openingBox,
    piersOf,
} from '@/features/floorplans/geometry';
import type { Polygon } from '@/features/floorplans/geometry';
import { wallLength } from '@/features/floorplans/model';
import type { Point, Wall } from '@/features/floorplans/model';
import {
    assemble,
    faceOf,
    FINISH,
    M,
    named,
    soup,
    toPlanMetres,
} from './solids';
import type { Kit } from './solids';
import type { Level, Segment } from './types';

/** The walls standing on a storey, raised; `exterior` and `clad` are the outside's finishes. */
export function raiseWalls(
    kit: Kit,
    level: Level,
    exterior: Material,
    clad: Material | null,
): { walls: Wall[]; wallById: Map<string, Wall> } {
    const { keep, section, prism, union, m, settings } = kit;
    const {
        storey,
        e,
        upper,
        pieces,
        shape,
        group,
        label,
        roomAt,
        inFootprint,
    } = level;

    const walls = pieces.walls.filter(
        (wall) =>
            (shape.outlines.get(wall.id)?.length ?? 0) >= 3 &&
            polygonArea(shape.outlines.get(wall.id)!) > 0.5,
    );
    const wallById = new Map(walls.map((wall) => [wall.id, wall]));

    if (walls.length) {
        const ceilingOf = (wall: Wall) =>
            Math.min(
                e + (wall.plan.height ?? storey.height),
                upper ? upper.elevation - 0.5 : Infinity,
            );
        const roomOutlines = shape.rooms.map((room) => room.outline);
        let solid = union([
            ...walls.map((wall) =>
                prism(
                    section([shape.outlines.get(wall.id)!]),
                    e - FINISH,
                    ceilingOf(wall),
                ),
            ),
            // The columns cast in them, as tall as their wall
            ...walls.flatMap((wall) =>
                piersOf(wall.plan, insideOf(wall.plan, roomOutlines)).map(
                    (pier) =>
                        prism(section([pier]), e - FINISH, ceilingOf(wall)),
                ),
            ),
        ]);
        const cutters = pieces.openings
            .filter((opening) => wallById.has(opening.plan.wall))
            .map((opening) =>
                prism(
                    section([
                        openingBox(
                            wallById.get(opening.plan.wall)!.plan,
                            opening.plan,
                            2,
                        ),
                    ]),
                    e + opening.plan.sill,
                    e + opening.plan.sill + opening.plan.height,
                ),
            );

        if (cutters.length) {
            solid = keep(solid.subtract(union(cutters)));
        }

        // Clad above: solid walls up to so high, what is over them
        // in the cladding, inside and out
        let positions = soup(solid);
        let cladFrom = Infinity;
        const upTo = settings.walls.upTo;

        if (clad && upTo && upTo > 0) {
            const everywhere = section([
                [
                    { x: -1e6, y: -1e6 },
                    { x: 1e6, y: -1e6 },
                    { x: 1e6, y: 1e6 },
                    { x: -1e6, y: 1e6 },
                ],
            ]);
            const lower = soup(
                keep(solid.intersect(prism(everywhere, e - 1000, e + upTo))),
            );
            const higher = soup(
                keep(solid.intersect(prism(everywhere, e + upTo, e + 100000))),
            );
            positions = new Float32Array(lower.length + higher.length);
            positions.set(lower, 0);
            positions.set(higher, lower.length);
            cladFrom = lower.length / 9;
        }
        const outlines = walls.map((wall) => ({
            wall,
            metres: toPlanMetres(shape.outlines.get(wall.id)!),
        }));
        const byWall = new Map<string, Map<Material, number[]>>();
        const threshold = m.finish('marble');
        const insideDefault = m.finish(
            settings.walls.inside,
            settings.walls.colour,
        );

        for (let tri = 0; tri < positions.length / 9; tri++) {
            const f = faceOf(positions, tri);

            if (f.area < 1e-9) {
                continue;
            }

            // Which wall it is of: the one just behind its face
            const behind = {
                x: f.x - f.nx * 0.01,
                y: f.z - f.nz * 0.01,
            };
            const owner =
                outlines.find((o) => inside(behind, o.metres))?.wall ??
                nearestWall(walls, { x: f.x / M, y: f.z / M });
            let material: Material;

            if (tri >= cladFrom && clad) {
                material = clad;
            } else if (Math.abs(f.ny) > 0.7) {
                // Its top (a doorway's threshold, under a door) or its foot
                material = f.ny > 0 && f.y < (e + 1) * M ? threshold : exterior;
            } else {
                // Its face: what is in front of it says how it is finished
                const front = {
                    x: f.x + f.nx * 0.04,
                    y: f.z + f.nz * 0.04,
                };
                const room = roomAt(front);
                material = room
                    ? m.finish(
                          room.room?.plan.walls ?? settings.walls.inside,
                          room.room?.plan.wallColour ?? settings.walls.colour,
                      )
                    : inFootprint(front)
                      ? insideDefault
                      : exterior;
            }

            const mine = byWall.get(owner.id) ?? new Map<Material, number[]>();
            byWall.set(owner.id, mine);
            const list = mine.get(material) ?? [];
            list.push(tri);
            mine.set(material, list);
        }

        for (const [id, byMaterial] of byWall) {
            const { geometry, materials } = assemble(positions, byMaterial);
            const mesh = named(
                new Mesh(
                    geometry,
                    materials.length === 1 ? materials[0] : materials,
                ),
                label(`Wall ${id}`),
                {
                    ifc: 'IfcWall',
                    id,
                    storey: storey.id,
                },
            );
            mesh.castShadow = true;
            mesh.receiveShadow = true;
            group.add(mesh);
        }
    }

    return { walls, wallById };
}

/** What the walker bumps into on a storey: its walls, doorways open, and the lifts' shafts through it. */
export function walkerEdges(
    kit: Kit,
    level: Level,
    walls: Wall[],
    wallById: Map<string, Wall>,
    shafts: { corners: Polygon }[],
): Segment[] {
    const { keep, section, unionSections } = kit;
    const { pieces, shape } = level;

    const segments: Segment[] = [];

    if (walls.length) {
        const doorways = pieces.openings
            .filter(
                (opening) =>
                    opening.kind === 'door' && wallById.has(opening.plan.wall),
            )
            .map((opening) =>
                section([
                    openingBox(
                        wallById.get(opening.plan.wall)!.plan,
                        opening.plan,
                        3,
                    ),
                ]),
            );
        let plan = unionSections(
            walls.map((wall) => section([shape.outlines.get(wall.id)!])),
        );

        if (doorways.length) {
            plan = keep(plan.subtract(unionSections(doorways)));
        }

        for (const contour of plan.toPolygons()) {
            for (let i = 0; i < contour.length; i++) {
                const p = contour[i];
                const q = contour[(i + 1) % contour.length];
                segments.push([
                    { x: p[0] * M, y: p[1] * M },
                    { x: q[0] * M, y: q[1] * M },
                ]);
            }
        }
    }

    // A lift's shaft through this floor: its sides, kept clear of
    for (const lift of shafts) {
        const ring = toPlanMetres(lift.corners);
        ring.forEach((p, i) => segments.push([p, ring[(i + 1) % ring.length]]));
    }

    return segments;
}

/** The wall whose centre line is nearest a point (board units). */
function nearestWall(walls: Wall[], p: Point): Wall {
    let best = walls[0];
    let nearest = Infinity;

    for (const wall of walls) {
        const { a, b } = wall.plan;
        const l = wallLength(wall.plan) || 1;
        const t = Math.min(
            1,
            Math.max(
                0,
                ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) /
                    (l * l),
            ),
        );
        const d = Math.hypot(
            a.x + (b.x - a.x) * t - p.x,
            a.y + (b.y - a.y) * t - p.y,
        );

        if (d < nearest) {
            nearest = d;
            best = wall;
        }
    }

    return best;
}
