import { useEventListener } from '@vueuse/core';
import type { ComputedRef, Ref } from 'vue';
import { computed, onScopeDispose, ref, watch } from 'vue';
import { holdAppUpdate } from '@/lib/appUpdates';
import { boundsOf, boundsOfAll } from '../model/geometry';
import type { Item } from '../model/items';

type Show = {
    board: {
        items: Ref<Item[]>;
        frames: ComputedRef<Item[]>;
        select: (ids: string[]) => void;
    };
    camera: {
        /** Where the camera would be to fit a box: its zoom and offset. */
        cameraFor: (
            box: { x: number; y: number; width: number; height: number },
            padding?: number,
            inset?: { bottom?: number },
        ) => { scale: number; x: number; y: number };
        /** Keep the camera to a box: no further out than it fills the room, nor off it. */
        keepTo: (
            box: { x: number; y: number; width: number; height: number } | null,
            inset?: { bottom?: number },
        ) => void;
        focus: (
            box: { x: number; y: number; width: number; height: number } | null,
            options?: {
                animate?: boolean;
                padding?: number;
                inset?: { bottom?: number };
            },
        ) => void;
    };
    /** The size of the canvas, which changes as the panels come and go. */
    width: Ref<number>;
    height: Ref<number>;
    /** What fills the screen while presenting: the board, without the app round it. */
    screen?: () => HTMLElement | null;
    /** Back to everything on the board, once the show is over. */
    overview?: (options: { animate: boolean }) => void;
    /** Room kept clear under the slide: the speaker notes, when shown. */
    below?: () => number;
};

/**
 * Playing the board's frames one screen at a time.
 *
 * Starting and stopping hides or restores the side panels, so the canvas
 * changes width a moment later; the camera is recomputed once the new size
 * lands, which also keeps the frame filling the screen if the window is
 * resized midway through.
 */
export function usePresenting({
    board,
    camera,
    width,
    height,
    screen,
    overview = ({ animate }) =>
        camera.focus(boundsOfAll(board.items.value), { animate }),
    below = () => 0,
}: Show) {
    const presenting = ref(false);
    // Zyrenn updated meanwhile: the show goes on, and the page reloads after
    onScopeDispose(holdAppUpdate(() => presenting.value));
    const frameIndex = ref(0);
    // When this showing began, for the presenter's clock
    const startedAt = ref(0);

    // The slide fills the screen, edge to edge, as a slideshow's does
    const fit = (frame: Item, animate = false) =>
        camera.focus(boundsOf(frame), {
            animate,
            padding: 0,
            inset: { bottom: below() },
        });

    const currentFrame = computed(
        () => board.frames.value[frameIndex.value] ?? null,
    );

    /**
     * Where the slide is on the screen while it is shown: where the camera
     * fits it, wherever the camera is on its way. What is round it is
     * covered, so the show is the slide alone -- not the board's other
     * slides beside it on a wide screen -- and the next one slides in under
     * it.
     */
    const slideWindow = computed(() => {
        const frame = currentFrame.value;

        if (!presenting.value || !frame || !width.value || !height.value) {
            return null;
        }

        const box = boundsOf(frame);
        const at = camera.cameraFor(box, 0, { bottom: below() });

        return {
            x: at.x + box.x * at.scale,
            y: at.y + box.y * at.scale,
            width: box.width * at.scale,
            height: box.height * at.scale,
        };
    });

    const showFrame = (index: number, animate = true) => {
        const frames = board.frames.value;

        if (!frames.length) {
            return;
        }

        frameIndex.value = Math.min(frames.length - 1, Math.max(0, index));
        fit(frames[frameIndex.value], animate);
    };

    /** The slide fitted again: the room under it has changed. */
    const refit = () => {
        if (presenting.value && currentFrame.value) {
            fit(currentFrame.value, true);
        }
    };

    // While it is shown, the slide is as far out as the camera goes: a pinch
    // or the wheel may look closer, never past its edges
    watch(
        () =>
            presenting.value && currentFrame.value
                ? { box: boundsOf(currentFrame.value), bottom: below() }
                : null,
        (on) => camera.keepTo(on?.box ?? null, { bottom: on?.bottom }),
        { flush: 'sync' },
    );

    let refitOnResize: 'all' | null = null;

    watch([width, height], () => {
        if (presenting.value) {
            const frame = currentFrame.value;

            if (frame) {
                fit(frame);
            }

            return;
        }

        if (refitOnResize === 'all') {
            refitOnResize = null;
            overview({ animate: false });
        }
    });

    const startPresenting = () => {
        if (!board.frames.value.length) {
            return;
        }

        board.select([]);
        presenting.value = true;
        startedAt.value = Date.now();
        showFrame(0);
        enterFullScreen();
    };

    // The whole screen, as a slideshow should be. A browser that won't
    // (or a frame embedded somewhere) presents inside the page instead.
    const fullScreen = ref(false);
    const enterFullScreen = () =>
        void screen?.()
            ?.requestFullscreen?.()
            .catch(() => undefined);

    // Opening a window of its own (the presenter's) takes the browser out of
    // full screen: the show goes on in the page rather than ending
    let keepUntil = 0;
    const keepShowing = () => {
        keepUntil = Date.now() + 2000;
    };

    const stopPresenting = () => {
        presenting.value = false;
        refitOnResize = 'all';
        overview({ animate: true });

        if (document.fullscreenElement) {
            void document.exitFullscreen().catch(() => undefined);
        }
    };

    // Esc leaves full screen before the page hears it: leaving it ends the
    // show, unless the show was told to keep going
    useEventListener(document, 'fullscreenchange', () => {
        fullScreen.value = !!document.fullscreenElement;

        if (
            !document.fullscreenElement &&
            presenting.value &&
            Date.now() > keepUntil
        ) {
            stopPresenting();
        }
    });

    return {
        presenting,
        frameIndex,
        currentFrame,
        slideWindow,
        showFrame,
        refit,
        startedAt,
        fullScreen,
        enterFullScreen,
        keepShowing,
        startPresenting,
        stopPresenting,
    };
}
