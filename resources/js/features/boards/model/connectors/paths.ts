// A connector's path on its own: straight, one curve, or the plain elbow.
import { GRID } from '@/features/boards/circuit/symbols';
import type { Item } from '../items';
import { elbowPath, STUB, stubbed } from './elbow';
import type { Ends } from './ends';
import { endsOf } from './ends';
import { JUMPER_STUB, onRealPart } from './jumpers';

/**
 * A connector's path between its ends, on its own: straight, one curve, or
 * the plain elbow. On a board, connectorRoutes takes elbows round the other
 * items and keeps lines apart; this is the path it starts from.
 */
export const pathBetween = (item: Item, ends: Ends): number[] => {
    const { start, end, fromSide, toSide, wire } = ends;
    const jumper = onRealPart(ends);

    if (item.routing === 'straight' || (!fromSide && !toSide)) {
        return [start.x, start.y, end.x, end.y];
    }

    // Curved: one cubic sweep -- start, two handles, end -- leaving and
    // arriving along the anchors' normals, its handles reaching out further
    // the further apart the ends are. A spline through the short stubs
    // instead overshot them, looping where the line left and hooking where
    // it arrived.
    if (item.routing === 'curved') {
        const reach = Math.max(
            STUB,
            Math.hypot(end.x - start.x, end.y - start.y) * 0.4,
        );

        return [
            start,
            stubbed(start, fromSide, reach),
            stubbed(end, toSide, reach),
            end,
        ].flatMap((point) => [point.x, point.y]);
    }

    // A wire keeps to the grid its pins are on, and turns a corner once
    // where once will do: out of a pin, round, and straight into the other
    return elbowPath(
        start,
        fromSide,
        end,
        toSide,
        jumper ? JUMPER_STUB : wire ? GRID : STUB,
        wire ? 0 : STUB,
    ).flatMap((point) => [point.x, point.y]);
};

/**
 * A connector's path, in board coordinates, worked out on its own: see
 * pathBetween. Ends that float take the straight line instead.
 */
export const connectorPoints = (
    item: Item,
    byId: Map<string, Item>,
    // Every connector's shapes (attachmentsOf), so ends sharing a side can be
    // spread along it; without it each end takes its side's middle
    attached?: Map<string, Item[]>,
): number[] => {
    const ends = endsOf(item, byId, attached);

    return ends ? pathBetween(item, ends) : [];
};
