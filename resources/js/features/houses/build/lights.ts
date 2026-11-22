// The lights let into a room's ceiling as its make and use say: an office's
// LED panels in suspended tiles, downlights in plasterboard, a storage
// unit's batten, a hall's battens down its length.
import type { RoomShape } from '@/features/floorplans/geometry';
import type { CeilingKind } from '@/features/floorplans/model';
import type { Polygon } from '@/features/floorplans/geometry';
import { Parts } from '../parts';
import type { HouseMaterials } from '../materials';
import { M } from './solids';
import type { Level } from './types';

/** Rooms lit by downlights in a plasterboard ceiling of their own. */
const DOWNLIT = new Set(['office', 'toilet', 'bathroom', 'kitchen']);

/** A room's ceiling lights, under a ceiling `height` over its floor. */
export function ceilingLights(
    m: HouseMaterials,
    level: Level,
    {
        shape: room,
        metres,
        islands,
    }: { shape: RoomShape; metres: Polygon; islands: Polygon[] },
    {
        name,
        height,
        own,
        kind,
        suspended,
        meshed,
    }: {
        name: string;
        height: number;
        own: boolean;
        kind: CeilingKind;
        suspended: boolean;
        meshed: boolean;
    },
): void {
    const { e, upper, group, label, onFloor } = level;
    const item = room.room;

    // A hall, an aisle, under a ceiling or the floor above:
    // LED battens down its length every 3 m, as a lit hall has
    if (suspended) {
        // Flat 60 cm panels every 1.8 m, kept off its walls
        const xs = metres.map((p) => p.x);
        const ys = metres.map((p) => p.y);
        const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
        const [y0, y1] = [Math.min(...ys), Math.max(...ys)];
        const across = Math.max(1, Math.round((x1 - x0) / 1.8));
        const down = Math.max(1, Math.round((y1 - y0) / 1.8));
        const panels = new Parts();
        const glow = m.lamp();
        const frame = m.plain('#e4e4e0', { roughness: 0.6 });
        const yAt = (e + height) * M;

        for (let i = 0; i < across; i++) {
            for (let j = 0; j < down; j++) {
                const x = x0 + ((x1 - x0) * (i + 0.5)) / across;
                const z = y0 + ((y1 - y0) * (j + 0.5)) / down;
                const clear = [
                    [0.5, 0],
                    [-0.5, 0],
                    [0, 0.5],
                    [0, -0.5],
                ].every(([dx, dz]) =>
                    onFloor({ x: x + dx, y: z + dz }, { metres, islands }),
                );

                if (!clear) {
                    continue;
                }

                panels.box(
                    frame,
                    x - 0.31,
                    x + 0.31,
                    yAt - 0.012,
                    yAt,
                    z - 0.31,
                    z + 0.31,
                );
                panels.box(
                    glow,
                    x - 0.29,
                    x + 0.29,
                    yAt - 0.016,
                    yAt - 0.012,
                    z - 0.29,
                    z + 0.29,
                );
            }
        }

        const fittings = panels.group(label(`Lights ${name}`));
        fittings.userData = { ceiling: true, lamp: true };
        group.add(fittings);
    }

    // An office, a washroom or a kitchen under plasterboard of its
    // own: round downlights let into it every 1.2 m, off its walls
    if (own && kind === 'board' && DOWNLIT.has(item?.plan.use ?? '')) {
        const xs = metres.map((p) => p.x);
        const ys = metres.map((p) => p.y);
        const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
        const [y0, y1] = [Math.min(...ys), Math.max(...ys)];
        const across = Math.max(1, Math.round((x1 - x0) / 1.2));
        const down = Math.max(1, Math.round((y1 - y0) / 1.2));
        const lights = new Parts();
        const rim = m.plain('#e8e8e4', { roughness: 0.4 });
        const yAt = (e + height) * M;

        for (let i = 0; i < across; i++) {
            for (let j = 0; j < down; j++) {
                const x = x0 + ((x1 - x0) * (i + 0.5)) / across;
                const z = y0 + ((y1 - y0) * (j + 0.5)) / down;

                if (!onFloor({ x, y: z }, { metres, islands })) {
                    continue;
                }

                lights.post(rim, x, z, 0.075, yAt - 0.006, yAt, 0.075, 20);
                lights.post(
                    m.lamp(),
                    x,
                    z,
                    0.055,
                    yAt - 0.008,
                    yAt - 0.006,
                    0.055,
                    20,
                );
            }
        }

        const fittings = lights.group(label(`Lights ${name}`));
        fittings.userData = { ceiling: true, lamp: true };
        group.add(fittings);
    }

    // A unit closed over solid has its own light: a batten across its middle
    if (own && !meshed && item?.plan.use === 'storage') {
        const xs = metres.map((p) => p.x);
        const ys = metres.map((p) => p.y);
        const x = (Math.min(...xs) + Math.max(...xs)) / 2;
        const z = (Math.min(...ys) + Math.max(...ys)) / 2;
        const along =
            Math.max(...xs) - Math.min(...xs) >=
            Math.max(...ys) - Math.min(...ys);
        const yAt = (e + height) * M;
        const batten = new Parts();
        batten.box(
            m.lamp(),
            x - (along ? 0.6 : 0.04),
            x + (along ? 0.6 : 0.04),
            yAt - 0.04,
            yAt,
            z - (along ? 0.04 : 0.6),
            z + (along ? 0.04 : 0.6),
        );
        const fitting = batten.group(label(`Light ${name}`));
        fitting.userData = { ceiling: true, lamp: true };
        group.add(fitting);
    }

    const mounted = !item?.plan.open || !!upper;

    if (
        !suspended &&
        mounted &&
        item?.plan.use === 'hall' &&
        room.area * M * M > 15
    ) {
        const xs = metres.map((p) => p.x);
        const ys = metres.map((p) => p.y);
        const x0 = Math.min(...xs);
        const x1 = Math.max(...xs);
        const y0 = Math.min(...ys);
        const y1 = Math.max(...ys);
        const alongX = x1 - x0 >= y1 - y0;
        const run = alongX ? x1 - x0 : y1 - y0;
        const count = Math.max(1, Math.floor(run / 3));
        const battens = new Parts();
        const glow = m.lamp();
        const yAt = (e + height) * M - 0.04;

        for (let k = 0; k < count; k++) {
            const t = (k + 0.5) / count;
            const x = alongX ? x0 + (x1 - x0) * t : (x0 + x1) / 2;
            const z = alongX ? (y0 + y1) / 2 : y0 + (y1 - y0) * t;

            if (!onFloor({ x, y: z }, { metres, islands })) {
                continue;
            }

            battens.box(
                glow,
                x - (alongX ? 0.6 : 0.06),
                x + (alongX ? 0.6 : 0.06),
                yAt - 0.05,
                yAt,
                z - (alongX ? 0.06 : 0.6),
                z + (alongX ? 0.06 : 0.6),
            );
        }

        const fittings = battens.group(label(`Lights ${name}`));
        fittings.userData = { ceiling: true, lamp: true };
        group.add(fittings);
    }
}
