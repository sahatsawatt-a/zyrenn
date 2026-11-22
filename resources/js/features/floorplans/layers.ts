// A floor plan's layers (#140), as a plan is thought of: by zone, by room in
// it, and what stands in each -- not one long list of "Window, Wall, Door".
// A zone is a named area dragged out on the plan; a room is the floor its
// walls close. Whatever is in neither is outside; walls, doors and windows
// are the building's, listed together at the end.
import type { Item } from '@/features/boards/model/items';
import type { LayerGroup } from '@/features/boards/model/layers';
import type { PlanShape } from './context';
import { inRoom, inside } from './geometry';
import { isZone, pieceOf } from './furniture';
import type { FurniturePart, OpeningPart, WallPart } from './model';
import {
    FENCES,
    fenceStyleOf,
    lengthText,
    storeyOf,
    wallLength,
} from './model';
import type { PlanItem } from './model';

type Point = { x: number; y: number };

/** An item's middle on the plan, as it is turned. */
const middleOf = (item: Item): Point => {
    const turn = ((item.rotation ?? 0) * Math.PI) / 180;

    return {
        x:
            item.x +
            (item.width / 2) * Math.cos(turn) -
            (item.height / 2) * Math.sin(turn),
        y:
            item.y +
            (item.width / 2) * Math.sin(turn) +
            (item.height / 2) * Math.cos(turn),
    };
};

const inBox = (p: Point, box: Item) =>
    p.x >= box.x &&
    p.x <= box.x + box.width &&
    p.y >= box.y &&
    p.y <= box.y + box.height;

/** What a plan's piece is called in its layers: what it is, then its size. */
export function planName(item: Item): string {
    const plan = item.plan as Record<string, unknown> | undefined;

    switch (item.kind) {
        case 'wall': {
            const part = plan as unknown as WallPart;

            return `${part.exterior ? 'Outside wall' : 'Wall'} ${lengthText(wallLength(part))}`;
        }
        case 'door':
        case 'window': {
            const part = plan as unknown as OpeningPart;

            return `${item.kind === 'door' ? 'Door' : 'Window'} ${Math.round(part.width)} cm`;
        }
        case 'fence': {
            const part = plan as unknown as WallPart;

            return `${FENCES[fenceStyleOf(part)].label} ${lengthText(wallLength(part))}`;
        }
        case 'gate': {
            const part = plan as unknown as OpeningPart;

            return `${(part.style as string) === 'swing' ? 'Swing gate' : 'Sliding gate'} ${lengthText(part.width)}`;
        }
        case 'room':
            return item.text || 'Room';
        case 'stair':
            return 'Stair';
        case 'furniture': {
            const label =
                pieceOf((plan as unknown as FurniturePart).piece)?.label ??
                'Furniture';
            const words = item.text.split('|')[0].trim();

            return words ? `${label}: ${words}` : label;
        }
        default:
            return '';
    }
}

/**
 * The storey's layers: each zone, with the rooms in it under it; each room
 * with what stands in it; what is outside them; then the walls, doors and
 * windows. Top of the stack first in each, as the board's layers read.
 */
export function planLayers(
    items: Item[],
    storey: string,
    shape: PlanShape,
): LayerGroup[] {
    const on = items.filter((item) => {
        const at = storeyOf(item as PlanItem);

        return at === null || at === storey;
    });
    const stacked = [...on].reverse();
    const zones = stacked
        .filter(isZone)
        .sort((a, b) => a.width * a.height - b.width * b.height);
    const rooms = shape.rooms.filter((room) => room.room);
    const zoneOf = (p: Point, except?: string) =>
        zones.find((zone) => zone.id !== except && inBox(p, zone)) ?? null;

    const groups = new Map<string, LayerGroup>();
    const group = (
        key: string,
        title: string,
        pick?: string,
        parent?: string,
    ): LayerGroup => {
        const found = groups.get(key);

        if (found) {
            return found;
        }

        const made: LayerGroup = {
            key,
            frame: null,
            items: [],
            title,
            pick,
            parent,
        };
        groups.set(key, made);

        return made;
    };

    // Zones, the smaller inside the bigger; rooms inside the zones they sit in
    for (const zone of [...zones].reverse()) {
        const outer = zones.find(
            (one) =>
                one !== zone &&
                one.width * one.height > zone.width * zone.height &&
                inBox(middleOf(zone), one),
        );
        group(
            `zone-${zone.id}`,
            zone.text || 'Zone',
            zone.id,
            outer ? `zone-${outer.id}` : undefined,
        );
    }

    for (const room of rooms) {
        const label = room.room!;
        const zone = zoneOf(room.label);
        group(
            `room-${label.id}`,
            label.text || 'Room',
            label.id,
            zone ? `zone-${zone.id}` : undefined,
        );
    }

    const building = group('building', 'Walls, doors and windows');
    const outside = group('outside', 'Outside the rooms');

    for (const item of stacked) {
        if (isZone(item)) {
            continue;
        }

        if (
            item.kind === 'wall' ||
            item.kind === 'door' ||
            item.kind === 'window'
        ) {
            building.items.push(item);
            continue;
        }

        // A room's name is its group's heading, picked from there
        if (item.kind === 'room' && rooms.some((one) => one.room === item)) {
            continue;
        }

        const at = middleOf(item);
        const room = rooms
            .filter((one) => inRoom(at, one) || inside(at, one.outline))
            .sort((a, b) => a.area - b.area)[0];

        if (room) {
            groups.get(`room-${room.room!.id}`)!.items.push(item);
            continue;
        }

        const zone = zoneOf(at);
        (zone ? groups.get(`zone-${zone.id}`)! : outside).items.push(item);
    }

    // In the order a plan is read: each zone and what is in it, the rooms in
    // no zone, then outside, then the building's own pieces
    const ordered: LayerGroup[] = [];
    const under = (parent: string | undefined, depth: number) => {
        for (const one of groups.values()) {
            if (
                one.parent === parent &&
                one !== building &&
                one !== outside &&
                !ordered.includes(one)
            ) {
                ordered.push({ ...one, depth });
                under(one.key, depth + 1);
            }
        }
    };
    under(undefined, 0);

    return [
        ...ordered,
        ...(outside.items.length ? [{ ...outside, depth: 0 }] : []),
        { ...building, depth: 0 },
    ];
}
