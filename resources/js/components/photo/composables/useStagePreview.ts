import { nextTick, onBeforeUnmount, watch } from 'vue';
import type { ComputedRef, Ref } from 'vue';
import type { PhotoEdit, Size } from '@/lib/photo';
import { adjustPixels, drawMarks, drawPhoto, hidePixels } from '@/lib/photo';
import { unitFor } from '../stage';

// The photo stage's picture, drawn by the same arithmetic that makes the
// saved one -- so what is seen is what is kept. Turned and flipped only when
// that changes; light, hidden areas and marks put in again as they change.

export function useStagePreview(
    props: { image: HTMLImageElement; size: Size; comparing: boolean },
    options: {
        preview: Ref<HTMLCanvasElement | undefined>;
        edit: Ref<PhotoEdit>;
        /** The edit shown: none while comparing. */
        view: ComputedRef<PhotoEdit>;
        turned: ComputedRef<Size>;
        shown: ComputedRef<Size>;
    },
) {
    const { preview, edit, view, turned, shown } = options;

    /** The picture turned and flipped at the size shown, before light. */
    let base: ImageData | null = null;
    let frame = 0;

    const paint = () => {
        cancelAnimationFrame(frame);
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
                const { crop } = edit.value;
                hidePixels(pixels, edit.value.hidden);
                adjustPixels(pixels, edit.value, {
                    x: crop.x * base.width,
                    y: crop.y * base.height,
                    width: crop.width * base.width,
                    height: crop.height * base.height,
                });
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
        ],
        paint,
    );

    onBeforeUnmount(() => cancelAnimationFrame(frame));
}
