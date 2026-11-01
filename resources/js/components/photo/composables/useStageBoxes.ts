import { ref, watch } from 'vue';
import type { ComputedRef, Ref } from 'vue';
import type { Handle, PhotoEdit, Rect, Shape, Size } from '@/lib/photo';
import { dragCrop } from '@/lib/photo';
import { arrowStep, isArrow, isDelete } from '../stage';

// The boxes on the photo stage -- the crop box, and an area hidden -- each
// moved by dragging it or a handle, or by the arrow keys. The chosen hidden
// area can be reshaped, or taken away with its button or Delete.

/** What is being moved: the crop box, or a hidden area by its place. */
type Target = 'crop' | number;

export function useStageBoxes(options: {
    edit: Ref<PhotoEdit>;
    /** The ratio the crop is held to, in fractions of the picture. */
    ratio: () => number | null;
    shown: ComputedRef<Size>;
    markChosen: Ref<number | null>;
    /** A drag, or a run of arrow keys, has come to rest. */
    settle: () => void;
}) {
    const { edit, shown, markChosen, settle } = options;

    /** The hidden area chosen, to move with the keys or take away. */
    const chosen = ref<number | null>(null);

    // One just added is the one chosen; one gone is chosen no longer
    watch(
        () => edit.value.hidden.length,
        (now, before) => {
            if (now > before) {
                chosen.value = now - 1;
            } else if (chosen.value !== null && chosen.value >= now) {
                chosen.value = null;
            }
        },
    );

    const rectOf = (target: Target): Rect =>
        target === 'crop' ? edit.value.crop : edit.value.hidden[target];

    const place = (target: Target, rect: Rect) => {
        edit.value =
            target === 'crop'
                ? { ...edit.value, crop: rect }
                : {
                      ...edit.value,
                      hidden: edit.value.hidden.map((area, index) =>
                          index === target ? { ...area, ...rect } : area,
                      ),
                  };
    };

    let dragging: {
        target: Target;
        handle: Handle;
        x: number;
        y: number;
        rect: Rect;
    } | null = null;

    const grab = (target: Target, handle: Handle, event: PointerEvent) => {
        (event.currentTarget as Element).setPointerCapture(event.pointerId);
        chosen.value = target === 'crop' ? null : target;
        markChosen.value = null;
        dragging = {
            target,
            handle,
            x: event.clientX,
            y: event.clientY,
            rect: rectOf(target),
        };
    };

    const drag = (event: PointerEvent) => {
        if (!dragging) {
            return;
        }

        place(
            dragging.target,
            dragCrop(
                dragging.rect,
                dragging.handle,
                (event.clientX - dragging.x) / shown.value.width,
                (event.clientY - dragging.y) / shown.value.height,
                dragging.target === 'crop' ? options.ratio() : null,
            ),
        );
    };

    const drop = () => {
        if (dragging) {
            dragging = null;
            settle();
        }
    };

    const remove = (index: number) => {
        edit.value = {
            ...edit.value,
            hidden: edit.value.hidden.filter((_, each) => each !== index),
        };
        chosen.value = null;
        settle();
    };

    /**
     * An arrow key moves the box a pixel as shown; with Shift, ten. Delete takes
     * a hidden area away.
     */
    const nudge = (target: Target, event: KeyboardEvent) => {
        if (target !== 'crop' && isDelete(event)) {
            event.preventDefault();
            remove(target);

            return;
        }

        const step = arrowStep(event);

        if (!step) {
            return;
        }

        place(
            target,
            dragCrop(
                rectOf(target),
                'move',
                step[0] / shown.value.width,
                step[1] / shown.value.height,
            ),
        );
    };

    /** A run of arrow keys has come to rest. */
    const rest = (event: KeyboardEvent) => {
        if (isArrow(event)) {
            settle();
        }
    };

    const reshape = (index: number, shape: Shape) => {
        edit.value = {
            ...edit.value,
            hidden: edit.value.hidden.map((area, each) =>
                each === index ? { ...area, shape } : area,
            ),
        };
        settle();
    };

    return { chosen, grab, drag, drop, remove, nudge, rest, reshape };
}
