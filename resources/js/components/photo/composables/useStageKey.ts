import { nextTick, ref, watch } from 'vue';
import type { ComputedRef, Ref } from 'vue';
import type { PhotoEdit, Rect, Size } from '@/lib/photo';
import { keyBand } from '@/lib/photo';

// The key by the photo on the stage, as it is saved: the numbers' names
// drawn by what the crop keeps, at the size it is shown -- none while
// cropping. `bandSize` is the room it takes, kept from the picture.

export function useStageKey(options: {
    edit: Ref<PhotoEdit>;
    bandSize: Ref<Size>;
    cropping: ComputedRef<boolean>;
    kept: ComputedRef<Rect>;
    shown: ComputedRef<Size>;
    /** A mark's size as shown, in screen pixels. */
    shownUnit: ComputedRef<number>;
}) {
    const { edit, bandSize, cropping, kept, shown, shownUnit } = options;
    const keyShown = ref<HTMLCanvasElement>();

    /** The key drawn by what the crop keeps, at the size it is shown; none while cropping. */
    const drawKey = () => {
        const canvas = keyShown.value;
        const dpr = window.devicePixelRatio || 1;
        const band =
            cropping.value || !canvas
                ? null
                : keyBand(
                      {
                          width: shown.value.width * kept.value.width * dpr,
                          height: shown.value.height * kept.value.height * dpr,
                      },
                      edit.value,
                      shownUnit.value * dpr,
                  );

        if (!band || !canvas) {
            // Set only when it changes: anything else shown would be worked out again
            if (bandSize.value.width || bandSize.value.height) {
                bandSize.value = { width: 0, height: 0 };
            }

            return;
        }

        canvas.width = band.width;
        canvas.height = band.height;
        canvas.getContext('2d')?.drawImage(band, 0, 0);

        // Only a real change: the picture and the key share the room
        const width = band.width / dpr;
        const height = band.height / dpr;

        if (
            Math.abs(width - bandSize.value.width) > 1 ||
            Math.abs(height - bandSize.value.height) > 1
        ) {
            bandSize.value = { width, height };
        }
    };

    // Each by its own value, so the same values again draw nothing
    watch(
        [
            () => JSON.stringify(edit.value.marks),
            () => edit.value.markKey,
            () => edit.value.markSize,
            () => edit.value.keyPlace,
            () => Math.round(shown.value.width * kept.value.width),
            () => Math.round(shown.value.height * kept.value.height),
            cropping,
        ],
        () => nextTick(drawKey),
        { immediate: true },
    );

    return { keyShown };
}
