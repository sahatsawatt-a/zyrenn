import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import type { EditorState, Transaction } from '@tiptap/pm/state';

// A carousel holds a note's own picture and video blocks, shown one at a
// time (CarouselNode). These are the changes made to one, kept apart from
// the view so they can be tried without a page.

export const CAROUSEL = 'carousel';

/** What a carousel may hold: as App\Support\Markdown\MarkdownToTiptap::CAROUSEL_HOLDS. */
export const CAROUSEL_HOLDS = ['image', 'video'];

const isMedia = (node: ProseMirrorNode | null | undefined) =>
    !!node && CAROUSEL_HOLDS.includes(node.type.name);

const isCarousel = (node: ProseMirrorNode | null | undefined) =>
    node?.type.name === CAROUSEL;

/** A picture or video, or a carousel of them: what joins into one. */
const joins = (node: ProseMirrorNode | null | undefined) =>
    isMedia(node) || isCarousel(node);

/**
 * The run of pictures, videos and carousels next to one another that the
 * block at `pos` is part of, among its parent's children: where it starts and
 * ends, and how many pictures and videos it holds in all. Null when the block
 * at `pos` is none of those.
 */
export const mediaRun = (
    doc: ProseMirrorNode,
    pos: number,
): { from: number; to: number; count: number } | null => {
    const $pos = doc.resolve(pos);
    const parent = $pos.parent;
    const index = $pos.index();

    if (!joins(parent.maybeChild(index))) {
        return null;
    }

    let first = index;
    let last = index;

    while (first > 0 && joins(parent.child(first - 1))) first--;
    while (last < parent.childCount - 1 && joins(parent.child(last + 1)))
        last++;

    let from = $pos.start();
    for (let i = 0; i < first; i++) from += parent.child(i).nodeSize;

    let to = from;
    let count = 0;
    for (let i = first; i <= last; i++) {
        const child = parent.child(i);
        to += child.nodeSize;
        count += isCarousel(child) ? child.childCount : 1;
    }

    return { from, to, count };
};

/**
 * Puts the run of pictures and videos around the block at `pos` into one
 * carousel, in their order; carousels in the run are opened into it. False
 * when there is no such run, or it is a carousel already.
 */
export const joinIntoCarousel = (
    state: EditorState,
    pos: number,
    dispatch?: (tr: Transaction) => void,
): boolean => {
    const run = mediaRun(state.doc, pos);

    if (!run) {
        return false;
    }

    const only = state.doc.nodeAt(run.from);
    if (isCarousel(only) && run.to - run.from === only!.nodeSize) {
        return false;
    }

    // A carousel's pictures are taken one by one
    const items: ProseMirrorNode[] = [];
    state.doc.slice(run.from, run.to).content.forEach((node) => {
        if (isCarousel(node)) node.forEach((slide) => items.push(slide));
        else items.push(node);
    });

    dispatch?.(
        state.tr
            .replaceWith(
                run.from,
                run.to,
                state.schema.nodes[CAROUSEL].create(null, items),
            )
            .scrollIntoView(),
    );

    return true;
};

/** The carousel at `pos` back into its pictures and videos, one after another. */
export const openCarousel = (
    state: EditorState,
    pos: number,
    dispatch?: (tr: Transaction) => void,
): boolean => {
    const carousel = state.doc.nodeAt(pos);

    if (!isCarousel(carousel)) {
        return false;
    }

    dispatch?.(
        state.tr.replaceWith(pos, pos + carousel!.nodeSize, carousel!.content),
    );

    return true;
};

/** Where a slide sits in its carousel, when the block at `pos` is one. */
export const slideAt = (
    doc: ProseMirrorNode,
    pos: number,
): { index: number; count: number; carousel: number } | null => {
    const $pos = doc.resolve(pos);

    if (!isCarousel($pos.parent) || !isMedia(doc.nodeAt(pos))) {
        return null;
    }

    return {
        index: $pos.index(),
        count: $pos.parent.childCount,
        carousel: $pos.before(),
    };
};

/**
 * Moves the slide at `pos` one place earlier (-1) or later (1) in its
 * carousel. Answers where it now is.
 */
export const moveSlide = (
    state: EditorState,
    pos: number,
    by: -1 | 1,
    dispatch?: (tr: Transaction) => void,
): number | null => {
    const slide = slideAt(state.doc, pos);
    const node = state.doc.nodeAt(pos);

    if (!slide || !node) {
        return null;
    }

    const neighbour = slide.index + by;

    if (neighbour < 0 || neighbour >= slide.count) {
        return null;
    }

    const other = state.doc.resolve(pos).parent.child(neighbour);
    const tr = state.tr.delete(pos, pos + node.nodeSize);
    const at = by < 0 ? pos - other.nodeSize : pos + other.nodeSize;

    tr.insert(at, node);
    dispatch?.(tr);

    return at;
};

/**
 * Takes the slide at `pos` out of its carousel; the last one out takes the
 * carousel with it.
 */
export const removeSlide = (
    state: EditorState,
    pos: number,
    dispatch?: (tr: Transaction) => void,
): boolean => {
    const slide = slideAt(state.doc, pos);
    const node = state.doc.nodeAt(pos);

    if (!slide || !node) {
        return false;
    }

    const tr =
        slide.count === 1
            ? state.tr.delete(
                  slide.carousel,
                  slide.carousel + state.doc.nodeAt(slide.carousel)!.nodeSize,
              )
            : state.tr.delete(pos, pos + node.nodeSize);

    dispatch?.(tr);

    return true;
};
