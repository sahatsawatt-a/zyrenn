import { describe, expect, it } from 'vitest';
import { ref } from 'vue';
import { useCamera } from './useCamera';

// A phone held sideways, and a slide on it
const screen = () =>
    useCamera(() => undefined, { width: ref(844), height: ref(390) });
const slide = { x: 1000, y: 500, width: 960, height: 540 };

describe('a camera kept to a box', () => {
    it('goes no further out than the box fills the room, but closer in', () => {
        const camera = screen();
        const fits = camera.cameraFor(slide, 0);

        camera.keepTo(slide);
        camera.zoomBy(0.5, { x: 422, y: 195 });

        expect(camera.scale.value).toBeCloseTo(fits.scale);
        // Zoomed as far out as it goes, the box is in the middle
        expect(camera.position.value.x).toBeCloseTo(fits.x);
        expect(camera.position.value.y).toBeCloseTo(fits.y);

        camera.zoomBy(2, { x: 422, y: 195 });
        expect(camera.scale.value).toBeCloseTo(fits.scale * 2);
    });

    it('is not moved off the box, closer in', () => {
        const camera = screen();

        camera.keepTo(slide);
        camera.zoomBy(3, { x: 422, y: 195 });
        camera.position.value = { x: 5000, y: 5000 };

        const scale = camera.scale.value;

        // Its top left corner at the screen's, as far as it goes that way
        expect(camera.position.value.x).toBeCloseTo(-slide.x * scale);
        expect(camera.position.value.y).toBeCloseTo(-slide.y * scale);

        camera.position.value = { x: -50000, y: -50000 };
        expect(camera.position.value.x).toBeCloseTo(
            844 - (slide.x + slide.width) * scale,
        );
        expect(camera.position.value.y).toBeCloseTo(
            390 - (slide.y + slide.height) * scale,
        );
    });

    it('goes anywhere once let go', () => {
        const camera = screen();

        camera.keepTo(slide);
        camera.keepTo(null);
        camera.zoomBy(0.1, { x: 0, y: 0 });

        expect(camera.scale.value).toBeLessThan(
            camera.cameraFor(slide, 0).scale,
        );
    });
});
