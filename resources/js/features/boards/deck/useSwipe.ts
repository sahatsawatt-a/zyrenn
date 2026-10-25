/** How far a finger goes across for a swipe, px. */
const SWIPE = 48;

/** How far a finger may wander and still have tapped, px. */
const SLOP = 12;

/**
 * How long after a finger comes up a phone's browser may still send the
 * mouse events it makes of the tap -- a click at the same spot, ms.
 */
const ECHO = 800;

type Point = { x: number; y: number };

/**
 * A swipe across the slide while presenting, as a phone's photos go: to the
 * left the show's next click, to the right back one. A tap is left to the
 * slide (the next click), once: the click a phone's browser makes of it
 * after is not a second one. A finger that went anywhere else did neither,
 * and two fingers are a pinch.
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
    // Where and when a finger last came up
    let lifted: (Point & { at: number }) | null = null;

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

        if (event.pointerType === 'touch') {
            lifted = { x: event.clientX, y: event.clientY, at: Date.now() };
        }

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

    /** Whether a click is the browser's echo of a tap: a mouse's, where a finger just was. */
    const echo = (event: Event | undefined) => {
        if (!event || !lifted || event.type.startsWith('touch')) {
            return false;
        }

        const { clientX, clientY, pointerType } = event as PointerEvent;

        return (
            pointerType !== 'touch' &&
            Date.now() - lifted.at < ECHO &&
            Math.hypot(clientX - lifted.x, clientY - lifted.y) <= SLOP * 2
        );
    };

    return {
        down,
        up,
        cancel,
        /** Whether the touch that just ended went somewhere: no tap, then. */
        moved: () => moved,
        echo,
    };
}
