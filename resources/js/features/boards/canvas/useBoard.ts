import { computed, ref, watch } from 'vue';
import {
    isSymbol,
    nextDesignator,
    symbolOf,
    withWords,
    wordsOf,
} from '@/features/boards/circuit/symbols';
import { bumpIdsTo, hydrate, makeItem, newId } from '../model/items';
import { fittedHeight, labelHeight } from '../drawing/labels';
import { groupKeys, keepOnFrames } from '../model/layers';
import { relinked, unlinkedFrom } from '../model/links';
import { arranged, slideCopied } from '../model/slides';
import type { Across } from '../model/slides';
import type { Item, ItemKind } from '../model/items';
import { manyStickies, sampleItems } from './sampleBoard';
import { copyItem as copy, useHistory } from './useHistory';
import { useSelection } from './useSelection';

export type { BoardHistory } from './useHistory';

/**
 * The board's items, what is selected (useSelection), and undo/redo
 * (useHistory); and every change made to them.
 */
export function useBoard(initial: Item[] | null = null) {
    const items = ref<Item[]>([]);
    const selection = ref<string[]>([]);

    // Counts changes to the board, for whatever has to follow them -- saving,
    // the shared copy -- to watch instead of each walking every item on every
    // move of a drag. Two levels, the list and each item's fields, is all
    // there is to see: nothing nested is changed in place (a connector's end,
    // a stroke's points are replaced whole), and going further would walk
    // every point of every stroke.
    const revision = ref(0);

    watch(items, () => revision.value++, { deep: 2 });

    const { commit, undo, redo, canUndo, canRedo, forget, shareHistory } =
        useHistory(items, selection);

    const {
        selected,
        byId,
        select,
        toggleInSelection,
        selectionGroup,
        group,
        ungroup,
    } = useSelection(items, selection, commit);

    // ------------------------------------------------------------ mutation
    /**
     * Brings back up anything a frame has come to cover, and puts whatever was
     * just `dropped` onto a different frame on top of it (see keepOnFrames).
     * Part of the change that called for it, so no undo step of its own.
     */
    const settle = (dropped: string[] = []) => {
        const next = keepOnFrames(items.value, dropped);

        if (next !== items.value) {
            items.value = next;
        }
    };

    const add = (item: Item, { keepSelection = false } = {}) => {
        commit();
        items.value.push(item);
        settle();

        if (!keepSelection) {
            selection.value = [item.id];
        }
    };

    /** Puts several things on at once, as one step: a circuit, say. */
    const place = (placed: Item[]) => {
        if (!placed.length) {
            return;
        }

        commit();
        items.value.push(...placed);
        settle();
        selection.value = placed
            .filter((item) => item.kind !== 'arrow')
            .map((item) => item.id);
    };

    /**
     * Swaps some things for others, as one step: a circuit laid out again,
     * its old parts and wires for new ones under the same ids.
     */
    const swap = (ids: string[], placed: Item[]) => {
        commit();
        const going = new Set(ids);
        items.value = [
            ...items.value.filter((item) => !going.has(item.id)),
            ...placed,
        ];
        settle();
        selection.value = [];
    };

    /**
     * Takes things off the board, with any line left hanging off them and any
     * link to a screen among them. Answers how many links went, to say so.
     */
    const remove = (ids: string[]): number => {
        if (!ids.length) {
            return 0;
        }

        commit();
        const { items: unlinked, cleared } = unlinkedFrom(
            items.value,
            new Set(ids),
        );
        items.value = unlinked.filter(
            (item) =>
                !ids.includes(item.id) &&
                // A connector with nothing left to hang off goes too
                !(
                    item.kind === 'arrow' &&
                    ((item.from?.item && ids.includes(item.from.item)) ||
                        (item.to?.item && ids.includes(item.to.item)))
                ) &&
                // ...and a door or a window with its wall (features/floorplans)
                !ids.includes(
                    (item.plan as { wall?: string } | undefined)?.wall ?? '',
                ),
        );

        // A note kept when its slide goes belongs to no slide
        for (const item of items.value) {
            if (item.slide && ids.includes(item.slide)) {
                delete item.slide;
            }
        }

        selection.value = [];

        return cleared;
    };

    const duplicate = () => {
        if (!selected.value.length) {
            return;
        }

        commit();

        const copies = selected.value.map((item) => ({
            ...copy(item),
            id: newId(),
            // 40 keeps a part on the grid its pins are on
            x: item.x + (isSymbol(item) ? 40 : 32),
            y: item.y + (isSymbol(item) ? 40 : 32),
        }));

        // A line copied along with what it joins joins the copies
        const copyOf = new Map(
            selected.value.map((item, index) => [item.id, copies[index].id]),
        );

        for (const made of copies) {
            // A link to a screen copied too goes to that screen's copy, and
            // a note copied with its slide belongs to the slide's copy
            made.link = relinked(made, copyOf).link;
            made.slide = slideCopied(made, copyOf).slide;

            for (const end of [made.from, made.to]) {
                if (end?.item && copyOf.has(end.item)) {
                    end.item = copyOf.get(end.item)!;
                }
            }

            // Two parts cannot both be R1: the copy takes the next number
            const prefix = isSymbol(made) && symbolOf(made.symbol)?.prefix;

            if (prefix) {
                made.text = withWords(
                    nextDesignator(
                        [...items.value, ...copies.filter((c) => c !== made)],
                        prefix,
                    ),
                    wordsOf(made).value,
                );
            }
        }

        items.value.push(...copies);
        settle();
        selection.value = copies.map((copy) => copy.id);
    };

    /**
     * Move the selection through the paint order. Front and back jump the whole
     * way; forward and backward step past one neighbour at a time, which is
     * what you want when a shape is buried under two others.
     */
    const reorder = (direction: 'front' | 'back' | 'forward' | 'backward') => {
        if (!selected.value.length) {
            return;
        }

        commit();

        const moving = selected.value;
        const rest = items.value.filter(
            (item) => !selection.value.includes(item.id),
        );

        if (direction === 'front' || direction === 'back') {
            items.value =
                direction === 'front'
                    ? [...rest, ...moving]
                    : [...moving, ...rest];
            // The back of a frame is the bottom of what is on it, not under it
            settle();

            return;
        }

        const step = direction === 'forward' ? 1 : -1;
        const next = [...items.value];

        // Walk from the end when moving up, so two selected neighbours keep
        // their order instead of swapping past each other
        const order = step > 0 ? [...moving].reverse() : moving;

        // Stepping is by what the layers list shows, which is grouped by frame:
        // stepping past a shape on another frame looks like nothing happening.
        const groups = groupKeys(items.value);

        order.forEach((item) => {
            const at = next.indexOf(item);

            if (at < 0) {
                return;
            }

            const home = groups.get(item.id);
            let to = at + step;

            // Over anything on another frame, and over what is moving too
            while (
                to >= 0 &&
                to < next.length &&
                (groups.get(next[to].id) !== home ||
                    selection.value.includes(next[to].id))
            ) {
                to += step;
            }

            if (to < 0 || to >= next.length) {
                return;
            }

            next.splice(at, 1);
            next.splice(to, 0, item);
        });

        items.value = next;
        settle();
    };

    /**
     * The slides laid out in the order they are presented, each with all it
     * carries (model/slides): one step to undo -- or, `quietly`, part of the
     * change that called for it (kept arranged). Answers whether anything
     * moved.
     */
    const arrange = (
        across: Across,
        { quietly = false }: { quietly?: boolean } = {},
    ): boolean => {
        const changes = arranged(items.value, across);

        if (!changes.size) {
            return false;
        }

        if (!quietly) {
            commit();
        }

        items.value.forEach((item) => {
            const change = changes.get(item.id);

            if (change) {
                Object.assign(item, change);
            }
        });
        settle();

        return true;
    };

    /** These items made notes of a slide (a frame's id), or of none. */
    const belongTo = (ids: string[], frame: string | null) => {
        const notes = items.value.filter(
            (item) =>
                ids.includes(item.id) &&
                item.id !== frame &&
                (item.slide ?? null) !== frame,
        );

        if (!notes.length) {
            return;
        }

        commit();

        for (const item of notes) {
            if (frame) {
                item.slide = frame;
            } else {
                delete item.slide;
            }
        }
    };

    /** Drop an item straight into a place in the list. */
    const moveTo = (id: string, index: number) => {
        const from = items.value.findIndex((item) => item.id === id);

        if (from < 0 || from === index) {
            return;
        }

        commit();

        const next = [...items.value];
        const [item] = next.splice(from, 1);
        next.splice(Math.max(0, Math.min(next.length, index)), 0, item);
        items.value = next;
        settle();
    };

    const toggle = (id: string, field: 'hidden' | 'locked' | 'pdfHidden') => {
        const item = byId.value.get(id);

        if (!item) {
            return;
        }

        commit();
        item[field] = !item[field];

        // Neither can stay selected: one cannot be seen, the other touched.
        // Left out of the PDF, a frame is still there to work on.
        if (item[field] && field !== 'pdfHidden') {
            selection.value = selection.value.filter((other) => other !== id);
        }
    };

    const setText = (id: string, text: string) => {
        const item = byId.value.get(id);

        if (!item || item.text === text) {
            return;
        }

        commit();
        item.text = text;

        // A text item is only its words: it grows to hold them all
        if (item.kind === 'text') {
            item.height = Math.max(item.height, Math.ceil(labelHeight(item)));
        }

        hug(item);
    };

    // An item that hugs its words is as tall as they are, whatever changed,
    // and a sticky grows to hold them
    const hug = (item: Item) => {
        const height = fittedHeight(item);

        if (height !== item.height) {
            item.height = height;
        }
    };

    /** Apply a partial change to everything selected, as one undo step. */
    /** Changes that differ from item to item, made as one step to undo. */
    const updateEach = (changes: Map<string, Partial<Item>>) => {
        if (!changes.size) {
            return;
        }

        commit();
        items.value.forEach((item) => {
            const change = changes.get(item.id);

            if (change) {
                Object.assign(item, change);
                hug(item);
            }
        });
    };

    const updateSelected = (patch: Partial<Item>) => {
        if (!selected.value.length) {
            return;
        }

        commit();
        selected.value.forEach((item) => {
            Object.assign(item, patch);
            hug(item);
        });
    };

    const paintStroke = (colour: string) => {
        if (!selected.value.length) {
            return;
        }

        commit();
        selected.value.forEach((item) => {
            item.stroke = colour;
        });
    };

    const paint = (colour: string) => {
        if (!selected.value.length) {
            return;
        }

        commit();
        selected.value.forEach((item) => {
            // A stroke has no fill worth changing, nor has a symbol, which is
            // all line; colour that instead
            if (
                item.kind === 'arrow' ||
                item.kind === 'draw' ||
                item.kind === 'symbol'
            ) {
                item.stroke = colour;
            } else {
                item.fill = colour;
                // Its words were coloured for the fill it had: on a fill
                // picked by hand they go back to what reads best on it
                delete item.color;
            }
        });
    };

    // ------------------------------------------------------------- content
    const frames = computed(() =>
        items.value.filter((item) => item.kind === 'frame'),
    );

    const reset = () => {
        forget();
        selection.value = [];
        items.value = sampleItems();
    };

    const addMany = (count: number) => {
        commit();
        items.value.push(...manyStickies(items.value.length, count));
    };

    /** Open a board that was saved earlier. */
    const load = (saved: Item[]) => {
        forget();
        selection.value = [];
        items.value = saved.map((item) => copy(hydrate(item)));

        // Ids carry on from the highest one already used, so a new item cannot
        // take the id of one that is already on the board
        const highest = saved.reduce((top, item) => {
            const number = Number(item.id.replace(/\D/g, ''));

            return Number.isFinite(number) && number > top ? number : top;
        }, 0);

        bumpIdsTo(highest);
    };

    if (initial === null) {
        reset();
    } else {
        load(initial);
    }

    return {
        load,
        items,
        revision,
        byId,
        frames,
        selection,
        selected,
        select,
        toggleInSelection,
        selectionGroup,
        group,
        ungroup,
        add,
        place,
        swap,
        remove,
        duplicate,
        reorder,
        settle,
        arrange,
        belongTo,
        moveTo,
        toggle,
        setText,
        paint,
        paintStroke,
        updateEach,
        updateSelected,
        commit,
        undo,
        redo,
        canUndo,
        canRedo,
        shareHistory,
        reset,
        addMany,
        makeItem: (
            kind: ItemKind,
            x: number,
            y: number,
            colours?: { fill?: string; stroke?: string; symbol?: string },
        ) => makeItem(kind, x, y, colours),
    };
}
