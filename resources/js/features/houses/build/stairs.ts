// A stair built as a straight flight of steps with a handrail either side,
// and what the walker needs to climb it.
import { BoxGeometry, Group, Mesh } from 'three';
import type { Stair } from '@/features/floorplans/model';
import { Parts } from '../parts';
import type { HouseMaterials } from '../materials';
import { metreUv } from '../materials';
import { boxCorners, M, RAD } from './solids';
import type { HouseStair } from './types';

/**
 * A straight flight from its storey's floor up `rise` (board units): its
 * steps, each no taller than 18 cm unless the plan says how many, and a
 * handrail either side. Built along its own x from its foot.
 */
export function buildStair(
    stair: Stair,
    elevation: number,
    rise: number,
    m: HouseMaterials,
): { group: Group; record: Omit<HouseStair, 'id' | 'storey' | 'to'> } {
    const corners = boxCorners(stair);
    const r = (stair.rotation || 0) * RAD;
    const forward = { x: Math.cos(r), y: Math.sin(r) };
    const reverse = !!stair.plan.reverse;
    // Its foot's corner; it climbs along `axis` and spreads along `side`
    const start = reverse ? corners[2] : corners[0];
    const axis = reverse ? { x: -forward.x, y: -forward.y } : forward;
    const side = reverse
        ? { x: forward.y, y: -forward.x }
        : { x: -forward.y, y: forward.x };
    const length = stair.width * M;
    const breadth = stair.height * M;
    const up = rise * M;
    const risers = Math.max(
        1,
        stair.plan.risers ??
            Math.max(Math.round(rise / 17.5), Math.ceil(rise / 18)),
    );
    const run = length / risers;
    const step = up / risers;
    const p = new Parts();
    const wood = m.finish('wood');
    const rail = m.plain('#3d3f42', { roughness: 0.4, metalness: 0.7 });

    for (let i = 0; i < risers; i++) {
        p.box(wood, i * run, (i + 1) * run, 0, (i + 1) * step, 0, breadth);
    }

    // A rail 90 cm over the steps' nosings, on posts at its ends
    const slant = Math.hypot(length, up);
    const tilt = Math.atan2(up, length);

    for (const z of [0.04, breadth - 0.04]) {
        const geometry = new BoxGeometry(slant, 0.04, 0.04);
        p.add(geometry, rail, length / 2, up / 2 + 0.9 + step / 2, z, {
            z: tilt,
        });

        for (const x of [run / 2, length - run / 2]) {
            const foot = (Math.floor(x / run) + 1) * step;
            const railAt = 0.9 + step / 2 + (x / length) * up;
            p.post(rail, x, z, 0.015, foot, railAt);
        }
    }

    const group = p.group('Stair');
    // Every face's texture in metres, so the treads' wood runs at its real size
    group.traverse((object) => {
        if (object instanceof Mesh && object.material === wood) {
            metreUv(object.geometry);
        }
    });
    const holder = new Group();
    holder.add(group);
    holder.position.set(start.x * M, elevation * M, start.y * M);
    holder.rotation.y = Math.atan2(-axis.y, axis.x);

    return {
        group: holder,
        record: {
            polygon: (reverse
                ? [corners[2], corners[3], corners[0], corners[1]]
                : corners
            ).map((c) => ({ x: c.x * M, y: c.y * M })),
            start: { x: start.x * M, y: start.y * M },
            axis,
            side,
            length,
            breadth,
            fromY: elevation * M,
            toY: (elevation + rise) * M,
            risers,
        },
    };
}
