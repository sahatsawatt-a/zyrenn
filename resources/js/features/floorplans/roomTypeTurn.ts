// A room type's pieces flipped and turned (#187), and laid out where they
// go: walls' ends, doors' sides, boxes turned about their top left.
import type {
    OpeningPart,
    PlanItem,
    Point,
    StairPart,
    WallPart,
} from './model';
import { wallBox } from './model';
import type { RoomType, Turn, TypeItem } from './roomTypeModel';
import { middleOf, round, rounded } from './roomTypeModel';

/** A type's piece moved so far, its wall's ends with it. */
export function moved<T extends TypeItem | PlanItem>(
    item: T,
    dx: number,
    dy: number,
): T {
    const plan = item.plan as Record<string, unknown> | undefined;
    const isLine = item.kind === 'wall' || item.kind === 'fence';

    return {
        ...item,
        x: round(item.x + dx),
        y: round(item.y + dy),
        ...(isLine && plan
            ? {
                  plan: {
                      ...plan,
                      a: rounded({
                          x: (plan.a as Point).x + dx,
                          y: (plan.a as Point).y + dy,
                      }),
                      b: rounded({
                          x: (plan.b as Point).x + dx,
                          y: (plan.b as Point).y + dy,
                      }),
                  },
              }
            : {}),
    };
}

/** How big a type is turned so: its width and height swap a quarter turn. */
export const turnedSize = (
    width: number,
    height: number,
    turn: Turn,
): { width: number; height: number } =>
    turn === 90 || turn === 270
        ? { width: height, height: width }
        : { width, height };

const normal = (degrees: number) => round(((degrees % 360) + 360) % 360);

/**
 * A type's pieces flipped (left for right, first) then turned clockwise,
 * kept in their box from 0,0: walls' ends, a door's side, a piece's box as
 * turned about its top left, a stair's way up, a name's middle.
 */
export function transformItems<T extends TypeItem>(
    items: T[],
    width: number,
    height: number,
    turn: Turn,
    flip: boolean,
): { items: T[]; width: number; height: number } {
    const point = (p: Point): Point => {
        const x = flip ? width - p.x : p.x;
        const y = p.y;

        return rounded(
            turn === 90
                ? { x: height - y, y: x }
                : turn === 180
                  ? { x: width - x, y: height - y }
                  : turn === 270
                    ? { x: y, y: width - x }
                    : { x, y },
        );
    };

    const done = items.map((item) => {
        const plan = item.plan;

        if (item.kind === 'wall' || item.kind === 'fence') {
            const part = {
                ...plan,
                a: point(plan.a as Point),
                b: point(plan.b as Point),
            } as unknown as WallPart;

            return {
                ...item,
                ...wallBox(part),
                plan: part as unknown as T['plan'],
            };
        }

        if (
            item.kind === 'door' ||
            item.kind === 'window' ||
            item.kind === 'gate'
        ) {
            return flip
                ? {
                      ...item,
                      plan: {
                          ...plan,
                          side:
                              (plan as unknown as OpeningPart).side === 'left'
                                  ? 'right'
                                  : 'left',
                      },
                  }
                : item;
        }

        if (item.kind === 'room') {
            const middle = point(middleOf(item));

            return {
                ...item,
                x: round(middle.x - item.width / 2),
                y: round(middle.y - item.height / 2),
            };
        }

        // A box turned about its top left: flipped, it is drawn from what was
        // its top right, turned the other way
        const r = ((item.rotation ?? 0) * Math.PI) / 180;
        const corner = flip
            ? {
                  x: item.x + item.width * Math.cos(r),
                  y: item.y + item.width * Math.sin(r),
              }
            : { x: item.x, y: item.y };
        const at = point(corner);

        return {
            ...item,
            x: at.x,
            y: at.y,
            rotation: normal(
                (flip ? -(item.rotation ?? 0) : (item.rotation ?? 0)) + turn,
            ),
            ...(item.kind === 'stair' && flip
                ? {
                      plan: {
                          ...plan,
                          reverse: !(plan as unknown as StairPart).reverse,
                      },
                  }
                : {}),
        };
    });

    return { items: done as T[], ...turnedSize(width, height, turn) };
}

/** A type's pieces as kept again from pieces turned and flipped so: the turn undone, then the flip. */
export function untransformItems<T extends TypeItem>(
    items: T[],
    width: number,
    height: number,
    turn: Turn,
    flip: boolean,
): { items: T[]; width: number; height: number } {
    const back = transformItems(
        items,
        width,
        height,
        ((360 - turn) % 360) as Turn,
        false,
    );

    return transformItems(back.items, back.width, back.height, 0, flip);
}

/** A type laid out where it goes, turned and flipped: its own ids, nothing shared yet. */
export function laidOut(
    type: Pick<RoomType, 'items' | 'width' | 'height'>,
    at: Point,
    turn: Turn,
    flip: boolean,
): TypeItem[] {
    return transformItems(
        type.items,
        type.width,
        type.height,
        turn,
        flip,
    ).items.map((item) => moved(item, at.x, at.y));
}
