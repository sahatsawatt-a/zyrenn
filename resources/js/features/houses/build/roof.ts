// The roofs: over each storey's footprint where no storey stands on it,
// hipped, gabled, a lean-to, curved (with its steel arches and lamps) or
// flat with a parapet, its gables or ends walled up to it.
import { CylinderGeometry, Group, Mesh } from 'three';
import type { Material } from 'three';
import type { Polygon } from '@/features/floorplans/geometry';
import type { PlanSettings, Storey } from '@/features/floorplans/model';
import {
    boundsOf,
    coverWithRectangles,
    curvedUv,
    mainAngle,
    roofPoints,
    squareCornered,
    turn,
} from './roofShape';
import type { Rect } from './roofShape';
import {
    FLAT_SLAB,
    M,
    meshOfSolid,
    named,
    PARAPET,
    PARAPET_THICK,
    RAD,
    ROOF_THICKNESS,
} from './solids';
import type { Kit, Section, Solid } from './solids';
import type { HouseStorey } from './types';

/** A pitched or flat roof over footprint polygons, its eaves at `top`. */
function roofOver(
    kit: Kit,
    polygons: Polygon[],
    top: number,
    roof: PlanSettings['roof'],
): {
    roof: Solid;
    attic: Solid | null;
    frames?: Solid | null;
    lamps?: { x: number; y: number; z: number }[];
} | null {
    const { wasm, keep, section, prism, union, settings } = kit;

    const overhang = Math.max(roof.overhang, 0);

    if (roof.kind === 'flat') {
        const slab = keep(section(polygons).offset(overhang, 'Miter'));
        const ring = keep(
            slab.subtract(keep(slab.offset(-PARAPET_THICK, 'Miter'))),
        );

        return {
            roof: union([
                prism(slab, top, top + FLAT_SLAB),
                prism(ring, top + FLAT_SLAB, top + FLAT_SLAB + PARAPET),
            ]),
            attic: null,
        };
    }

    if (roof.kind === 'none') {
        return null;
    }

    const kind = roof.kind;
    const slope = Math.tan(Math.min(Math.max(roof.pitch, 3), 70) * RAD);
    const angle = mainAngle(polygons);
    const flat = polygons.map((polygon) => polygon.map((p) => turn(p, -angle)));
    const square = squareCornered(flat);
    const rects = square ? coverWithRectangles(flat) : [boundsOf(flat)];

    if (!rects.length) {
        return null;
    }

    const grow = (rect: Rect, by: number): Rect => ({
        x0: rect.x0 - by,
        x1: rect.x1 + by,
        y0: rect.y0 - by,
        y1: rect.y1 + by,
    });
    const hull = (points: [number, number, number][]) =>
        keep(wasm.Manifold.hull(points));

    // A curved (barrel) roof: over each rectangle an arc across its
    // shorter side (or the way said), leaving the wall tops at the
    // pitch, carried on past them by the overhang; its two ends
    // closed by curved walls as thick as the outside walls
    if (kind === 'arch') {
        const leaves = Math.min(Math.max(roof.pitch, 5), 60) * RAD;
        const shells: Solid[] = [];
        const ends: Solid[] = [];
        // Steel arches under it every 6 m or so, and lamps between them
        const frames: Solid[] = [];
        const lamps: { x: number; y: number; z: number }[] = [];
        const endThick = settings.exterior;

        for (const rect of rects) {
            const w = rect.x1 - rect.x0;
            const d = rect.y1 - rect.y0;
            // The ridge runs along x when the arc spans y
            const ridgeAlongX =
                roof.along === 'auto' ? w >= d : roof.along === 'y';
            const span = ridgeAlongX ? d : w;
            const radius = span / 2 / Math.sin(leaves);
            // The circle's middle, so the arc meets the wall tops
            const centre = top - radius * Math.cos(leaves);
            const reach = Math.min(span / 2 + overhang, radius * 0.98);
            const at = (u: number) =>
                centre + Math.sqrt(radius * radius - u * u);
            const steps = 32;
            const across = Array.from(
                { length: steps + 1 },
                (_, i) => -reach + (2 * reach * i) / steps,
            );
            const mid = ridgeAlongX
                ? (rect.y0 + rect.y1) / 2
                : (rect.x0 + rect.x1) / 2;
            const from = (ridgeAlongX ? rect.x0 : rect.y0) - overhang;
            const to = (ridgeAlongX ? rect.x1 : rect.y1) + overhang;
            // A point by how far along the ridge and across the arc
            const point = (
                along: number,
                u: number,
                z: number,
            ): [number, number, number] =>
                ridgeAlongX ? [along, mid + u, z] : [mid + u, along, z];
            const arc = (
                a0: number,
                a1: number,
                lift: number,
                widths: number[] = across,
            ) =>
                [a0, a1].flatMap((along) =>
                    widths.map((u) => point(along, u, at(u) + lift)),
                );
            const outer = hull(arc(from, to, ROOF_THICKNESS));
            const under = hull(arc(from - 2, to + 2, 0));
            shells.push(keep(outer.subtract(under)));

            // The ends: under the arc, down to the wall tops
            const inner = Array.from(
                { length: steps + 1 },
                (_, i) => -span / 2 + (span * i) / steps,
            );
            const a0 = ridgeAlongX ? rect.x0 : rect.y0;
            const a1 = ridgeAlongX ? rect.x1 : rect.y1;

            for (const [e0, e1] of [
                [a0, a0 + endThick],
                [a1 - endThick, a1],
            ]) {
                ends.push(
                    hull([
                        ...arc(e0, e1, -1, inner),
                        point(e0, -span / 2, top - 1),
                        point(e0, span / 2, top - 1),
                        point(e1, -span / 2, top - 1),
                        point(e1, span / 2, top - 1),
                    ]),
                );
            }

            // The frames: arches of steel 40 cm deep, 15 cm wide,
            // under the roof between the end walls
            const length = a1 - a0;
            const bays = Math.max(1, Math.round(length / 600));
            const beam = Array.from(
                { length: 17 },
                (_, i) => -span / 2 + (span * i) / 16,
            );

            for (let k = 1; k < bays; k++) {
                const middle = a0 + (length * k) / bays;

                for (let i = 0; i + 1 < beam.length; i++) {
                    const u0 = beam[i];
                    const u1 = beam[i + 1];
                    frames.push(
                        hull(
                            [middle - 7.5, middle + 7.5].flatMap((along) => [
                                point(along, u0, at(u0) - 1),
                                point(along, u0, at(u0) - 40),
                                point(along, u1, at(u1) - 1),
                                point(along, u1, at(u1) - 40),
                            ]),
                        ),
                    );
                }
            }

            // A row of high-bay lamps down the middle of each bay
            // (two rows over a wide span), hung 1 m under the roof
            const rows = span > 1500 ? [-span / 4, span / 4] : [0];

            for (let k = 0; k < bays; k++) {
                const middle = a0 + (length * (k + 0.5)) / bays;

                for (const u of rows) {
                    const [x, y, z] = point(middle, u, at(u) - 100);
                    lamps.push({ x, y, z });
                }
            }
        }

        let covering = keep(union(shells).rotate([0, 0, angle]));
        let attic: Solid | null = keep(union(ends).rotate([0, 0, angle]));

        if (!square) {
            const reachOf = keep(section(polygons).offset(overhang, 'Miter'));
            covering = keep(
                covering.intersect(prism(reachOf, top - 1000, top + 5000)),
            );
            attic = keep(
                attic.intersect(
                    prism(section(polygons), top - 1000, top + 5000),
                ),
            );
        }

        return {
            roof: covering,
            attic,
            frames: frames.length
                ? keep(union(frames).rotate([0, 0, angle]))
                : null,
            lamps: lamps.map((lamp) => ({
                ...turn(lamp, angle),
                z: lamp.z,
            })),
        };
    }
    // The covering: what is under its top surface and over its underside
    const outer = union(
        rects.map((rect) =>
            hull(
                roofPoints(
                    grow(rect, overhang),
                    top - overhang * slope,
                    ROOF_THICKNESS,
                    slope,
                    kind,
                    roof.along,
                ),
            ),
        ),
    );
    const under = union(
        rects.map((rect) =>
            hull(
                roofPoints(
                    grow(rect, overhang + 2),
                    top - (overhang + 2) * slope,
                    0,
                    slope,
                    kind,
                    roof.along,
                ),
            ),
        ),
    );
    let covering = keep(keep(outer.subtract(under)).rotate([0, 0, angle]));
    // Gables and a lean-to's sides: walls up to the roof, a centimetre under it
    let attic: Solid | null =
        kind === 'hip'
            ? null
            : keep(
                  union(
                      rects.map((rect) =>
                          hull(
                              roofPoints(
                                  rect,
                                  top - 1,
                                  0,
                                  slope,
                                  kind,
                                  roof.along,
                              ),
                          ),
                      ),
                  ).rotate([0, 0, angle]),
              );

    if (!square) {
        const reach = keep(section(polygons).offset(overhang, 'Miter'));
        covering = keep(
            covering.intersect(prism(reach, top - 1000, top + 5000)),
        );
        attic = attic
            ? keep(
                  attic.intersect(
                      prism(section(polygons), top - 1000, top + 5000),
                  ),
              )
            : null;
    }

    return { roof: covering, attic };
}

/**
 * Each storey's roof, on what no storey above stands on, into its group:
 * `footprints` and `tops` are each storey's, by its id.
 */
export function raiseRoofs(
    kit: Kit,
    {
        storeys,
        built: builtStoreys,
        footprints,
        tops,
        exterior,
        clad,
    }: {
        storeys: Storey[];
        built: HouseStorey[];
        footprints: Map<string, Polygon[]>;
        tops: Map<string, number>;
        exterior: Material;
        clad: Material | null;
    },
): void {
    const { keep, section, prism, unionSections, m, settings } = kit;

    storeys.forEach((storey, index) => {
        const own = footprints.get(storey.id) ?? [];

        if (!own.length || settings.roof.kind === 'none') {
            return;
        }

        const above = storeys
            .slice(index + 1)
            .flatMap((s) => footprints.get(s.id) ?? []);
        let clip: { keepIn: Section; cutOut: Section } | null = null;

        if (above.length) {
            // Only what no storey stands over is roofed here
            const over = unionSections(
                above.map((polygon) => section([polygon])),
            );
            const open = keep(section(own).subtract(over));

            if (open.area() < 2 * 100 * 100) {
                return;
            }

            clip = {
                keepIn: keep(open.offset(settings.roof.overhang + 5, 'Miter')),
                cutOut: keep(over.offset(-2, 'Miter')),
            };
        }

        const top = tops.get(storey.id) ?? storey.elevation + storey.height;
        const built = roofOver(kit, own, top, settings.roof);

        if (!built) {
            return;
        }

        const trim = (solid: Solid | null): Solid | null => {
            if (!solid || !clip) {
                return solid;
            }

            const low = top - 1000;
            const high = top + 5000;

            return keep(
                keep(solid.intersect(prism(clip.keepIn, low, high))).subtract(
                    prism(clip.cutOut, low, high),
                ),
            );
        };
        const group = builtStoreys[index].group;
        const roof = trim(built.roof);
        const attic = trim(built.attic);
        const roofMesh =
            roof && !roof.isEmpty()
                ? meshOfSolid(roof, m.roof(settings.roof.finish))
                : null;

        // A curved roof's sheets run down its curve all the way across:
        // its pattern laid from above, along the ridge and across it
        if (roofMesh && settings.roof.kind === 'arch') {
            curvedUv(roofMesh.geometry, settings.roof.along);
        }
        const atticMesh =
            attic && !attic.isEmpty()
                ? meshOfSolid(attic, clad ?? exterior)
                : null;

        if (roofMesh) {
            named(roofMesh, `${storey.name} / Roof`, {
                ifc: 'IfcRoof',
                storey: storey.id,
                roof: true,
            });
            roofMesh.castShadow = true;
            roofMesh.receiveShadow = true;
            group.add(roofMesh);
        }

        // A curved roof's steel arches and its lamps, taken off with it
        const frames = trim(built.frames ?? null);

        if (frames && !frames.isEmpty()) {
            const framesMesh = meshOfSolid(
                frames,
                m.plain('#4b525b', { roughness: 0.5, metalness: 0.55 }),
            );

            if (framesMesh) {
                named(framesMesh, `${storey.name} / Roof frames`, {
                    ifc: 'IfcMember',
                    storey: storey.id,
                    roof: true,
                });
                framesMesh.castShadow = true;
                group.add(framesMesh);
            }
        }

        for (const lamp of built.lamps ?? []) {
            const fitting = new Group();
            fitting.name = `${storey.name} / Lamp`;
            fitting.userData = { roof: true, lamp: true };
            const housing = new Mesh(
                new CylinderGeometry(0.22, 0.32, 0.25, 20),
                m.plain('#3d434b', { roughness: 0.4, metalness: 0.6 }),
            );
            const glow = new Mesh(
                new CylinderGeometry(0.29, 0.29, 0.02, 20),
                m.lamp(),
            );
            glow.position.y = -0.13;
            const cord = new Mesh(
                new CylinderGeometry(0.01, 0.01, 1, 6),
                m.plain('#2a2d31'),
            );
            cord.position.y = 0.6;
            fitting.add(housing, glow, cord);
            fitting.position.set(lamp.x * M, lamp.z * M, lamp.y * M);
            group.add(fitting);
        }

        if (atticMesh) {
            named(atticMesh, `${storey.name} / Gable walls`, {
                ifc: 'IfcWall',
                storey: storey.id,
                roof: true,
            });
            atticMesh.castShadow = true;
            atticMesh.receiveShadow = true;
            group.add(atticMesh);
        }
    });
}
