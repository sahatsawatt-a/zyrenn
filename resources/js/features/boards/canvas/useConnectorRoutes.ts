import { computed } from 'vue';
import {
    attachmentsOf,
    connectorHops,
    connectorPoints,
} from '../model/connectors';
import type { Item } from '../model/items';
import { connectorRoutes } from '../model/routing';
import type { useBoard } from './useBoard';

/**
 * Where the editor's lines go (BoardCanvas): every line's route, worked out
 * together, the words along it, and where lines cross, which hops which.
 */
export function useConnectorRoutes(board: ReturnType<typeof useBoard>) {
    // Which connectors hang off each shape: only connectors coming and going
    // change it, so moving shapes about leaves it be
    const attached = computed(() => attachmentsOf(board.items.value));
    // Every line's route, worked out together: round the items in its way and
    // out of the lanes of the others
    const routes = computed(() =>
        connectorRoutes(board.items.value, board.byId.value, attached.value),
    );

    // A line not on the board yet -- one being drawn -- is routed on its own
    const connectorPath = (item: Item) =>
        routes.value.get(item.id)?.points ??
        connectorPoints(item, board.byId.value, attached.value);
    const connectorLabel = (item: Item) =>
        routes.value.get(item.id)?.label ?? null;

    // Where lines cross, which hops over which
    const hops = computed(() =>
        connectorHops(board.items.value, connectorPath),
    );

    return { connectorPath, connectorLabel, hops };
}
