import { useLocalStorage } from '@vueuse/core';
import { computed } from 'vue';
import type { Ref } from 'vue';
import { wiring } from '@/features/boards/circuit/netlist';
import { pinsOf, symbolOf } from '@/features/boards/circuit/symbols';
import { isConnector } from '@/features/boards/model/items';
import type { Item } from '@/features/boards/model/items';

type Point = { x: number; y: number };

/**
 * Whether pointing at a wire lights its net: on unless whoever is looking
 * turns it off, which this browser remembers.
 */
export const netHoverOn = useLocalStorage('circuits.net-hover', true);
type Wired = ReturnType<typeof wiring>;

export type LitNet = {
    // The wires on it, by id
    wires: Set<string>;
    // Every hole and leg on it, where they are on the board
    pins: Point[];
};

/** How far a point is from a line drawn through these points. */
export const distanceToPath = (path: number[], at: Point): number => {
    let nearest = Infinity;

    for (let i = 2; i + 1 < path.length; i += 2) {
        const [ax, ay, bx, by] = [
            path[i - 2],
            path[i - 1],
            path[i],
            path[i + 1],
        ];
        const dx = bx - ax;
        const dy = by - ay;
        const length = dx * dx + dy * dy;
        const along = length
            ? Math.max(
                  0,
                  Math.min(1, ((at.x - ax) * dx + (at.y - ay) * dy) / length),
              )
            : 0;

        nearest = Math.min(
            nearest,
            Math.hypot(at.x - (ax + along * dx), at.y - (ay + along * dy)),
        );
    }

    return nearest;
};

const realParts = (items: Item[]) =>
    items.filter((item) => !item.hidden && !!symbolOf(item.symbol)?.real);

/**
 * The net under a point on a breadboard: a wire's, the top-most, or else
 * the nearest hole's or leg's within half a pitch. Null over nothing.
 */
export const netAt = (
    items: Item[],
    at: Point,
    pathOf: (item: Item) => number[],
    // How far off a wire it may be and still be over it, in board units
    reach: number,
    wired: Wired = wiring(items),
): string | null => {
    const wire = [...items]
        .reverse()
        .find(
            (item) =>
                isConnector(item) &&
                !item.hidden &&
                wired.wires.has(item.id) &&
                distanceToPath(pathOf(item), at) <= item.lineWidth / 2 + reach,
        );

    if (wire) {
        return wired.find(wired.wires.get(wire.id)!);
    }

    let net: string | null = null;
    let nearest = 10;

    for (const item of realParts(items)) {
        for (const pin of pinsOf(item)) {
            const away = Math.hypot(pin.x - at.x, pin.y - at.y);

            if (away < nearest) {
                nearest = away;
                net = wired.find(wired.node(item, pin.name));
            }
        }
    }

    return net;
};

/** Everything on a net: its wires, and each hole and leg it joins. */
export const litNet = (
    items: Item[],
    net: string,
    wired: Wired = wiring(items),
): LitNet => ({
    wires: new Set(
        [...wired.wires]
            .filter(([, node]) => wired.find(node) === net)
            .map(([id]) => id),
    ),
    pins: realParts(items).flatMap((item) =>
        pinsOf(item)
            .filter((pin) => wired.find(wired.node(item, pin.name)) === net)
            .map(({ x, y }) => ({ x, y })),
    ),
});

/**
 * The net under the pointer on a circuit, lit: where a wire goes and which
 * holes go together, read at a glance. Worked out again only when the
 * pointer comes onto another net.
 */
export const useNetHover = (
    items: Ref<Item[]>,
    at: Ref<Point | null>,
    pathOf: (item: Item) => number[],
    zoom: Ref<number>,
) => {
    const wired = computed(() => wiring(items.value));
    const net = computed(() =>
        at.value
            ? netAt(
                  items.value,
                  at.value,
                  pathOf,
                  4 / (zoom.value || 1),
                  wired.value,
              )
            : null,
    );

    return computed(() =>
        net.value ? litNet(items.value, net.value, wired.value) : null,
    );
};
