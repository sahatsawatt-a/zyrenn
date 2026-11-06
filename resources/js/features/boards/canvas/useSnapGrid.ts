import { useLocalStorage } from '@vueuse/core';

// Snapping to a grid while dragging, for laying things out exactly: off, or
// every so many board units. A person's own way of working, kept on this
// browser rather than with any one board. A CAD board keeps to millimetres
// whatever this says.

/** The steps offered: 0 is off. */
export const SNAP_STEPS = [0, 5, 10, 20, 50] as const;

/** The grid's step now, 0 when off. */
export const snapGrid = useLocalStorage('zyrenn.boards.snap', 0);

/**
 * An arrow's move on a grid: from a side at `at`, to the next line of it the
 * way it goes (`way` -1 or 1), or so many lines on. A side between lines
 * goes to the nearer one past it first.
 */
export const gridStep = (at: number, way: number, step: number, lines = 1) => {
    const here = at / step;
    const line =
        way > 0
            ? Math.floor(here + 1e-9) + lines
            : Math.ceil(here - 1e-9) - lines;

    return line * step - at;
};

/**
 * A box let go of after a resize, its edges on the nearest lines of the grid:
 * never smaller than one step across or down.
 */
export const onGrid = (
    box: { x: number; y: number; width: number; height: number },
    step: number,
) => {
    if (step <= 0) {
        return { ...box };
    }

    const near = (at: number) => Math.round(at / step) * step;
    const [x, y] = [near(box.x), near(box.y)];

    return {
        x,
        y,
        width: Math.max(step, near(box.x + box.width) - x),
        height: Math.max(step, near(box.y + box.height) - y),
    };
};

/** How far to move a side at `at` so it lands on the grid; 0 with no grid. */
export const toGrid = (at: number, step: number) =>
    step > 0 ? Math.round(at / step) * step - at : 0;
