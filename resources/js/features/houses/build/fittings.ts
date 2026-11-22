// Doors and windows fitted in their openings: frames, leaves that swing,
// slide or roll (and open as the walker comes), a unit's number plate over
// its shutter, windows' sashes, glass and sills.
import { Group, Mesh, PlaneGeometry } from 'three';
import {
    along,
    clampAt,
    leftOf,
    pointAlong,
} from '@/features/floorplans/model';
import type { Opening, Point, Wall } from '@/features/floorplans/model';
import { Parts } from '../parts';
import type { HouseMaterials } from '../materials';
import { M, named } from './solids';
import type { Level, HouseDoor } from './types';

/** Each door and window on a storey's walls, fitted; each door said in `doors`. */
export function fitOpenings(
    m: HouseMaterials,
    level: Level,
    wallById: Map<string, Wall>,
    doors: HouseDoor[],
): void {
    const { storey, e, pieces, group, label, roomAt } = level;

    for (const opening of pieces.openings) {
        const wall = wallById.get(opening.plan.wall);

        if (wall) {
            const fitted = fitOpening(
                opening,
                wall,
                e * M,
                m,
                (p) => !!roomAt(p),
                // A unit's number over its shutter; a gate or a hall's door has none
                (p) => {
                    const room = roomAt(p)?.room;

                    return room?.plan.use === 'storage'
                        ? (room.text ?? null)
                        : null;
                },
            );
            named(
                fitted.group,
                label(
                    `${opening.kind === 'door' ? 'Door' : 'Window'} ${opening.id}`,
                ),
                {
                    ifc: opening.kind === 'door' ? 'IfcDoor' : 'IfcWindow',
                    id: opening.id,
                    storey: storey.id,
                },
            );
            group.add(fitted.group);

            if (fitted.door) {
                doors.push({
                    ...fitted.door,
                    id: opening.id,
                    storey: storey.id,
                    dayOpen: !!opening.plan.dayOpen,
                });
            }
        }
    }
}

const FRAME = '#f1eee8';
const LEAF = '#8a6847';

/**
 * A door's or a window's fitting, in its own frame: x along its wall from
 * a to b, z across it to the wall's right (looking from a to b), y up from
 * its sill; its middle at the opening's middle, in the middle of the wall.
 */
function fitOpening(
    opening: Opening,
    wall: Wall,
    floorY: number,
    m: HouseMaterials,
    inRoom: (p: Point) => boolean,
    /** The name of the room at a point (plan metres), for a unit's plate. */
    nameAt: (p: Point) => string | null = () => null,
): { group: Group; door: Omit<HouseDoor, 'id' | 'storey'> | null } {
    const at = clampAt(wall.plan, opening.plan.width, opening.plan.at);
    const middle = pointAlong(wall.plan, at);
    const d = along(wall.plan);
    const t = wall.plan.thickness * M;
    const W = opening.plan.width * M;
    const H = opening.plan.height * M;
    const group = new Group();
    group.position.set(
        middle.x * M,
        floorY + opening.plan.sill * M,
        middle.y * M,
    );
    group.rotation.y = Math.atan2(-d.y, d.x);
    const frame = m.plain(FRAME, { roughness: 0.6 });
    const centre = { x: middle.x * M, y: middle.y * M };

    if (opening.kind === 'window') {
        // Which side is out: the side with no room
        const left = leftOf(wall.plan);
        const probe = (sign: number) =>
            inRoom({
                x: centre.x + left.x * sign * (t / 2 + 0.3),
                y: centre.y + left.y * sign * (t / 2 + 0.3),
            });
        const leftIn = probe(1);
        const rightIn = probe(-1);
        const out = leftIn && !rightIn ? 1 : -1;
        group.add(windowFitting(W, H, t, out, opening.plan.style, m));

        return { group, door: null };
    }

    const p = new Parts();
    const F = Math.min(0.05, W / 6);
    const depth = t + 0.02;
    p.box(frame, -W / 2, -W / 2 + F, 0, H, -depth / 2, depth / 2);
    p.box(frame, W / 2 - F, W / 2, 0, H, -depth / 2, depth / 2);
    p.box(frame, -W / 2, W / 2, H - F, H, -depth / 2, depth / 2);
    group.add(p.group('Frame'));

    const style = opening.plan.style;

    if (style === 'opening') {
        return { group, door: null };
    }

    const clear = W - 2 * F;
    const tall = H - F - 0.01;
    const sideSign = opening.plan.side === 'right' ? 1 : -1;
    const leafT = 0.04;
    const z = sideSign * Math.max(0, t / 2 - leafT / 2 - 0.01);
    const leafMaterial = m.plain(opening.plan.colour ?? LEAF, {
        roughness: 0.55,
    });
    const handle = m.plain('#9a9ea3', { roughness: 0.3, metalness: 0.85 });
    const movers: ((amount: number) => void)[] = [];

    /** A leaf hung at one jamb, swinging out to the door's side. */
    const leaf = (width: number, fromA: boolean) => {
        const pivot = new Group();
        pivot.name = 'Leaf';
        pivot.position.set(fromA ? -W / 2 + F : W / 2 - F, 0.01, z);
        const way = fromA ? 1 : -1;
        const q = new Parts();
        q.box(
            leafMaterial,
            Math.min(0, way * width),
            Math.max(0, way * width),
            0,
            tall,
            -leafT / 2,
            leafT / 2,
        );
        const grip = way * (width - 0.07);

        for (const face of [-1, 1]) {
            q.box(
                handle,
                grip - 0.012,
                grip + 0.012,
                0.98,
                1.02,
                face * (leafT / 2 + 0.005),
                face * (leafT / 2 + 0.03),
            );
            const reach = face * (leafT / 2 + 0.03);
            q.box(
                handle,
                Math.min(grip, grip - way * 0.12),
                Math.max(grip, grip - way * 0.12),
                0.99,
                1.01,
                reach - 0.01,
                reach + 0.01,
            );
        }

        pivot.add(q.group('Leaf'));
        group.add(pivot);
        const sign = (fromA ? -1 : 1) * sideSign;
        movers.push(
            (amount) =>
                (pivot.rotation.y = sign * amount * (Math.PI / 2) * 0.95),
        );
    };

    /** A glazed panel that slides along the wall by `travel` when open. */
    const panel = (x0: number, x1: number, zAt: number, travel: number) => {
        const holder = new Group();
        holder.name = 'Panel';
        holder.position.set(0, 0.01, zAt);
        const q = new Parts();
        const rim = 0.05;
        q.box(frame, x0, x0 + rim, 0, tall, -0.02, 0.02);
        q.box(frame, x1 - rim, x1, 0, tall, -0.02, 0.02);
        q.box(frame, x0, x1, 0, rim, -0.02, 0.02);
        q.box(frame, x0, x1, tall - rim, tall, -0.02, 0.02);
        q.box(m.glass(), x0 + rim, x1 - rim, rim, tall - rim, -0.004, 0.004);
        holder.add(q.group('Panel'));
        group.add(holder);

        if (travel) {
            movers.push((amount) => (holder.position.x = travel * amount));
        }
    };

    const half = clear / 2;
    const fromA = opening.plan.hinge === 'a';

    if (style === 'double' || style === 'folding') {
        leaf(half, true);
        leaf(half, false);
    } else if (style === 'sliding') {
        // Two panels: the one at the hinge end stays, the other slides over it
        const overlap = 0.03;
        const left = { x0: -half, x1: overlap };
        const right = { x0: -overlap, x1: half };
        const still = fromA ? left : right;
        const moving = fromA ? right : left;
        panel(still.x0, still.x1, -0.025, 0);
        panel(moving.x0, moving.x1, 0.025, (fromA ? -1 : 1) * (half - overlap));
    } else if (style === 'roller') {
        // Metal slats down the opening, inside, and the box they roll into
        // over it: open, the shutter rolls up out of the way
        const steel = m.plain(opening.plan.colour ?? '#a9b0b8', {
            roughness: 0.45,
            metalness: 0.6,
        });
        const face = sideSign * (t / 2 + 0.03);
        const holder = new Group();
        holder.name = 'Shutter';
        holder.position.set(0, tall + 0.01, face);
        const q = new Parts();
        const slat = 0.1;

        for (let y = 0; y < tall - 0.001; y += slat) {
            q.box(
                steel,
                -W / 2 + F,
                W / 2 - F,
                -Math.min(tall, y + slat - 0.008),
                -y,
                -0.012,
                0.012,
            );
        }

        holder.add(q.group('Shutter'));
        group.add(holder);
        const box = new Parts();
        box.box(
            steel,
            -W / 2,
            W / 2,
            H,
            H + 0.4,
            Math.min(face, face + sideSign * 0.4),
            Math.max(face, face + sideSign * 0.4),
        );
        group.add(box.group('Shutter box'));
        movers.push((amount) => {
            holder.scale.y = Math.max(0.02, 1 - amount);
        });

        // The room it shuts -- a storage unit -- named on a plate over it,
        // on the side one comes to it from
        const toward = sideSign > 0 ? { x: -d.y, y: d.x } : { x: d.y, y: -d.x };
        const name = nameAt({
            x: centre.x + toward.x * (t / 2 + 0.5),
            y: centre.y + toward.y * (t / 2 + 0.5),
        });

        if (name) {
            const plate = new Mesh(new PlaneGeometry(0.56, 0.3), m.plate(name));
            plate.name = `Plate ${name}`;
            plate.position.set(0, H + 0.32, -sideSign * (t / 2 + 0.006));
            plate.rotation.y = sideSign > 0 ? Math.PI : 0;
            group.add(plate);
        }
    } else if (style === 'double-sliding') {
        // Both into the wall either side
        panel(-half, 0, 0, -half + 0.05);
        panel(0, half, 0, half - 0.05);
    } else {
        leaf(clear, fromA);
    }

    const door = {
        centre,
        amount: 0,
        open(amount: number) {
            this.amount = Math.min(1, Math.max(0, amount));
            movers.forEach((move) => move(this.amount));
        },
    };

    return { group, door };
}

/** A window's frame, sashes, glass and sill: `out` is the side (±z) that is outside. */
function windowFitting(
    W: number,
    H: number,
    t: number,
    out: number,
    style: string,
    m: HouseMaterials,
): Group {
    const p = new Parts();
    const frame = m.plain(FRAME, { roughness: 0.5 });
    const glass = m.glass();
    const F = Math.min(0.06, W / 6, H / 6);
    const deep = Math.min(0.08, t);
    const z0 = -deep / 2;
    const z1 = deep / 2;
    p.box(frame, -W / 2, -W / 2 + F, 0, H, z0, z1);
    p.box(frame, W / 2 - F, W / 2, 0, H, z0, z1);
    p.box(frame, -W / 2, W / 2, 0, F, z0, z1);
    p.box(frame, -W / 2, W / 2, H - F, H, z0, z1);
    const x0 = -W / 2 + F;
    const x1 = W / 2 - F;
    const y0 = F;
    const y1 = H - F;
    const bar = 0.04;
    /** A sash: its own thin frame round a pane of glass, at z. */
    const sash = (a: number, b: number, c: number, d: number, z: number) => {
        p.box(frame, a, a + bar, c, d, z - 0.02, z + 0.02);
        p.box(frame, b - bar, b, c, d, z - 0.02, z + 0.02);
        p.box(frame, a, b, c, c + bar, z - 0.02, z + 0.02);
        p.box(frame, a, b, d - bar, d, z - 0.02, z + 0.02);
        p.box(glass, a + bar, b - bar, c + bar, d - bar, z - 0.003, z + 0.003);
    };

    switch (style) {
        case 'double-casement':
            sash(x0, 0, y0, y1, 0);
            sash(0, x1, y0, y1, 0);
            break;
        case 'sliding': {
            const mid = (x0 + x1) / 2;
            sash(x0, mid + 0.03, y0, y1, -0.022);
            sash(mid - 0.03, x1, y0, y1, 0.022);
            break;
        }
        case 'awning': {
            const split = y1 - (y1 - y0) * 0.4;
            sash(x0, x1, y0, split, 0);
            sash(x0, x1, split, y1, 0);
            break;
        }
        case 'fixed':
            p.box(glass, x0, x1, y0, y1, -0.003, 0.003);
            break;
        default:
            sash(x0, x1, y0, y1, 0);
    }

    // The sill: proud of the wall outside, a ledge in
    const outside = t / 2 + 0.05;
    const inner = t / 2 + 0.02;
    p.box(
        m.plain('#e4e0d8', { roughness: 0.4 }),
        -W / 2 - 0.03,
        W / 2 + 0.03,
        -0.025,
        0.005,
        out > 0 ? -inner : -outside,
        out > 0 ? outside : inner,
    );

    return p.group('Window');
}
