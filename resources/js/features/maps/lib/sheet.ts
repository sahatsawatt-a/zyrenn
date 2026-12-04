// The panel over a map, as a sheet on a phone: pulled between three heights.

export type Rest = 'peek' | 'half' | 'full';

const ORDER: Rest[] = ['peek', 'half', 'full'];

/** Let go faster than this, it goes on the way it was thrown, px/ms. */
const THROWN = 0.4;

/**
 * Where a sheet let go comes to rest: the next height the way it was thrown,
 * or else the nearest. `speed` is upwards.
 */
export function restsAt(
    height: number,
    speed: number,
    heights: Record<Rest, number>,
): Rest {
    if (Math.abs(speed) > THROWN) {
        return speed > 0
            ? (ORDER.find((one) => heights[one] > height) ?? 'full')
            : (ORDER.findLast((one) => heights[one] < height) ?? 'peek');
    }

    return ORDER.reduce((best, one) =>
        Math.abs(heights[one] - height) < Math.abs(heights[best] - height)
            ? one
            : best,
    );
}

/** Pressed rather than pulled, it goes round them. */
export const restAfter = (now: Rest): Rest =>
    ORDER[(ORDER.indexOf(now) + 1) % ORDER.length];
