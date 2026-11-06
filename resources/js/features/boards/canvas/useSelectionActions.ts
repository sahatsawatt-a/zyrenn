import { ref } from 'vue';
import { toast } from 'vue-sonner';
import { aligned, spaced } from '../model/alignment';
import type { Alignment, Moves, Spacing } from '../model/alignment';
import { boundsOf, overlaps } from '../model/geometry';
import { nameOf as itemName } from '../model/items';
import type { Item } from '../model/items';
import { carriedBy, movedBy, notesOf } from '../model/slides';
import type { useBoard } from './useBoard';
import type { useCamera } from './useCamera';
import { gridStep, snapGrid } from './useSnapGrid';
import { useCad } from '@/features/cad/context';

type SelectionActions = {
    board: ReturnType<typeof useBoard>;
    camera: ReturnType<typeof useCamera>;
    /** The part of the canvas the panels leave uncovered. */
    uncovered: () => { left: number; right: number; bottom: number };
};

/**
 * What the panels do to the selection (BoardCanvas): pick it from the layers
 * and bring it into view, delete it -- asking first about a slide's notes --
 * and size or place it by number.
 */
export function useSelectionActions({
    board,
    camera,
    uncovered,
}: SelectionActions) {
    /** The frame an item's middle is on -- the topmost, where frames overlap. */
    const frameUnder = (item: Item): Item | null => {
        const box = boundsOf(item);
        const middle = {
            x: box.x + box.width / 2,
            y: box.y + box.height / 2,
            width: 1,
            height: 1,
        };

        return (
            [...board.items.value]
                .reverse()
                .find(
                    (one) =>
                        one.kind === 'frame' &&
                        !one.hidden &&
                        one.id !== item.id &&
                        overlaps(boundsOf(one), middle),
                ) ?? null
        );
    };

    // Picked from the layers, it is brought into view: the list is often the only
    // way to find something on a big board. A frame, or a thing on one, shows the
    // whole frame, as the slide is seen; anything else is shown at the size its
    // words read at. Picked on the canvas, it stays where it is
    const pickLayer = ({ id, add }: { id: string; add: boolean }) => {
        if (add) {
            board.toggleInSelection(id);
        } else {
            board.select([id]);
        }

        const item = board.byId.value.get(id);

        if (!item) {
            return;
        }

        const frame = item.kind === 'frame' ? item : frameUnder(item);

        if (frame) {
            camera.focus(boundsOf(frame), {
                animate: true,
                padding: 48,
                inset: uncovered(),
            });
        } else {
            camera.readable(boundsOf(item), { inset: uncovered() });
        }
    };

    // Slides about to go that have notes beside them: whether those go too
    const askingNotes = ref<{ notes: number; slides: string[] } | null>(null);

    const removeSelection = (withNotes?: boolean) => {
        const ids = [...board.selection.value];
        const slides = board.selected.value.filter(
            (item) => item.kind === 'frame',
        );
        const notes = slides.flatMap((slide) =>
            notesOf(board.items.value, slide.id).filter(
                (note) => !ids.includes(note.id),
            ),
        );

        if (notes.length && withNotes === undefined) {
            askingNotes.value = {
                notes: notes.length,
                slides: slides
                    .filter((slide) =>
                        notes.some((note) => note.slide === slide.id),
                    )
                    .map(itemName),
            };

            return;
        }

        const cleared = board.remove(
            withNotes ? [...ids, ...notes.map((note) => note.id)] : ids,
        );

        // A screen or a thing taken away takes with it what Play did with it --
        // going there, showing it: say how many lost something
        if (cleared) {
            toast(
                cleared === 1
                    ? 'One thing in Play used what was deleted: that part of it is gone'
                    : `${cleared} things in Play used what was deleted: those parts are gone`,
            );
        }
    };

    // Typing a number in the inspector edits the one selected item
    const resizeSelection = (change: {
        x?: number;
        y?: number;
        width?: number;
        height?: number;
        rotation?: number;
    }) => {
        const item = board.selected.value[0];

        if (!item) {
            return;
        }

        board.commit();

        // A frame moved takes along what is on it and its notes (model/slides)
        if (
            item.kind === 'frame' &&
            (change.x !== undefined || change.y !== undefined)
        ) {
            const dx = (change.x ?? item.x) - item.x;
            const dy = (change.y ?? item.y) - item.y;

            for (const other of carriedBy(board.items.value, [item.id])) {
                Object.assign(other, movedBy(other, dx, dy));
            }
        }

        if (change.x !== undefined) item.x = change.x;
        if (change.y !== undefined) item.y = change.y;
        if (change.width !== undefined) item.width = Math.max(12, change.width);
        if (change.height !== undefined)
            item.height = Math.max(12, change.height);

        // Turned about its own middle, as the handle turns it
        if (change.rotation !== undefined) {
            const halfW = item.width / 2;
            const halfH = item.height / 2;
            const from = (item.rotation * Math.PI) / 180;
            const to = (change.rotation * Math.PI) / 180;

            item.x +=
                halfW * Math.cos(from) -
                halfH * Math.sin(from) -
                (halfW * Math.cos(to) - halfH * Math.sin(to));
            item.y +=
                halfW * Math.sin(from) +
                halfH * Math.cos(from) -
                (halfW * Math.sin(to) + halfH * Math.cos(to));
            item.rotation = ((change.rotation % 360) + 360) % 360;
        }
    };

    // Each thing moved, and what a frame among them carries
    const moveItems = (moves: Moves) => {
        const byId = board.byId.value;

        for (const [id, { dx, dy }] of moves) {
            const item = byId.get(id);

            if (!item) {
                continue;
            }

            if (item.kind === 'frame') {
                for (const other of carriedBy(board.items.value, [item.id])) {
                    if (!moves.has(other.id)) {
                        Object.assign(other, movedBy(other, dx, dy));
                    }
                }
            }

            Object.assign(item, movedBy(item, dx, dy));
        }
    };

    const applyMoves = (moves: Moves) => {
        if (moves.size) {
            board.commit();
            moveItems(moves);
        }
    };

    const alignSelection = (how: Alignment) =>
        applyMoves(aligned(board.selected.value, how));

    const spaceSelection = (how: Spacing) =>
        applyMoves(spaced(board.selected.value, how));

    // A run of presses of an arrow is one thing to undo
    const NUDGES_RUN = 600;
    let lastNudge = 0;

    const cad = useCad();

    /**
     * Moved a little by the arrows; false with nothing that can move. Kept to
     * a grid (not on a CAD board), an arrow takes the selection's left or top
     * side to the next line of it, a big step (Shift) five lines on.
     */
    const nudgeSelection = (dx: number, dy: number): boolean => {
        const moving = board.selected.value.filter((item) => !item.locked);

        if (!moving.length) {
            return false;
        }

        const step = cad.value ? 0 : snapGrid.value;

        if (step > 0) {
            const boxes = moving.map(boundsOf);
            const left = Math.min(...boxes.map((box) => box.x));
            const top = Math.min(...boxes.map((box) => box.y));
            const lines = Math.max(Math.abs(dx), Math.abs(dy)) >= 10 ? 5 : 1;

            dx = dx ? gridStep(left, Math.sign(dx), step, lines) : 0;
            dy = dy ? gridStep(top, Math.sign(dy), step, lines) : 0;
        }

        const now = performance.now();

        if (now - lastNudge > NUDGES_RUN) {
            board.commit();
        }

        lastNudge = now;
        moveItems(new Map(moving.map((item) => [item.id, { dx, dy }])));

        return true;
    };

    return {
        pickLayer,
        askingNotes,
        removeSelection,
        resizeSelection,
        alignSelection,
        spaceSelection,
        nudgeSelection,
    };
}
