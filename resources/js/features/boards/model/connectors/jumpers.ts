// Wires and jumpers: lines with an end on a pin, and on a breadboard part
// drawn as it looks -- how each is told, and how a new jumper is drawn.
import { isSymbol, symbolOf } from '@/features/boards/circuit/symbols';
import type { Item } from '../items';
import { isConnector } from '../items';
import type { Ends } from './ends';

/** A wire: a connector with an end on a pin. It is drawn as one, too. */
export const isWire = (item: Item, byId: Map<string, Item>): boolean =>
    [item.from, item.to].some((end) => {
        const host = end?.item ? byId.get(end.item) : undefined;

        return !!host && isSymbol(host);
    });

/** A jumper: a wire with an end on a part drawn as it looks -- a breadboard, an Uno. */
export const isJumper = (item: Item, byId: Map<string, Item>): boolean =>
    [item.from, item.to].some((end) => {
        const host = end?.item ? byId.get(end.item) : undefined;

        return !!host && isSymbol(host) && !!symbolOf(host.symbol)?.real;
    });

/**
 * Whether a line is drawn as a jumper is (jumperLook): thick, a plug at each
 * end, an end in a hole. Told from the line alone, where what it is pinned to
 * isn't at hand -- to draw it with an edge of its own.
 */
export const looksLikeJumper = (item: Item): boolean =>
    item.startHead === 'circle' &&
    item.endHead === 'circle' &&
    item.lineWidth >= 4 &&
    !!(item.from?.pin || item.to?.pin);

/** The colours jumper wires come in, taken in turn as they are drawn. */
export const JUMPER_COLOURS = [
    '#dc2626',
    '#111111',
    '#f97316',
    '#facc15',
    '#16a34a',
    '#2563eb',
    '#7c3aed',
    '#94a3b8',
];

/**
 * How a new jumper is drawn: thick, a plug at each end, the next colour, and
 * routed as every elbow on the board is (model/routing/) -- round the parts
 * in its way, in a lane of its own beside the others -- so wires stay tidy.
 */
export const jumperLook = (
    items: Item[],
    byId: Map<string, Item>,
): Pick<
    Item,
    'routing' | 'lineWidth' | 'stroke' | 'startHead' | 'endHead' | 'headSize'
> => ({
    routing: 'elbow',
    lineWidth: 5,
    stroke: JUMPER_COLOURS[
        items.filter((each) => isConnector(each) && isJumper(each, byId))
            .length % JUMPER_COLOURS.length
    ],
    startHead: 'circle',
    endHead: 'circle',
    headSize: 7,
});

/**
 * How far a jumper leaves its hole before it turns: half a pitch, so it turns
 * midway between two holes rather than over the next one -- which may have
 * another wire in it.
 */
export const JUMPER_STUB = 10;

/** Whether a line's ends are on a part drawn as it looks: a jumper's. */
export const onRealPart = (ends: Pick<Ends, 'fromHost' | 'toHost'>) =>
    [ends.fromHost, ends.toHost].some(
        (host) => !!host && !!symbolOf(host.symbol)?.real,
    );
