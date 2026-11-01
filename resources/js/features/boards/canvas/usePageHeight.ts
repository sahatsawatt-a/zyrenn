import { useEventListener } from '@vueuse/core';
import { computed, onMounted, ref } from 'vue';
import type { Ref } from 'vue';

/**
 * The editor held to the space on screen below where it starts (BoardCanvas).
 *
 * The app's pages grow with their content, which would let the board run off
 * the bottom of the window: the canvas is then partly unreachable, and the
 * whole page scrolls instead of panning. Hold it to the space actually on
 * screen. The offset is taken from the document, not the viewport -- read
 * while the page happens to be scrolled, a viewport-relative top is negative
 * and makes the board taller still.
 */
export function usePageHeight(
    page: Ref<HTMLElement | null>,
    presenting: () => boolean,
) {
    const pageOffset = ref(0);

    const measurePage = () => {
        const element = page.value;

        if (element) {
            pageOffset.value = Math.round(
                element.getBoundingClientRect().top + window.scrollY,
            );
        }
    };

    onMounted(measurePage);
    useEventListener(window, 'resize', measurePage);

    // Presenting, the board is the whole screen: laid over the page even where
    // the browser won't go full screen (an iPhone)
    return computed(() =>
        presenting() ? {} : { height: `calc(100svh - ${pageOffset.value}px)` },
    );
}
