// A storey's furniture, each piece's model stood where the plan has it: on
// the raised floor, or on the ground when it is outside the house.
import { Group } from 'three';
import { pieceOf } from '@/features/floorplans/furniture';
import type { Storey } from '@/features/floorplans/model';
import { furnitureModel } from '../furniture3d';
import { M, named, RAD } from './solids';
import type { Kit } from './solids';
import type { Level } from './types';

/** The storey's pieces of furniture, into its group; `storeys` for where a lift stops. */
export function furnish(kit: Kit, level: Level, storeys: Storey[]): void {
    const { m, settings } = kit;
    const { storey, index, e, pieces, group, label, inFootprint } = level;

    for (const item of pieces.furniture) {
        const piece = pieceOf(item.plan.piece);
        const size = {
            w: Math.max(item.width, 1) * M,
            d: Math.max(item.height, 1) * M,
            h: Math.max(item.plan.height ?? piece?.height ?? 50, 1) * M,
        };
        const lift = (item.plan.lift ?? piece?.lift ?? 0) * M;
        const holder = named(
            new Group(),
            label(`${piece?.label ?? item.plan.piece} ${item.id}`),
            {
                ifc: piece?.ifc ?? 'IfcFurniture',
                id: item.id,
                storey: storey.id,
            },
        );
        holder.add(
            furnitureModel(
                item.plan.piece,
                size,
                item.plan.colour,
                m,
                `${piece?.label ?? item.plan.piece} ${item.id}`,
                item.text,
                // A lift's gate at each floor it stops at, metres up it
                item.plan.piece === 'goods-lift'
                    ? storeys
                          .filter(
                              (one) =>
                                  one.elevation >= e &&
                                  one.elevation < e + item.plan.height - 230,
                          )
                          .map((one) => (one.elevation - e) * M)
                    : [0],
            ),
        );
        // Outside the house on its lowest storey -- a tree, a parking bay --
        // it stands on the ground, not on the raised floor
        const turned = ((item.rotation || 0) * Math.PI) / 180;
        const middle = {
            x:
                (item.x +
                    (item.width / 2) * Math.cos(turned) -
                    (item.height / 2) * Math.sin(turned)) *
                M,
            y:
                (item.y +
                    (item.width / 2) * Math.sin(turned) +
                    (item.height / 2) * Math.cos(turned)) *
                M,
        };
        const outdoors = index === 0 && !inFootprint(middle);
        holder.position.set(
            item.x * M,
            (outdoors ? -settings.raised : e) * M + lift,
            item.y * M,
        );
        holder.rotation.y = -(item.rotation || 0) * RAD;
        group.add(holder);
    }
}
