import { useEventListener } from '@vueuse/core';
import type { Ref } from 'vue';
import type { Tool } from '../model/items';

/** The letter each tool answers to, as the shape library shows. */
const TOOL_KEYS: Record<string, Tool> = {
    v: 'select',
    s: 'sticky',
    t: 'text',
    e: 'math',
    r: 'rect',
    p: 'pill',
    o: 'ellipse',
    g: 'triangle',
    m: 'diamond',
    h: 'hexagon',
    k: 'star',
    b: 'cylinder',
    i: 'parallelogram',
    u: 'document',
    n: 'process',
    c: 'cloud',
    a: 'arrow',
    d: 'draw',
    x: 'eraser',
    l: 'path',
    f: 'frame',
};

type Keys = {
    board: {
        undo: () => void;
        redo: () => void;
        duplicate: () => void;
        reorder: (to: 'front' | 'back' | 'forward' | 'backward') => void;
        select: (ids: string[]) => void;
    };
    tool: Ref<Tool>;
    spaceHeld: Ref<boolean>;
    editingId: Ref<string | null>;
    stopEditing: (keep?: boolean) => void;
    presenting: Ref<boolean>;
    /** The show's next click (a slide's animations, then the next slide), and back. */
    advance: () => void;
    retreat: () => void;
    stopPresenting: () => void;
    removeSelection: () => void;
    /** Turns the selected parts a quarter turn; false when there are none. */
    turnSelection: () => boolean;
    /** Moves what is selected by the arrows; false when nothing can move. */
    nudgeSelection: (dx: number, dy: number) => boolean;
    /** Whether a tool is there to be picked: a circuit can put most away. */
    offered?: (tool: Tool) => boolean;
};

const ARROWS: Record<string, [number, number]> = {
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
    ArrowUp: [0, -1],
    ArrowDown: [0, 1],
};

/**
 * Whether a key belongs to something beside the board with keys of its own
 * (marked `data-own-keys`): it has the focus, or holds the pointer, as a
 * house walked through in 3D does.
 */
export const ownKeys = (event: KeyboardEvent): boolean => {
    const mine = '[data-own-keys]';
    const within = (node: unknown) =>
        node instanceof Element && node.closest(mine) !== null;

    return (
        within(event.target) ||
        within(document.activeElement) ||
        within(document.pointerLockElement)
    );
};

/**
 * What the keyboard does to a board: the shortcuts a drawing tool is expected
 * to have, the arrows that move a presentation along, and the space bar that
 * turns the pointer into a hand.
 */
export function useShortcuts({
    board,
    tool,
    spaceHeld,
    editingId,
    stopEditing,
    presenting,
    advance,
    retreat,
    stopPresenting,
    removeSelection,
    turnSelection,
    nudgeSelection,
    offered = () => true,
}: Keys) {
    useEventListener(window, 'keydown', (event: KeyboardEvent) => {
        // Keys pressed in something beside the board that has its own -- a
        // floor plan's house in 3D, walked with the arrows -- are its alone
        if (ownKeys(event)) {
            return;
        }

        // A key pressed in something opened over the board -- a colour's
        // swatches, a dialog, a menu -- is that thing's: Esc closes it, and
        // leaves chosen whatever it was opened for
        const over = '[role="dialog"], [role="menu"], [role="listbox"]';

        if (
            (event.target instanceof Element && event.target.closest(over)) ||
            // Esc with one of them open closes it, wherever the focus went.
            // (Open: one still fading out after it was closed is no longer
            // in the way, and the next Esc is the board's)
            (event.key === 'Escape' &&
                document.querySelector(`:is(${over})[data-state="open"]`))
        ) {
            return;
        }

        // In something that takes letters. A slider or a switch just used
        // still has the focus, and is not being typed into: Esc after one
        // lets go of the selection like anywhere else
        const focused = document.activeElement;
        const typing =
            editingId.value !== null ||
            (focused instanceof HTMLInputElement &&
                !['range', 'checkbox', 'radio', 'button'].includes(
                    focused.type,
                )) ||
            focused instanceof HTMLTextAreaElement;

        // Presenting, Space is the next click, as in any slideshow
        if (event.code === 'Space' && !typing && !presenting.value) {
            spaceHeld.value = true;
            event.preventDefault();
        }

        if (presenting.value) {
            if (
                ['ArrowRight', 'ArrowDown', 'PageDown'].includes(event.key) ||
                (event.code === 'Space' && !typing)
            ) {
                event.preventDefault();
                advance();
            }
            if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(event.key)) {
                event.preventDefault();
                retreat();
            }
            if (event.key === 'Escape') {
                stopPresenting();
            }

            return;
        }

        if (typing) {
            if (event.key === 'Escape') {
                stopEditing(false);
            }

            return;
        }

        const meta = event.ctrlKey || event.metaKey;

        // The arrows move what is selected: one pixel, or ten with Shift. A
        // slider or a list holding the focus keeps them for itself
        const nudge = ARROWS[event.key];

        if (
            nudge &&
            !meta &&
            !(
                focused instanceof Element &&
                focused.closest(
                    'input, select, [role="slider"], [role="tab"], [role="radio"]',
                )
            )
        ) {
            const by = event.shiftKey ? 10 : 1;

            if (nudgeSelection(nudge[0] * by, nudge[1] * by)) {
                event.preventDefault();
            }

            return;
        }

        if (meta && event.key.toLowerCase() === 'z') {
            event.preventDefault();
            if (event.shiftKey) {
                board.redo();
            } else {
                board.undo();
            }

            return;
        }

        if (meta && (event.key === ']' || event.key === '[')) {
            event.preventDefault();
            board.reorder(
                event.key === ']'
                    ? event.shiftKey
                        ? 'front'
                        : 'forward'
                    : event.shiftKey
                      ? 'back'
                      : 'backward',
            );

            return;
        }

        if (meta && event.key.toLowerCase() === 'd') {
            event.preventDefault();
            board.duplicate();

            return;
        }

        if (event.key === 'Delete' || event.key === 'Backspace') {
            event.preventDefault();
            removeSelection();

            return;
        }

        if (event.key === 'Escape') {
            board.select([]);
            tool.value = 'select';
        }

        // R turns a part, as it does in every schematic editor; with none
        // selected it is the rectangle it always was
        if (event.key.toLowerCase() === 'r' && !meta && turnSelection()) {
            return;
        }

        const next = TOOL_KEYS[event.key.toLowerCase()];

        if (next && !meta && offered(next)) {
            tool.value = next;
        }
    });

    useEventListener(window, 'keyup', (event: KeyboardEvent) => {
        if (event.code === 'Space') {
            spaceHeld.value = false;
        }
    });
}
