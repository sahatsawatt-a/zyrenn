// Whether a room put down from a type has been changed by hand since
// (#187): its pieces, whatever their ids, against it put down again as it
// was; and which room on the plan it is.
import type { RoomShape } from './geometry';
import { inside } from './geometry';
import type { OpeningPart, PlanItem, StairPart, WallPart } from './model';
import { leftOf, pointAlong, storeyOf } from './model';
import type { Placed, RoomType } from './roomTypeModel';
import { CONTENT, middleOf, own, tagOf } from './roomTypeModel';
import { placedRooms, replaced } from './roomTypePlace';

type Signed = { key: string; nums: number[] };

/** What a set of pieces is, whatever their ids: for "changed here". */
function signed(
    items: PlanItem[],
    wallOf: (id: string) => WallPart | null,
): Signed[] {
    return items.flatMap((item): Signed[] => {
        const plan = item.plan as Record<string, unknown> | undefined;

        if (!plan) {
            return [];
        }

        if (item.kind === 'wall') {
            const part = plan as unknown as WallPart;
            const [p, q] = [part.a, part.b].sort(
                (m, n) => m.x - n.x || m.y - n.y,
            );

            return [
                {
                    key: `w|${part.thickness}|${part.exterior ? 1 : 0}|${part.height ?? ''}`,
                    nums: [p.x, p.y, q.x, q.y],
                },
            ];
        }

        if (item.kind === 'door' || item.kind === 'window') {
            const part = plan as unknown as OpeningPart;
            const wall = wallOf(part.wall);

            if (!wall) {
                return [];
            }

            const middle = pointAlong(wall, part.at);
            const left = leftOf(wall);
            const side = part.side === 'left' ? 1 : -1;
            const hinge = pointAlong(
                wall,
                part.at + (part.hinge === 'a' ? -1 : 1) * (part.width / 2),
            );

            return [
                {
                    key: `o|${item.kind}|${JSON.stringify(own(plan, ['wall', 'at', 'side', 'hinge']))}`,
                    nums: [
                        middle.x,
                        middle.y,
                        left.x * side * 10,
                        left.y * side * 10,
                        hinge.x,
                        hinge.y,
                    ],
                },
            ];
        }

        if (item.kind === 'room') {
            return [
                {
                    key: `r|${item.text}|${JSON.stringify(sorted(own(plan)))}`,
                    nums: [],
                },
            ];
        }

        const middle = middleOf(item);
        const r = ((item.rotation ?? 0) * Math.PI) / 180;

        return [
            {
                key: `${item.kind}|${item.text ?? ''}|${JSON.stringify(sorted(own(plan, ['to', 'reverse'])))}`,
                nums: [
                    middle.x,
                    middle.y,
                    item.width,
                    item.height,
                    Math.cos(r) * 100,
                    Math.sin(r) * 100,
                    ...(item.kind === 'stair'
                        ? [(plan as unknown as StairPart).reverse ? 1000 : 0]
                        : []),
                ],
            },
        ];
    });
}

const sorted = (plan: Record<string, unknown>) =>
    Object.fromEntries(
        Object.entries(plan).sort(([a], [b]) => a.localeCompare(b)),
    );

/** Whether two sets of pieces are the same, each matched to one within 1.5 cm. */
function same(a: Signed[], b: Signed[]): boolean {
    if (a.length !== b.length) {
        return false;
    }

    const left = [...b];

    for (const one of a) {
        const at = left.findIndex(
            (other) =>
                other.key === one.key &&
                other.nums.length === one.nums.length &&
                other.nums.every((n, i) => Math.abs(n - one.nums[i]) <= 1.5),
        );

        if (at < 0) {
            return false;
        }

        left.splice(at, 1);
    }

    return true;
}

/**
 * Whether a room put down has been changed by hand since: its pieces, and
 * anything put in it since, against it put down again as it was. `shape` is
 * its room on the plan, for what has been put in it.
 */
export function changedHere(
    items: PlanItem[],
    of: string,
    type: Pick<RoomType, 'ref_id' | 'revision' | 'items' | 'width' | 'height'>,
    shape: RoomShape | null,
): boolean {
    const placed = placedRooms(items).get(of);

    if (!placed) {
        return false;
    }

    // Against the type as it was put down: the revision it says
    const again = replaced(
        items,
        of,
        { ...type, revision: placed.tag.rev },
        {},
        (() => {
            let n = 0;

            return () => `~${++n}`;
        })(),
    );

    if (!again) {
        return false;
    }

    const storey = storeyOf(placed.items[0]);
    const extra = shape
        ? items.filter(
              (item) =>
                  !tagOf(item) &&
                  CONTENT.has(item.kind) &&
                  item.kind !== 'room' &&
                  storeyOf(item) === storey &&
                  inside(middleOf(item), shape.outline),
          )
        : [];
    const now = new Map(
        items
            .filter((item) => item.kind === 'wall')
            .map((item) => [item.id, item.plan as WallPart]),
    );
    const after = new Map(now);

    for (const id of again.remove) {
        after.delete(id);
    }

    for (const item of again.add) {
        if (item.kind === 'wall') {
            after.set(item.id, item.plan as WallPart);
        }
    }

    return !same(
        signed([...placed.items, ...extra], (id) => now.get(id) ?? null),
        signed(again.add, (id) => after.get(id) ?? null),
    );
}

/** The room on the plan a room put down is: the one its name is in. */
export const shapeOf = (rooms: RoomShape[], placed: Placed): RoomShape | null =>
    rooms.find((room) =>
        room.labels.some((label) =>
            placed.items.some((item) => item.id === label.id),
        ),
    ) ?? null;
