import { useDebounceFn } from '@vueuse/core';
import { onMounted, watch } from 'vue';
import type { Ref } from 'vue';
import type { useCamera } from './useCamera';

/**
 * The board opened on everything there is (BoardCanvas): as soon as the
 * canvas has a size, and again once the page has finished laying itself out
 * -- its size settles over a few frames, and can even read nothing for one of
 * them -- unless the camera has been moved in between.
 */
export function useFitOnOpen({
    width,
    height,
    camera,
    fitAll,
}: {
    width: Ref<number>;
    height: Ref<number>;
    camera: ReturnType<typeof useCamera>;
    fitAll: () => void;
}) {
    onMounted(() => {
        let fittedTo = '';
        const cameraNow = () =>
            `${camera.position.value.x},${camera.position.value.y},${camera.scale.value}`;
        const fitAgain = useDebounceFn(() => {
            stopWaiting();

            if (width.value && cameraNow() === fittedTo) {
                fitAll();
            }
        }, 150);
        const stopWaiting = watch(
            [width, height],
            ([across, down]) => {
                if (!across || !down) {
                    return;
                }

                if (!fittedTo) {
                    fitAll();
                    fittedTo = cameraNow();
                }

                void fitAgain();
            },
            { immediate: true },
        );
    });
}
