import { describe, expect, it } from 'vitest';
import { loadManifold } from '@/features/designs/engine/manifold';
import { storeyShape } from './geometry';
import { isOpening, piecesOn } from './model';
import type { OpeningPart, WallPart } from './model';
import { SAMPLES, fromDescription, sampleItems } from './samples';
import type { HouseDescription } from './samples';

describe('the sample houses', () => {
    for (const sample of SAMPLES) {
        it(`${sample.title}: every room closed, every door on a wall`, async () => {
            const wasm = await loadManifold();
            const { settings, items } = sampleItems(sample);
            const spec = sample.storeys.flatMap((one) => one.openings);

            expect(items.filter(isOpening)).toHaveLength(spec.length);

            for (const storey of settings.storeys!) {
                const shape = storeyShape(wasm, piecesOn(items, storey.id));
                const named = shape.rooms.flatMap((room) =>
                    room.labels.map((label) => label.text),
                );
                const rooms = sample.storeys.find(
                    (one) => one.storey.id === storey.id,
                )!.rooms;

                // Every room is in a closed space (open-plan ones share one)
                expect(named.sort()).toEqual(
                    rooms.map((room) => room.name).sort(),
                );

                // Each room alone has its rectangle less half of each wall round it
                for (const room of shape.rooms.filter(
                    (one) => one.labels.length === 1,
                )) {
                    const spec = rooms.find(
                        (one) => one.name === room.room!.text,
                    )!;
                    const [x1, y1, x2, y2] = spec.rect;
                    const centreLine = (x2 - x1) * (y2 - y1) * 10000;

                    expect(room.area).toBeLessThan(centreLine);
                    expect(room.area).toBeGreaterThan(centreLine * 0.75);
                }
            }
        });
    }
});

describe('a house described by its rooms', () => {
    it('is made into the same pieces as the server makes it', async () => {
        const { default: fixture } =
            await import('../../../../tests/fixtures/floorplan-descriptions.json');

        for (const one of fixture.cases) {
            const { items } = sampleItems(
                fromDescription(one.house as unknown as HouseDescription),
            );
            const of = (kind: string) =>
                items.filter((item) => item.kind === kind);
            const walls = of('wall').map((item) => {
                const plan = item.plan as WallPart;

                return [
                    plan.a.x,
                    plan.a.y,
                    plan.b.x,
                    plan.b.y,
                    plan.thickness,
                    plan.height ?? null,
                ];
            });
            const openings = [...of('door'), ...of('window')].map((item) => {
                const plan = item.plan as OpeningPart;

                return [
                    item.kind,
                    Math.round(plan.at * 100) / 100,
                    plan.side,
                    plan.width,
                    plan.sill,
                ];
            });

            expect(walls).toEqual(one.expect.walls);
            expect(openings).toEqual(one.expect.openings);
            expect(
                of('stair').map((item) => [
                    item.x,
                    item.y,
                    item.width,
                    item.height,
                    item.rotation,
                ]),
            ).toEqual(one.expect.stairs);
            expect(
                of('furniture').map((item) => [item.x, item.y, item.rotation]),
            ).toEqual(one.expect.furniture);
        }
    });
});
