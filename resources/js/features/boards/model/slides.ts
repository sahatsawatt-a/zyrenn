// Slides and what goes with them. A frame carries what sits on it (the same
// rule the layers list goes by, groupKeys) and the notes that belong to it:
// any item can name a frame as its slide (`slide`), wherever it sits -- a
// sticky beside a slide with what to say over it. Off its slide, such a note
// is the board's alone: not shown while presenting, nor on the slide's page
// of a PDF. Arranging lays the frames out in the order they are presented,
// each with all it carries.
import { boundsOf, boundsOfAll } from './geometry';
import type { Item } from './items';
import { isConnector } from './items';
import { groupKeys, sitsIn } from './layers';

/** How a board's slides are laid out: one row, or so many to a row. */
export type Across = 'row' | 1 | 2 | 3 | 4 | 5 | 6;

export const ACROSS_CHOICES: { value: Across; label: string }[] = [
    { value: 'row', label: 'In a row' },
    { value: 2, label: '2 to a row' },
    { value: 3, label: '3 to a row' },
    { value: 4, label: '4 to a row' },
    { value: 5, label: '5 to a row' },
    { value: 6, label: '6 to a row' },
    { value: 1, label: 'In a column' },
];

export const isAcross = (value: unknown): value is Across =>
    value === 'row' ||
    (typeof value === 'number' &&
        Number.isInteger(value) &&
        value >= 1 &&
        value <= 6);

// Room between slides laid out: across, and down (a frame's title is
// written above it)
export const GAP_ACROSS = 120;
export const GAP_DOWN = 160;

/** The frame each frame sits on -- frames can sit inside frames -- by id. */
const parentFrames = (items: Item[]): Map<string, string> => {
    const frames = items.filter((item) => item.kind === 'frame');
    const parents = new Map<string, string>();

    for (const frame of frames) {
        const area = frame.width * frame.height;
        const parent = frames
            .filter(
                (other) =>
                    other.id !== frame.id &&
                    other.width * other.height > area &&
                    sitsIn(frame, other),
            )
            .sort((a, b) => a.width * a.height - b.width * b.height)[0];

        if (parent) {
            parents.set(frame.id, parent.id);
        }
    }

    return parents;
};

/** The frames that sit on no other: the slides, in the order presented. */
export const slidesOf = (items: Item[]): Item[] => {
    const parents = parentFrames(items);

    return items.filter(
        (item) => item.kind === 'frame' && !parents.has(item.id),
    );
};

/** The notes that belong to a frame, wherever they are. */
export const notesOf = (items: Item[], frame: string): Item[] =>
    items.filter((item) => item.slide === frame && item.id !== frame);

/**
 * What moves with these frames: what sits on them, the frames inside them
 * and what is on those, and the notes that belong to any of them. The
 * frames themselves are not in it. Locked things stay where they are,
 * unless `locked` says to take them too.
 */
export const carriedBy = (
    items: Item[],
    frames: string[],
    { locked = false }: { locked?: boolean } = {},
): Item[] => {
    const parents = parentFrames(items);
    const holding = new Set(frames);

    // Frames inside a carried frame are carried, and so on down
    let grew = true;

    while (grew) {
        grew = false;

        parents.forEach((parent, child) => {
            if (holding.has(parent) && !holding.has(child)) {
                holding.add(child);
                grew = true;
            }
        });
    }

    const homes = groupKeys(items);
    const own = new Set(frames);

    return items.filter(
        (item) =>
            !own.has(item.id) &&
            (locked || !item.locked) &&
            (holding.has(item.id) ||
                holding.has(homes.get(item.id) ?? '') ||
                (!!item.slide && holding.has(item.slide))),
    );
};

/**
 * The ids of notes sitting off the slide they belong to: shown on the
 * board, but not while presenting it.
 */
export const offSlide = (items: Item[]): Set<string> => {
    const frames = new Map(
        items
            .filter((item) => item.kind === 'frame')
            .map((item) => [item.id, item]),
    );

    return new Set(
        items
            .filter((item) => {
                const frame = item.slide ? frames.get(item.slide) : undefined;

                return !!frame && !sitsIn(item, frame);
            })
            .map((item) => item.id),
    );
};

/**
 * An item moved by so much: a box by its corner, a connector by its loose
 * ends (one pinned to something goes wherever that does).
 */
export const movedBy = (item: Item, dx: number, dy: number): Partial<Item> => {
    if (isConnector(item)) {
        const end = (point: Item['from']) =>
            point && !point.item
                ? { ...point, x: point.x + dx, y: point.y + dy }
                : point;

        return { from: end(item.from), to: end(item.to) };
    }

    return { x: item.x + dx, y: item.y + dy };
};

/**
 * The slides laid out in the order they are presented, evenly spaced, as
 * one row or so many to a row, starting where the first one is now: each
 * frame moved with everything it carries, locked or not, its notes kept
 * beside it. Only where things are changes -- never the order, nor what is
 * on a slide. Answers the changes by item id; none when all is in place.
 */
export const arranged = (
    items: Item[],
    across: Across,
): Map<string, Partial<Item>> => {
    const slides = slidesOf(items);
    const changes = new Map<string, Partial<Item>>();

    if (!slides.length) {
        return changes;
    }

    const perRow = across === 'row' ? slides.length : across;

    // Each slide's room: the frame and the notes beside it
    const rooms = slides.map((frame) => {
        const carried = carriedBy(items, [frame.id], { locked: true });
        const box = boundsOfAll([
            frame,
            ...carried.filter(
                (item) => item.slide === frame.id && !isConnector(item),
            ),
        ])!;

        return { frame, carried, box };
    });

    const width = Math.max(...rooms.map((room) => room.box.width));
    const start = rooms[0].box;
    let top = start.y;

    for (let first = 0; first < rooms.length; first += perRow) {
        const row = rooms.slice(first, first + perRow);

        row.forEach((room, column) => {
            const dx = Math.round(
                start.x + column * (width + GAP_ACROSS) - room.box.x,
            );
            const dy = Math.round(top - room.box.y);

            if (!dx && !dy) {
                return;
            }

            for (const item of [room.frame, ...room.carried]) {
                changes.set(item.id, movedBy(item, dx, dy));
            }
        });

        top += Math.max(...row.map((room) => room.box.height)) + GAP_DOWN;
    }

    return changes;
};

/** A note's slide, carried over to the copy of that slide when it has one. */
export const slideCopied = <T extends { slide?: string }>(
    item: T,
    copyOf: Map<string, string>,
): T =>
    item.slide && copyOf.has(item.slide)
        ? { ...item, slide: copyOf.get(item.slide)! }
        : item;

/** The frame a board point is on, the topmost where frames overlap. */
export const frameAt = (
    items: Item[],
    point: { x: number; y: number },
): Item | null => {
    for (let index = items.length - 1; index >= 0; index--) {
        const item = items[index];
        const box = boundsOf(item);

        if (
            item.kind === 'frame' &&
            !item.hidden &&
            point.x >= box.x &&
            point.x <= box.x + box.width &&
            point.y >= box.y &&
            point.y <= box.y + box.height
        ) {
            return item;
        }
    }

    return null;
};
