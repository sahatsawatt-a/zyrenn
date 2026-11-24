import { onBeforeUnmount, ref } from 'vue';
import type { ComputedRef, Ref } from 'vue';
import { SKIP } from './playback';

// A press on the video player's picture: a click plays or pauses and a double
// click goes full screen; on a touch screen a tap brings the controls up
// first, and a double tap on a side skips, said where it was tapped (burst).

export function useVideoTaps(player: {
    root: Ref<HTMLDivElement | null>;
    shown: ComputedRef<boolean>;
    toggle: () => unknown;
    skip: (by: number) => void;
    wake: () => void;
    toggleFull: () => Promise<void>;
}) {
    const { root, shown, toggle, skip, wake, toggleFull } = player;

    const burst = ref<{ side: 'back' | 'on'; key: number } | null>(null);
    let lastTap = 0;
    // What last pressed the picture: a double click carries no pointer type,
    // and a finger's double tap -- a skip -- is sent as one too
    let lastPointer = 'mouse';
    let tapTimer: ReturnType<typeof setTimeout> | undefined;

    function onPictureUp(event: PointerEvent) {
        root.value?.focus({ preventScroll: true });
        lastPointer = event.pointerType;

        if (event.pointerType !== 'touch') {
            clearTimeout(tapTimer);
            tapTimer = setTimeout(toggle, 220);

            return;
        }

        const at = Date.now();
        const box = root.value!.getBoundingClientRect();
        const x = (event.clientX - box.left) / box.width;

        if (at - lastTap < 300 && (x < 0.35 || x > 0.65)) {
            clearTimeout(tapTimer);
            const side = x < 0.35 ? 'back' : 'on';
            skip(side === 'back' ? -SKIP : SKIP);
            burst.value = { side, key: at };
            setTimeout(() => {
                if (burst.value?.key === at) burst.value = null;
            }, 600);
            lastTap = 0;

            return;
        }

        lastTap = at;
        clearTimeout(tapTimer);
        tapTimer = setTimeout(() => {
            if (!shown.value) {
                wake();
            } else {
                toggle();
                wake();
            }
        }, 300);
    }

    function onPictureDouble() {
        if (lastPointer === 'touch') return;

        clearTimeout(tapTimer);
        void toggleFull();
    }

    onBeforeUnmount(() => clearTimeout(tapTimer));

    return { burst, onPictureUp, onPictureDouble };
}
