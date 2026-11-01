// Every connector on a board routed together: an elbow goes round the items in
// its way rather than through them, lines that would lie on top of each other
// are moved apart into lanes of their own, and a label is put where it covers
// no item. Nothing is stored: a board drawn before any of this gets it too,
// and an end somebody put on a face keeps it.
// Each step is a file of its own here; this joins them up.
import { simplified } from '../connectors/elbow';
import { endsOf, sidesById } from '../connectors/ends';
import { onRealPart } from '../connectors/jumpers';
import { pathBetween } from '../connectors/paths';
import type { Item } from '../items';
import { isConnector } from '../items';
import type { Point } from './boxes';
import { flatOf, pointsOf } from './boxes';
import { labelPlace } from './labels';
import { intoLanes } from './lanes';
import { obstaclesOf } from './obstacles';
import { routeRound } from './round';

export { LANE } from './lanes';
export { MARGIN } from './obstacles';

/** A connector's path, and where its label goes. */
export type Route = { points: number[]; label: Point | null };

/**
 * Every connector's route on a board, by its id. Elbows go round the items
 * in their way and keep out of each other's lanes; straight lines, curves,
 * wires (on their pins' grid) and a sequence's messages keep the path they
 * take on their own. A line with a label gets a place for it clear of items.
 */
export const connectorRoutes = (
    items: Item[],
    byId: Map<string, Item>,
    attached: Map<string, Item[]>,
): Map<string, Route> => {
    const near = obstaclesOf(items);
    const sides = sidesById(items, byId);
    const routes = new Map<string, Route>();
    const elbows: { item: Item; path: Point[] }[] = [];

    for (const item of items) {
        if (!isConnector(item)) {
            continue;
        }

        const ends = endsOf(item, byId, attached, sides);

        if (!ends) {
            routes.set(item.id, { points: [], label: null });
            continue;
        }

        const plain = pathBetween(item, ends);
        // A wire of a drawn circuit keeps the path it was laid out on; a
        // jumper on a breadboard is routed and given its lane like any line
        const jumper = onRealPart(ends);

        if (
            item.routing !== 'elbow' ||
            (ends.wire && !jumper) ||
            ends.along ||
            plain.length < 4
        ) {
            routes.set(item.id, { points: plain, label: null });
            continue;
        }

        const path = routeRound(ends, pointsOf(plain), near).map((point) => ({
            ...point,
        }));

        elbows.push({ item, path });
    }

    // Room each end of a line keeps for its stub and its head
    const heads = elbows.map(({ item }) => [
        Math.max(8, item.headSize + 4),
        Math.max(8, item.headSize + 4),
    ]);

    intoLanes(
        elbows.map(({ path }) => path),
        heads,
    );

    for (const { item, path } of elbows) {
        routes.set(item.id, {
            points: flatOf(simplified(path)),
            label: null,
        });
    }

    for (const item of items) {
        const route = routes.get(item.id);

        if (route && item.text && route.points.length >= 4) {
            route.label = labelPlace(item, route.points, near);
        }
    }

    return routes;
};
