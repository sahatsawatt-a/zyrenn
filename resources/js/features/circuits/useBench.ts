import Konva from 'konva';
import { watchDebounced } from '@vueuse/core';
import type { Item } from '@/features/boards/model/items';
import { benchAround } from './fromDiagram';

type Board = {
    items: { value: Item[] };
    commit: () => void;
    add: (item: Item, options?: { keepSelection?: boolean }) => void;
};

/** The bench's frame: the one each circuit is made on. */
export const BENCH = 'bench';

/**
 * The white bench under a circuit grows to hold what is put on it: a part
 * dropped or dragged off its edge is taken onto it, so the part is seen on a
 * dark board and moves with the rest. It never shrinks of itself, nor grows
 * while all its parts are on it. A circuit begun empty gets one with its
 * first part.
 */
export function useBench(board: Board, on: () => boolean) {
    const parts = () =>
        board.items.value.filter(
            (item) => item.kind === 'symbol' && !item.hidden,
        );

    watchDebounced(
        () =>
            on()
                ? parts()
                      .map(
                          (item) =>
                              `${item.x},${item.y},${item.width},${item.height}`,
                      )
                      .join('|')
                : '',
        () => {
            // Not while something is held: once it is put down
            if (!on() || Konva.isDragging() || !parts().length) {
                return;
            }

            const wanted = benchAround(parts());
            const bench = board.items.value.find((item) => item.id === BENCH);

            if (!bench) {
                board.add(wanted, { keepSelection: true });

                return;
            }

            // Grown only round a part that is off it, so a bench made
            // smaller round its parts stays so
            const off = parts().some(
                (item) =>
                    item.x < bench.x ||
                    item.y < bench.y ||
                    item.x + item.width > bench.x + bench.width ||
                    item.y + item.height > bench.y + bench.height,
            );

            if (!off) {
                return;
            }

            const left = Math.min(bench.x, wanted.x);
            const top = Math.min(bench.y, wanted.y);
            const right = Math.max(
                bench.x + bench.width,
                wanted.x + wanted.width,
            );
            const bottom = Math.max(
                bench.y + bench.height,
                wanted.y + wanted.height,
            );

            board.commit();
            Object.assign(bench, {
                x: left,
                y: top,
                width: right - left,
                height: bottom - top,
            });
        },
        { debounce: 400 },
    );
}
