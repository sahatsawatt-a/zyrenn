import { watch } from 'vue';
import type { ComputedRef, Ref } from 'vue';
import type { Mark, PhotoEdit, Point, Size } from '@/lib/photo';
import { labelWidth } from '@/lib/photo';
import { arrowStep, isDelete } from '../stage';

// The marks on the photo stage: a handle over each, drawn into the picture
// as they are saved, to drag it -- and the dot it points at by its own --
// move it with the arrow keys, or take it away.

export function useStageMarks(options: {
    edit: Ref<PhotoEdit>;
    shown: ComputedRef<Size>;
    /** A mark's size as shown, in screen pixels. */
    shownUnit: ComputedRef<number>;
    markChosen: Ref<number | null>;
    /** The hidden area chosen, let go when a mark is grabbed. */
    chosen: Ref<number | null>;
    /** A drag has come to rest. */
    settle: () => void;
}) {
    const { edit, shown, shownUnit, markChosen, chosen, settle } = options;

    // One just added is the one chosen; one gone is chosen no longer
    watch(
        () => edit.value.marks.length,
        (now, before) => {
            if (now > before) {
                markChosen.value = now - 1;
            } else if (markChosen.value !== null && markChosen.value >= now) {
                markChosen.value = null;
            }
        },
    );

    let measurer: CanvasRenderingContext2D | null = null;

    /** The box a mark's handle covers, in screen pixels about its place. */
    const handleSize = (mark: Mark) => {
        const unit = shownUnit.value;

        if (mark.kind === 'label') {
            measurer ??= document.createElement('canvas').getContext('2d');

            return {
                width: measurer
                    ? labelWidth(measurer, mark.text, unit)
                    : unit * 4,
                height: unit * 1.9,
            };
        }

        const across =
            mark.kind === 'number' ? unit * 2.2 : Math.max(18, unit * 1.4);

        return { width: across, height: across };
    };

    let markDrag: {
        index: number;
        end: 'from' | 'to';
        x: number;
        y: number;
        at: Point;
    } | null = null;

    const grabMark = (
        index: number,
        end: 'from' | 'to',
        event: PointerEvent,
    ) => {
        (event.currentTarget as Element).setPointerCapture(event.pointerId);
        markChosen.value = index;
        chosen.value = null;
        const mark = edit.value.marks[index];
        markDrag = {
            index,
            end,
            x: event.clientX,
            y: event.clientY,
            at: end === 'to' && mark.to ? mark.to : { x: mark.x, y: mark.y },
        };
    };

    const clampPoint = (point: Point): Point => ({
        x: Math.min(1, Math.max(0, point.x)),
        y: Math.min(1, Math.max(0, point.y)),
    });

    const moveMark = (index: number, end: 'from' | 'to', point: Point) => {
        edit.value = {
            ...edit.value,
            marks: edit.value.marks.map((mark, each) =>
                each !== index
                    ? mark
                    : end === 'to'
                      ? { ...mark, to: clampPoint(point) }
                      : { ...mark, ...clampPoint(point) },
            ),
        };
    };

    const dragMark = (event: PointerEvent) => {
        if (!markDrag) {
            return;
        }

        moveMark(markDrag.index, markDrag.end, {
            x: markDrag.at.x + (event.clientX - markDrag.x) / shown.value.width,
            y:
                markDrag.at.y +
                (event.clientY - markDrag.y) / shown.value.height,
        });
    };

    const dropMark = () => {
        if (markDrag) {
            markDrag = null;
            settle();
        }
    };

    const removeMark = (index: number) => {
        edit.value = {
            ...edit.value,
            marks: edit.value.marks.filter((_, each) => each !== index),
        };
        markChosen.value = null;
        settle();
    };

    /** Arrow keys move a mark a pixel as shown (ten with Shift); Delete takes it away. */
    const nudgeMark = (
        index: number,
        end: 'from' | 'to',
        event: KeyboardEvent,
    ) => {
        if (isDelete(event)) {
            event.preventDefault();
            removeMark(index);

            return;
        }

        const step = arrowStep(event);

        if (!step) {
            return;
        }

        const mark = edit.value.marks[index];
        const at = end === 'to' && mark.to ? mark.to : mark;
        moveMark(index, end, {
            x: at.x + step[0] / shown.value.width,
            y: at.y + step[1] / shown.value.height,
        });
    };

    return { handleSize, grabMark, dragMark, dropMark, removeMark, nudgeMark };
}
