import { describe, expect, it } from 'vitest';
import { useSwipe } from './useSwipe';

const at = (x: number, y = 100, pointerId = 1) =>
    ({ clientX: x, clientY: y, pointerId }) as PointerEvent;

const swiping = (on = true) => {
    const went: string[] = [];
    const swipe = useSwipe({
        on: () => on,
        next: () => went.push('next'),
        back: () => went.push('back'),
    });

    return { swipe, went };
};

describe('a swipe through the show', () => {
    it('goes on to the left and back to the right', () => {
        const { swipe, went } = swiping();

        swipe.down(at(400));
        swipe.up(at(300));
        swipe.down(at(300));
        swipe.up(at(420));

        expect(went).toEqual(['next', 'back']);
        // The tap the slide hears after a swipe is the swipe's
        expect(swipe.moved()).toBe(true);
    });

    it('leaves a tap to the slide, and takes a drag up the screen for neither', () => {
        const { swipe, went } = swiping();

        swipe.down(at(400));
        swipe.up(at(404, 103));
        expect(swipe.moved()).toBe(false);

        swipe.down(at(400, 100));
        swipe.up(at(430, 300));
        expect(went).toEqual([]);
        expect(swipe.moved()).toBe(true);
    });

    it('is no swipe with two fingers, or when no show is on', () => {
        const two = swiping();

        two.swipe.down(at(400, 100, 1));
        two.swipe.down(at(500, 100, 2));
        two.swipe.up(at(200, 100, 1));
        two.swipe.up(at(300, 100, 2));
        expect(two.went).toEqual([]);

        const off = swiping(false);

        off.swipe.down(at(400));
        off.swipe.up(at(200));
        expect(off.went).toEqual([]);
    });
});
