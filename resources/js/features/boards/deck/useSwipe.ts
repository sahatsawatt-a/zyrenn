/** How far a finger goes across for a swipe, px. */
const SWIPE = 48;

/** How far a finger may wander and still have tapped, px. */
const SLOP = 12;

type Point = { x: number; y: number };

/**
 * A swipe across the slide while presenting, as a phone's photos go: to the
 * left the show's next click, to the right back one. A tap is left to the
 * slide (the next click); a finger that went anywhere else did neither, and
 * two fingers are a pinch.
 */
export function useSwipe({
    on,
    next,
    back,
}: {
    on: () => boolean;
    next: () => void;
    back: () => void;
}) {
    const fingers = new Map<number, Point>();
    let start: (Point & { id: number }) | null = null;
    // Whether the touch that just ended was a swipe or a drag: the tap the
    // slide hears after it is then not a click
    let moved = false;

    const down = (event: PointerEvent) => {
        fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
        moved = fingers.size > 1;
        start =
            fingers.size === 1 && on()
                ? { x: event.clientX, y: event.clientY, id: event.pointerId }
                : null;
    };

    const up = (event: PointerEvent) => {
        fingers.delete(event.pointerId);

        if (!start || event.pointerId !== start.id) {
            return;
        }

        const dx = event.clientX - start.x;
        const dy = event.clientY - start.y;

        start = null;
        moved = Math.hypot(dx, dy) > SLOP;

        if (Math.abs(dx) >= SWIPE && Math.abs(dx) > Math.abs(dy) * 1.5) {
            if (dx < 0) {
                next();
            } else {
                back();
            }
        }
    };

    const cancel = (event: PointerEvent) => {
        fingers.delete(event.pointerId);
        start = null;
    };

    return {
        down,
        up,
        cancel,
        /** Whether the touch that just ended went somewhere: no tap, then. */
        moved: () => moved,
    };
}
