import type { Ref } from 'vue';
import type { PhotoEdit } from '@/lib/photo';
import { CROP_RATIOS, flip, turn } from '@/lib/photo';

/** A photo turned a quarter or flipped: by the crop tool, and by the menus. */
export function usePhotoTurn(
    edit: Ref<PhotoEdit>,
    ratio: Ref<string>,
    settle: () => void,
) {
    const turnBy = (clockwise: boolean) => {
        edit.value = turn(edit.value, clockwise);
        // A 16:9 crop turned is a 9:16 one
        ratio.value =
            CROP_RATIOS.find((each) => each.id === ratio.value)?.inverse ??
            'free';
        settle();
    };

    const flipAcross = (across: 'x' | 'y') => {
        edit.value = flip(edit.value, across);
        settle();
    };

    return { turnBy, flipAcross };
}
