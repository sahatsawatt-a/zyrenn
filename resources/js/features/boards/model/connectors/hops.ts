// Where lines cross: which hops over which, how big the bump, and the order
// that draws a line over the one it hops.
import type { Hops } from '@/lib/lineHops';
import { lineHops, runsOf } from '@/lib/lineHops';
import type { Item } from '../items';
import { isConnector } from '../items';
import { isSwept } from './labels';

/**
 * How big the bump is where a connector hops over another, by its weight --
 * but a line on a pin keeps the small one whatever its weight: pins sit a
 * tenth of an inch apart, and a jumper's runs are too short for a big bump.
 */
export const hopRadius = (item: Item): number =>
    item.from?.pin || item.to?.pin ? 6 : Math.max(8, item.lineWidth * 4);

/**
 * The order to draw a board's items in, so a line is drawn over each line it
 * hops: lines that hop go after those that don't, in the places lines have
 * among the other items -- which keep theirs.
 */
export const hopsOnTop = <T extends Item>(
    items: T[],
    hops: Map<string, Hops>,
): T[] => {
    if (!hops.size) {
        return items;
    }

    const lines = items.filter((item) => isConnector(item));
    const order = [
        ...lines.filter((line) => !hops.get(line.id)?.size),
        ...lines.filter((line) => hops.get(line.id)?.size),
    ];
    let next = 0;

    return items.map((item) => (isConnector(item) ? order[next++] : item));
};

/**
 * Where each connector hops over another, by its id: worked out from the
 * paths the lines are drawn along. A curve sweeps past and hops nothing;
 * a line out of sight is not there to cross.
 */
export const connectorHops = (
    items: Item[],
    pathOf: (item: Item) => number[],
): Map<string, Hops> =>
    lineHops(
        items
            .filter((item) => isConnector(item) && !item.hidden)
            .flatMap((item) => {
                const points = pathOf(item);

                return points.length >= 4 && !isSwept(item, points)
                    ? [
                          {
                              id: item.id,
                              runs: runsOf(points),
                              radius: hopRadius(item),
                          },
                      ]
                    : [];
            }),
    );
