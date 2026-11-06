import { nextTick, onBeforeUnmount, watch } from 'vue';
import type { ComputedRef, Ref } from 'vue';
import type { PhotoEdit, Size } from '@/lib/photo';
import type { Histogram } from '@/lib/photo';
import {
    adjustPixels,
    drawMarks,
    drawPhoto,
    hidePixels,
    histogramOf,
    ROUNDING,
    saveScale,
} from '@/lib/photo';
import { unitFor } from '../stage';

// The photo stage's picture, drawn by the same arithmetic that makes the
// saved one -- so what is seen is what is kept. Turned and flipped only when
// that changes; light, hidden areas and marks put in again as they change.
// An expert's noise reduction and sharpening are the slow part, so while
// things move they wait, and come in when things have rested a moment.

export function useStagePreview(
    props: {
        image: HTMLImageElement;
        size: Size;
        comparing: boolean;
        mime?: string | null;
        /** Someone is looking at the histogram: only then is it counted. */
        measure?: boolean;
    },
    options: {
        preview: Ref<HTMLCanvasElement | undefined>;
        edit: Ref<PhotoEdit>;
        /** The edit shown: none while comparing. */
        view: ComputedRef<PhotoEdit>;
        turned: ComputedRef<Size>;
        shown: ComputedRef<Size>;
        /** The pixels counted, as the picture is now. */
        measured: (histogram: Histogram) => void;
    },
) {
    const { preview, edit, view, turned, shown, measured } = options;

    /** The picture turned and flipped at the size shown, before light. */
    let base: ImageData | null = null;
    let frame = 0;
    let rest: ReturnType<typeof setTimeout> | undefined;

    /** How long things stay still before the slow part is run. */
    const REST = 200;

    const paint = (rested = false) => {
        cancelAnimationFrame(frame);
        clearTimeout(rest);
        frame = requestAnimationFrame(() => {
            if (!base || !preview.value) {
                return;
            }

            const pixels = new ImageData(
                new Uint8ClampedArray(base.data),
                base.width,
                base.height,
            );

            if (!props.comparing) {
                const { crop, expert, shape } = edit.value;
                const cropped = {
                    x: crop.x * base.width,
                    y: crop.y * base.height,
                    width: crop.width * base.width,
                    height: crop.height * base.height,
                };
                const slow = !!(expert?.noise || expert?.sharpen);

                hidePixels(pixels, edit.value.hidden);
                adjustPixels(pixels, edit.value, cropped, {
                    // These pixels to one of the saved picture's
                    scale:
                        base.width /
                        turned.value.width /
                        saveScale(props.size, edit.value, props.mime),
                    quick: slow && !rested,
                });

                if (props.measure) {
                    measured(histogramOf(pixels, cropped, shape, ROUNDING));
                }

                if (slow && !rested) {
                    rest = setTimeout(() => paint(true), REST);
                }
            }

            preview.value.width = base.width;
            preview.value.height = base.height;
            const context = preview.value.getContext('2d');
            context?.putImageData(pixels, 0, 0);

            // As big against the crop as they are drawn on what is saved
            if (context && !props.comparing) {
                drawMarks(
                    context,
                    edit.value.marks,
                    { x: 0, y: 0, width: base.width, height: base.height },
                    unitFor(edit.value, base),
                );
            }
        });
    };

    // Drawn afresh only when it turns, flips or is shown at another size
    const rebuild = async () => {
        await nextTick();

        if (shown.value.width < 2) {
            return;
        }

        const scale = Math.min(
            1,
            (shown.value.width * window.devicePixelRatio) / turned.value.width,
        );
        const drawn = drawPhoto(props.image, props.size, view.value, {
            scale,
            whole: true,
        });
        base = drawn
            .getContext('2d')!
            .getImageData(0, 0, drawn.width, drawn.height);
        paint();
    };

    watch(
        () => [
            props.image,
            view.value.rotate,
            view.value.flipX,
            view.value.flipY,
            view.value.angle,
            Math.round(shown.value.width),
        ],
        rebuild,
        { immediate: true },
    );

    // Light is put into the pixels again as it changes; the vignette follows the crop
    watch(
        () => [
            props.comparing,
            edit.value.brightness,
            edit.value.contrast,
            edit.value.saturation,
            edit.value.warmth,
            edit.value.vignette,
            edit.value.vignette ? JSON.stringify(edit.value.crop) : '',
            JSON.stringify(edit.value.hidden),
            JSON.stringify(edit.value.marks),
            edit.value.markSize,
            edit.value.marks.length ? JSON.stringify(edit.value.crop) : '',
            // Sharpening's reach follows the size saved at; the histogram the crop
            edit.value.expert ? JSON.stringify(edit.value.expert) : '',
            edit.value.expert?.sharpen || edit.value.expert?.noise
                ? edit.value.maxSide
                : 0,
            props.measure,
            props.measure
                ? JSON.stringify(edit.value.crop) + edit.value.shape
                : '',
        ],
        () => paint(),
    );

    onBeforeUnmount(() => {
        cancelAnimationFrame(frame);
        clearTimeout(rest);
    });
}
