// How the stack is grouped: a board is usually a handful of frames with a
// dozen things on each, and one flat list of forty rows says nothing about
// which frame anything belongs to.
import { boundsOf } from './geometry';
import type { Item } from './items';
import { isConnector } from './items';

export type LayerGroup = {
    /** The frame's id, or "board" for whatever no frame holds. */
    key: string;
    frame: Item | null;
    /** Top of the stack first, the way the list reads. */
    items: Item[];
    /** Its heading, when it is not a frame's: a floor plan's room or zone. */
    title?: string;
    /** What clicking its heading picks, when it is not a frame. */
    pick?: string;
    /** The group it sits in, and how deep: a room inside a zone. */
    parent?: string;
    depth?: number;
};

/** Whether the middle of an item falls inside a frame. */
export const sitsIn = (item: Item, frame: Item) => {
    const box = boundsOf(item);
    const slide = boundsOf(frame);
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;

    return (
        x >= slide.x &&
        x <= slide.x + slide.width &&
        y >= slide.y &&
        y <= slide.y + slide.height
    );
};

/**
 * Which group each item belongs to, by id.
 *
 * A connector has no box of its own -- it is wherever its ends are -- so it is
 * filed with whatever it joins rather than by where its box claims to be.
 */
export const groupKeys = (items: Item[]): Map<string, string> => {
    const frames = items.filter((item) => item.kind === 'frame');
    const keys = new Map<string, string>();

    for (const item of items) {
        if (item.kind === 'frame' || isConnector(item)) {
            continue;
        }

        // Frames can sit inside frames, and an imported diagram lands on top
        // of whatever was there: the smallest one holding it is the one it
        // belongs to
        const home = frames
            .filter((frame) => sitsIn(item, frame))
            .sort((a, b) => a.width * a.height - b.width * b.height)[0];

        keys.set(item.id, home ? home.id : 'board');
    }

    for (const item of items) {
        if (!isConnector(item)) {
            continue;
        }

        // Pinned to nothing: where its loose ends are, by the middle of them
        const loose = [item.from, item.to].filter(
            (end) => end && !end.item && end.x !== undefined,
        );
        const middle = loose.length
            ? {
                  x:
                      loose.reduce((sum, end) => sum + (end?.x ?? 0), 0) /
                      loose.length,
                  y:
                      loose.reduce((sum, end) => sum + (end?.y ?? 0), 0) /
                      loose.length,
              }
            : null;
        const holding = middle
            ? frames
                  .filter(
                      (frame) =>
                          middle.x >= frame.x &&
                          middle.x <= frame.x + frame.width &&
                          middle.y >= frame.y &&
                          middle.y <= frame.y + frame.height,
                  )
                  .sort((a, b) => a.width * a.height - b.width * b.height)[0]
            : undefined;

        keys.set(
            item.id,
            keys.get(item.from?.item ?? '') ??
                keys.get(item.to?.item ?? '') ??
                holding?.id ??
                'board',
        );
    }

    return keys;
};

/**
 * The stack with nothing painted under the frame it sits on: a frame is an
 * opaque card, and whatever falls beneath one is simply gone.
 *
 * Anything buried -- a frame drawn or dragged over it, sent to the back -- comes
 * up to just above its frame, at the bottom of what is on it. Whatever was
 * `dropped` onto a frame from somewhere else goes on top of what is there, the
 * way a thing put down on a slide lands on it. Either way the moved ones keep
 * their order among themselves, and the same list comes back if nothing moved.
 */
export const keepOnFrames = (items: Item[], dropped: string[] = []): Item[] => {
    const keys = groupKeys(items);
    const next = [...items];
    const at = (id: string) => next.findIndex((item) => item.id === id);
    // What was last put back above each frame, so the next one goes over it
    const lastLifted = new Map<string, string>();
    let moved = false;

    // Bottom of the stack first, so each lands over the one before it
    for (const item of items) {
        const home = keys.get(item.id);

        if (!home || home === 'board') {
            continue;
        }

        const onTop = dropped.includes(item.id);

        if (!onTop && at(item.id) > at(home)) {
            continue;
        }

        next.splice(at(item.id), 1);

        const to = onTop
            ? Math.max(
                  ...next.map((other, index) =>
                      other.id === home || keys.get(other.id) === home
                          ? index
                          : -1,
                  ),
              ) + 1
            : at(lastLifted.get(home) ?? home) + 1;

        next.splice(to, 0, item);

        if (!onTop) {
            lastLifted.set(home, item.id);
        }

        moved ||= next.indexOf(item) !== items.indexOf(item);
    }

    return moved ? next : items;
};

/**
 * The stack, under the frame each thing sits on, with whatever no frame holds
 * gathered at the end.
 */
export const groupItems = (items: Item[]): LayerGroup[] => {
    const frames = items.filter((item) => item.kind === 'frame');
    const keys = groupKeys(items);
    const byKey = new Map<string, Item[]>([
        ...frames.map((frame): [string, Item[]] => [frame.id, []]),
        ['board', []],
    ]);

    for (const item of items) {
        if (item.kind === 'frame') {
            continue;
        }

        byKey.get(keys.get(item.id) ?? 'board')?.push(item);
    }

    const loose = byKey.get('board') ?? [];

    const groups: LayerGroup[] = frames.map((frame) => ({
        key: frame.id,
        frame,
        // Each group runs top of the stack first, as a flat list would
        items: [...(byKey.get(frame.id) ?? [])].reverse(),
    }));

    if (loose.length || frames.length === 0) {
        groups.push({ key: 'board', frame: null, items: [...loose].reverse() });
    }

    return groups;
};
