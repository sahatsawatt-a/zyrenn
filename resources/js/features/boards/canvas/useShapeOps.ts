// What a drawing tool does to shapes (#210): words and shapes turned into
// paths that the pen can edit, and chosen shapes merged, cut out, kept
// where they overlap, or left out where they do -- each one step, undone in
// one. Shapes come from their own geometry (model/outlines); words from
// what the canvas draws, letter by letter, read from their font files
// (drawing/wordOutlines). The geometry of merging and cutting is paper.js's,
// fetched the first time it is wanted.
import type Konva from 'konva';
import { ref } from 'vue';
import { toast } from 'vue-sonner';
import { wordsOfNode } from '../drawing/exportSvg';
import { wordsFade } from '../drawing/paint';
import type { Item, ItemKind } from '../model/items';
import { INK, isConnector } from '../model/items';
import {
    fadeSlice,
    itemOutline,
    outlinable,
    piecesOf,
    splittable,
    worded,
} from '../model/outlines';
import type { Matrix, Segment } from '../pen/pathData';
import {
    normalisePath,
    parsePath,
    pathBounds,
    pathString,
    transformPath,
} from '../pen/pathData';

import type { ShapeOp } from '../model/outlines';

export type { ShapeOp };

type Board = {
    items: { value: Item[] };
    selected: { value: Item[] };
    select: (ids: string[]) => void;
    swap: (ids: string[], placed: Item[]) => void;
    makeItem: (kind: ItemKind, x: number, y: number) => Item;
};

/** What the look of a shape made from words starts from: plain, no label. */
const NO_LABEL: Partial<Item> = {
    text: '',
    rich: false,
    curve: 0,
    italic: false,
    colorStops: [],
    colorTo: '',
};

export function useShapeOps({
    board,
    stage,
}: {
    board: Board;
    stage: () => Konva.Stage | null | undefined;
}) {
    const working = ref(false);

    /** The item's words as outlines on the board, and the colour they were. */
    const wordsOf = async (
        item: Item,
    ): Promise<{ segments: Segment[]; fill: string | null } | null> => {
        const on = stage();
        const node = on?.findOne(`#${item.id}`);

        if (!on || !node) {
            return null;
        }

        const { d, fill } = await wordsOfNode(on, node);
        // From the stage's pixels back to the board, past the camera
        const back = on.getAbsoluteTransform().copy().invert().getMatrix();
        const segments = d.flatMap((one) =>
            transformPath(parsePath(one), back as Matrix),
        );

        return segments.length ? { segments, fill } : null;
    };

    /** A path item at what `segments` cover, looking as `look` says. */
    const pathItem = (segments: Segment[], look: Partial<Item>): Item => {
        const { d, box } = normalisePath(segments);
        const item = board.makeItem('path', box.x, box.y);

        Object.assign(item, look, {
            id: item.id,
            kind: 'path',
            d,
            x: box.x,
            y: box.y,
            width: Math.max(1, box.width),
            height: Math.max(1, box.height),
            viewWidth: Math.max(1, box.width),
            viewHeight: Math.max(1, box.height),
            rotation: 0,
            slant: 0,
            ...NO_LABEL,
        });

        return item;
    };

    /** How words look once they are a shape: their colour or their fade. */
    const wordsLook = (item: Item, fill: string | null): Partial<Item> => {
        const ink = item.color || (fill?.startsWith('#') ? fill : INK);
        const fade = wordsFade(item, ink, 1, 1);

        return {
            fill: fill && !fill.startsWith('url(') ? fill : ink,
            gradient: '',
            gradientStops: fade
                ? fade.stops.reduce<{ at: number; color: string }[]>(
                      (stops, value, at, all) =>
                          at % 2
                              ? stops
                              : [
                                    ...stops,
                                    {
                                        at: Number(value),
                                        color: String(all[at + 1]),
                                    },
                                ],
                      [],
                  )
                : [],
            gradientAngle: item.colorAngle ?? 90,
            gradientType: 'linear',
            stroke: 'transparent',
            lineWidth: 0,
            opacity: item.opacity,
            group: item.group,
        };
    };

    /** The chosen things' shapes and words, each made a path. */
    const outline = async (chosen: Item[]) => {
        const made: Item[] = [];
        const done: string[] = [];

        for (const item of chosen) {
            const pieces: Item[] = [];
            const shape = outlinable(item) ? itemOutline(item) : null;

            if (shape?.length) {
                pieces.push(pathItem(shape, { ...item }));
            }

            if (worded(item)) {
                const words = await wordsOf(item);

                if (words) {
                    pieces.push(
                        pathItem(words.segments, wordsLook(item, words.fill)),
                    );
                }
            }

            if (pieces.length) {
                made.push(...pieces);
                done.push(item.id);
            }
        }

        if (!made.length) {
            toast('Only shapes and words can be turned into paths');

            return;
        }

        board.swap(done, made);
        board.select(made.map((item) => item.id));
        toast(
            made.length === 1
                ? 'Made a path: double-click it to move its points'
                : `Made ${made.length} paths: double-click one to move its points`,
        );
    };

    /** One of the chosen, as path data on the board, for merging and cutting. */
    const shapeOf = async (item: Item): Promise<Segment[] | null> => {
        const own = outlinable(item) ? itemOutline(item) : null;

        if (own?.length) {
            return own;
        }

        return item.kind === 'text' && worded(item)
            ? ((await wordsOf(item))?.segments ?? null)
            : null;
    };

    /** The chosen shapes made one, as `op` says; the bottom one's look kept. */
    const combine = async (
        op: Exclude<ShapeOp, 'outline' | 'split'>,
        chosen: Item[],
    ) => {
        // In the order they are stacked, the bottom one first
        const order = new Map(
            board.items.value.map((item, at) => [item.id, at]),
        );
        const stacked = [...chosen].sort(
            (a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0),
        );
        const shapes = (
            await Promise.all(
                stacked.map(async (item) => ({
                    item,
                    segments: await shapeOf(item),
                })),
            )
        ).filter(
            (one): one is { item: Item; segments: Segment[] } =>
                !!one.segments?.length,
        );

        if (shapes.length < 2) {
            toast('Choose two or more shapes or words to put together');

            return;
        }

        const { default: paper } = await import('paper/dist/paper-core');
        const scope = new paper.PaperScope();

        scope.setup(new scope.Size(1, 1));

        const [first, ...rest] = shapes.map(
            ({ segments }) =>
                new scope.CompoundPath({
                    pathData: pathString(segments),
                    insert: false,
                }) as paper.PathItem,
        );
        const together = (paths: paper.PathItem[]) =>
            paths.reduce((all, next) => all.unite(next, { insert: false }));
        let result: paper.PathItem;

        switch (op) {
            case 'unite':
                result = together([first, ...rest]);
                break;
            case 'subtract':
                // What is on top cut out of the bottom one
                result = first.subtract(together(rest), { insert: false });
                break;
            case 'intersect':
                result = rest.reduce(
                    (all, next) => all.intersect(next, { insert: false }),
                    first,
                );
                break;
            default:
                result = rest.reduce(
                    (all, next) => all.exclude(next, { insert: false }),
                    first,
                );
        }

        const d = result.pathData;

        scope.project?.remove();

        if (!d || !parsePath(d).length) {
            toast('Nothing is left of them: they don’t overlap that way');

            return;
        }

        const bottom = shapes[0].item;
        const look =
            bottom.kind === 'text'
                ? wordsLook(bottom, bottom.color || INK)
                : { ...bottom };
        const made = pathItem(parsePath(d), look);

        board.swap(
            shapes.map(({ item }) => item.id),
            [made],
        );
        board.select([made.id]);
    };

    /**
     * Each chosen path that is made of separate pieces -- a traced mark, a
     * word turned into shapes -- broken into a path for each, where it was
     * and looking as it did, its fades shared out so the colours stay put.
     */
    const split = (chosen: Item[]) => {
        const made: Item[] = [];
        const done: string[] = [];

        for (const item of chosen.filter(splittable)) {
            const whole = itemOutline(item);
            const pieces = whole ? piecesOf(whole) : [];

            if (pieces.length < 2) {
                continue;
            }

            const box = pathBounds(whole!);
            // Its turn is drawn into the pieces: their fades turn with it
            const turned = item.rotation ?? 0;
            const fillStops = item.gradientStops?.length
                ? item.gradientStops
                : item.gradient && item.fill !== 'transparent'
                  ? [
                        { at: 0, color: item.fill },
                        { at: 1, color: item.gradient },
                    ]
                  : [];
            const lineStops = item.strokeStops?.length
                ? item.strokeStops
                : item.strokeGradient
                  ? [
                        { at: 0, color: item.stroke },
                        { at: 1, color: item.strokeGradient },
                    ]
                  : [];
            const linear = item.gradientType !== 'radial';
            const fillAngle = (item.gradientAngle ?? 180) + turned;
            const lineAngle = (item.strokeAngle ?? 90) + turned;

            for (const piece of pieces) {
                const own = pathBounds(piece);

                made.push(
                    pathItem(piece, {
                        ...item,
                        ...(fillStops.length >= 2
                            ? {
                                  gradient: '',
                                  gradientAngle: fillAngle,
                                  gradientStops: linear
                                      ? fadeSlice(
                                            fillStops,
                                            fillAngle,
                                            box,
                                            own,
                                        )
                                      : fillStops,
                              }
                            : {}),
                        ...(lineStops.length >= 2
                            ? {
                                  strokeGradient: '',
                                  strokeAngle: lineAngle,
                                  strokeStops: fadeSlice(
                                      lineStops,
                                      lineAngle,
                                      box,
                                      own,
                                  ),
                              }
                            : {}),
                    }),
                );
            }

            done.push(item.id);
        }

        if (!made.length) {
            toast('That shape is all one piece');

            return;
        }

        board.swap(done, made);
        board.select(made.map((item) => item.id));
        toast(`Broken apart into ${made.length} shapes: tap one to move it`);
    };

    /** Does `op` to what is chosen, once at a time. */
    const run = async (op: ShapeOp) => {
        const chosen = board.selected.value.filter(
            (item) => !isConnector(item) && !item.locked,
        );

        if (working.value || !chosen.length) {
            return;
        }

        working.value = true;

        try {
            if (op === 'split') {
                split(chosen);
            } else if (op === 'outline') {
                await outline(chosen);
            } else {
                await combine(op, chosen);
            }
        } catch (error) {
            toast.error(
                error instanceof Error
                    ? `Couldn’t do that: ${error.message}`
                    : 'Couldn’t do that to these shapes',
            );
        } finally {
            working.value = false;
        }
    };

    return { run, working };
}
