import { computed } from 'vue';
import type { CadSettings } from '@/features/cad/context';
import { UNITS_PER_MM } from '@/features/cad/context';
import type { useCamera } from './useCamera';

/**
 * The grid behind the board (BoardCanvas), as a style for the element under
 * the stage.
 *
 * A dot grid that tracks the camera costs nothing as a CSS background, and
 * avoids drawing thousands of Konva circles that are never interacted with.
 */
export function useGrid({
    camera,
    cad,
    presenting,
}: {
    camera: ReturnType<typeof useCamera>;
    cad: () => CadSettings | null;
    presenting: () => boolean;
}) {
    return computed(() => {
        // A CAD board: a line every 10 mm, and a dot every millimetre close up
        if (cad()) {
            const ten = 10 * UNITS_PER_MM * camera.scale.value;
            const one = ten / 10;
            const line = 'color-mix(in oklab, var(--border) 70%, transparent)';
            const at = `${camera.position.value.x}px ${camera.position.value.y}px`;

            return {
                backgroundImage: [
                    `linear-gradient(to right, ${line} 1px, transparent 1px)`,
                    `linear-gradient(to bottom, ${line} 1px, transparent 1px)`,
                    ...(one >= 6
                        ? [
                              'radial-gradient(circle, var(--border) 1px, transparent 1px)',
                          ]
                        : []),
                ].join(', '),
                backgroundSize: [
                    `${ten}px ${ten}px`,
                    `${ten}px ${ten}px`,
                    ...(one >= 6 ? [`${one}px ${one}px`] : []),
                ].join(', '),
                backgroundPosition: [at, at, ...(one >= 6 ? [at] : [])].join(
                    ', ',
                ),
                opacity: presenting() ? 0 : 1,
            };
        }

        const step = 40 * camera.scale.value;

        return {
            backgroundImage:
                'radial-gradient(circle, var(--border) 1px, transparent 1px)',
            backgroundSize: `${step}px ${step}px`,
            backgroundPosition: `${camera.position.value.x}px ${camera.position.value.y}px`,
            opacity: presenting() ? 0 : 1,
        };
    });
}
