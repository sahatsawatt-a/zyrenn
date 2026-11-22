// Walking through the house: the keys that walk, one frame's step (walls
// slid along, kept on the lawn), where the walker is as the plan marks it,
// and doors that open as the walker comes near.
import type { Point } from '@/features/floorplans/model';
import type { HouseModel } from '../build';
import { slide } from '../walk';
import type { Where } from './types';

/** Walking pace, metres a second; Shift doubles it. */
export const PACE = 1.4;
/** Doors open for a walker this near, metres. */
const DOOR_REACH = 1.2;
export const KEYS: Record<
    string,
    'forward' | 'back' | 'left' | 'right' | 'run'
> = {
    KeyW: 'forward',
    ArrowUp: 'forward',
    KeyS: 'back',
    ArrowDown: 'back',
    KeyA: 'left',
    ArrowLeft: 'left',
    KeyD: 'right',
    ArrowRight: 'right',
    ShiftLeft: 'run',
    ShiftRight: 'run',
};

/** Whether a key goes to a field being typed in, not to walking. */
export const editable = (target: EventTarget | null) =>
    target instanceof HTMLElement &&
    (target.isContentEditable ||
        ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

/** Where the walker stands (plan metres), its eye's height, which way it looks, and what it last told. */
export type Walker = {
    at: Point;
    eyeY: number;
    yaw: number;
    pitch: number;
    said: number;
    saidAt: string;
};

/** One frame's walk on `storey`: the keys held and the pads, walls slid along, kept on the lawn. */
export function moveWalker(
    walker: Walker,
    model: HouseModel,
    storey: string,
    held: Set<string>,
    pads: { move: { x: number; y: number }; look: { x: number; y: number } },
    dt: number,
    speed: number | undefined,
): void {
    walker.yaw -= pads.look.x * 2.2 * dt;
    walker.pitch = Math.max(
        -1.4,
        Math.min(1.4, walker.pitch + pads.look.y * 1.2 * dt),
    );
    let ahead =
        (held.has('forward') ? 1 : 0) -
        (held.has('back') ? 1 : 0) +
        pads.move.y;
    let aside =
        (held.has('right') ? 1 : 0) - (held.has('left') ? 1 : 0) + pads.move.x;
    const much = Math.hypot(ahead, aside);

    if (much > 1) {
        ahead /= much;
        aside /= much;
    }

    if (much > 0.01) {
        const pace = (speed ?? PACE) * (held.has('run') ? 2 : 1) * dt;
        const sin = Math.sin(walker.yaw);
        const cos = Math.cos(walker.yaw);
        const to = {
            x: walker.at.x + (-sin * ahead + cos * aside) * pace,
            y: walker.at.y + (-cos * ahead - sin * aside) * pace,
        };
        const moved = slide(walker.at, to, model.colliders(storey));
        // Kept on the lawn
        const edge = model.site.geometry.boundingBox;

        if (edge) {
            moved.x = Math.min(
                edge.max.x - 1,
                Math.max(edge.min.x + 1, moved.x),
            );
            moved.y = Math.min(
                edge.max.z - 1,
                Math.max(edge.min.z + 1, moved.y),
            );
        }

        walker.at = moved;
    }
}

/** Where the walker is, for the plan to mark. */
export const whereOf = (walker: Walker, storey: string): Where => ({
    x: Math.round(walker.at.x * 1000) / 10,
    y: Math.round(walker.at.y * 1000) / 10,
    storey: storey,
    heading: Math.round(((((-walker.yaw * 180) / Math.PI) % 360) + 360) % 360),
});

/** Whether a door stands open of itself at an hour: one open by day, in the day. */
export const dayOpen = (door: { dayOpen?: boolean }, time: number) =>
    !!door.dayOpen && time >= 8 && time < 18;

/**
 * Doors open as a walker (on `storey`, walking) comes near and shut behind;
 * answers whether any moved.
 */
export function swingDoors(
    model: HouseModel,
    walker: Walker,
    walking: { on: boolean; storey: string | null },
    time: number,
    dt: number,
): boolean {
    let moved = false;

    for (const door of model.doors) {
        const near =
            walking.on &&
            door.storey === walking.storey &&
            Math.hypot(
                door.centre.x - walker.at.x,
                door.centre.y - walker.at.y,
            ) < DOOR_REACH;
        const goal = near || dayOpen(door, time) ? 1 : 0;

        if (door.amount !== goal) {
            const by = dt * 1.6;
            door.open(
                goal > door.amount
                    ? Math.min(goal, door.amount + by)
                    : Math.max(goal, door.amount - by),
            );
            moved = true;
        }
    }

    return moved;
}
