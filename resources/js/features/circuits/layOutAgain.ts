import { symbolOf } from '@/features/boards/circuit/symbols';
import { isJumper } from '@/features/boards/model/connectors';
import { isConnector } from '@/features/boards/model/items';
import type { Item } from '@/features/boards/model/items';
import { textOnBreadboard } from './fromDiagram';
import { diagramKept } from './guide';

/**
 * A circuit built from a diagram, built from it again as it would be now:
 * its bench, parts and jumpers for new ones, laid out with the room and the
 * tidier wires a newer layout gives, where the old bench was. An Uno keeps
 * its sketch; what else is on the board stays as it is.
 */
export const laidOutAgain = (
    items: Item[],
): { remove: string[]; placed: Item[] } | { error: string } => {
    const text = diagramKept(items);

    if (!text) {
        return { error: 'It has no diagram kept to lay it out from.' };
    }

    const built = textOnBreadboard(text);

    if (built.error !== undefined) {
        return { error: built.error };
    }

    const byId = new Map(items.map((item) => [item.id, item]));
    const remove = items
        .filter(
            (item) =>
                item.id === 'bench' ||
                !!symbolOf(item.symbol)?.real ||
                (isConnector(item) && isJumper(item, byId)),
        )
        .map((item) => item.id);

    // Where the old bench was, so the circuit stays where it is on the board
    const was = byId.get('bench');
    const now = built.items.find((item) => item.id === 'bench');
    const dx = was && now ? was.x - now.x : 0;
    const dy = was && now ? was.y - now.y : 0;

    return {
        remove,
        placed: built.items.map((item) => {
            if (isConnector(item)) {
                return item;
            }

            const before = byId.get(item.id);

            return {
                ...item,
                x: item.x + dx,
                y: item.y + dy,
                // An Uno's sketch
                ...(item.id !== 'bench' && before?.notes
                    ? { notes: before.notes }
                    : {}),
            };
        }),
    };
};
