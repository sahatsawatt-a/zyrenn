import { computed, ref, watch } from 'vue';
import { toast } from 'vue-sonner';
import { xsrfToken } from '@/lib/utils';

type Side = 'before' | 'after';

/**
 * A folder's things in an order someone sets (notes, #117): dragged onto one
 * another while the list shows its own order, or stepped earlier and later
 * from a menu where there is no dragging (a phone). The order shows at
 * once, and is put back if it can't be kept.
 */
export function useOwnOrder<T extends { ref_id: string }>(options: {
    items: () => T[];
    // Whether the list is showing, and may change, its own order now
    on: () => boolean;
    // Where the order is kept (PUT), and the folder it is of
    url: () => string;
    folder: () => string | null;
    // What is being dragged now, by useDragMove
    dragging: () => { kind: string; ref_id: string } | null;
    kind: string;
}) {
    const order = ref<T[]>([]) as { value: T[] };

    watch(options.items, (items) => (order.value = [...items]), {
        immediate: true,
    });

    const shown = computed(() =>
        options.on() ? order.value : options.items(),
    );

    // Where a drop would put it: before or after the one under the pointer
    const target = ref<{ ref_id: string; side: Side } | null>(null);

    // A drag let go anywhere else leaves no mark behind
    watch(options.dragging, (moving) => {
        if (!moving) target.value = null;
    });

    const moved = (ref: string, beside: string, side: Side): T[] => {
        const rest = order.value.filter((item) => item.ref_id !== ref);
        const item = order.value.find((one) => one.ref_id === ref);
        const at = rest.findIndex((one) => one.ref_id === beside);

        if (!item || at < 0) return order.value;

        rest.splice(side === 'after' ? at + 1 : at, 0, item);

        return rest;
    };

    async function keep(next: T[]) {
        const before = order.value;
        order.value = next;

        try {
            const response = await fetch(options.url(), {
                method: 'PUT',
                headers: {
                    Accept: 'application/json',
                    'Content-Type': 'application/json',
                    'X-Requested-With': 'XMLHttpRequest',
                    'X-XSRF-TOKEN': xsrfToken(),
                },
                // Notes are the kind kept in order (NoteController::order)
                body: JSON.stringify({
                    folder: options.folder(),
                    notes: next.map((item) => item.ref_id),
                }),
            });

            if (!response.ok) throw new Error(String(response.status));
        } catch {
            order.value = before;
            toast.error('Couldn’t keep that order. Try again.');
        }
    }

    const draggable = (item: T) => {
        const moving = options.dragging();

        return (
            !!moving &&
            moving.kind === options.kind &&
            moving.ref_id !== item.ref_id
        );
    };

    // On each one shown: where it can be dropped before or after
    const dropProps = (item: T, layout: 'grid' | 'list') =>
        options.on()
            ? {
                  onDragover: (event: DragEvent) => {
                      if (!draggable(item)) return;

                      event.preventDefault();
                      const box = (
                          event.currentTarget as HTMLElement
                      ).getBoundingClientRect();
                      const first =
                          layout === 'grid'
                              ? event.clientX < box.left + box.width / 2
                              : event.clientY < box.top + box.height / 2;
                      target.value = {
                          ref_id: item.ref_id,
                          side: first ? 'before' : 'after',
                      };
                  },
                  onDragleave: (event: DragEvent) => {
                      const box = event.currentTarget as HTMLElement;

                      if (!box.contains(event.relatedTarget as Node | null)) {
                          target.value = null;
                      }
                  },
                  onDrop: (event: DragEvent) => {
                      const moving = options.dragging();

                      if (!moving || !draggable(item)) return;

                      event.preventDefault();
                      const side =
                          target.value?.ref_id === item.ref_id
                              ? target.value.side
                              : 'before';
                      target.value = null;
                      void keep(moved(moving.ref_id, item.ref_id, side));
                  },
              }
            : {};

    // One place earlier or later, from its menu
    const step = (item: T, by: -1 | 1) => {
        const at = order.value.findIndex((one) => one.ref_id === item.ref_id);
        const beside = order.value[at + by];

        if (at < 0 || !beside) return;

        void keep(
            moved(item.ref_id, beside.ref_id, by < 0 ? 'before' : 'after'),
        );
    };

    const sideOf = (item: T): Side | null =>
        target.value?.ref_id === item.ref_id ? target.value.side : null;

    return { shown, dropProps, step, sideOf };
}
