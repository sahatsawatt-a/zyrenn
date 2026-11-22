// The rooms' lights for the stage: at their ceilings, those of the storey
// walked on (or looked into) first, the largest rooms first, a long room's
// spread along it, as many as the quality allows.
import { PointLight } from 'three';
import type { HouseModel } from '../build';

/** The lights to put up: `chosen` is the storey looked into (its index), `budget` how many there may be. */
export function roomLightsOf(
    model: HouseModel,
    {
        chosen,
        walking,
        walkStorey,
        budget: allowed,
    }: {
        chosen: number;
        walking: boolean;
        walkStorey: string | null;
        budget: number;
    },
): PointLight[] {
    const lights: PointLight[] = [];
    const here = walking
        ? walkStorey
        : (model.storeys[Math.min(chosen, model.storeys.length - 1)]?.id ??
          null);
    const shown = model.rooms.filter(
        (room) =>
            walking ||
            model.storeys.findIndex((s) => s.id === room.storey) <= chosen,
    );
    const order = [...shown].sort(
        (a, b) =>
            Number(b.storey === here) - Number(a.storey === here) ||
            b.area - a.area,
    );

    // A long room -- an aisle, a hall -- has its lights spread along
    // it, up to the budget the quality allows
    let budget = allowed;

    for (const room of order) {
        if (budget <= 0) {
            break;
        }

        const xs = room.polygon.map((p) => p.x);
        const ys = room.polygon.map((p) => p.y);
        const long = {
            x: Math.max(...xs) - Math.min(...xs),
            y: Math.max(...ys) - Math.min(...ys),
        };
        const run = Math.max(long.x, long.y);
        const count = Math.min(budget, Math.max(1, Math.round(run / 9)));
        budget -= count;

        for (let k = 0; k < count; k++) {
            const t = (k + 0.5) / count;
            const along =
                long.x >= long.y
                    ? { x: Math.min(...xs) + long.x * t, y: room.centre.y }
                    : { x: room.centre.x, y: Math.min(...ys) + long.y * t };
            const light = new PointLight(
                '#ffe2bd',
                4 * Math.min(2.5, Math.max(0.8, room.area / count / 12)),
                0,
                1.6,
            );
            light.position.set(along.x, room.ceilingY - 0.2, along.y);
            light.name = `Light ${room.name}`;
            lights.push(light);
        }
    }

    return lights;
}
