import { useLocalStorage } from '@vueuse/core';

// How wide a step's settings are beside the canvas: as they were last
// dragged, by their left edge, and kept between visits.

export const USUAL_WIDTH = 384;

export function useSettingsWidth() {
    const width = useLocalStorage('workflow.settings.width', USUAL_WIDTH);

    const bounded = (wide: number) =>
        Math.round(Math.max(320, Math.min(wide, 720, window.innerWidth - 360)));

    function startResize(event: PointerEvent) {
        const startX = event.clientX;
        const startWidth = bounded(width.value);

        const move = (moved: PointerEvent) =>
            (width.value = bounded(startWidth + startX - moved.clientX));

        const stop = () => {
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', stop);
        };

        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', stop);
    }

    return { width, bounded, startResize };
}
