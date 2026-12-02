import { Schema } from '@tiptap/pm/model';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { EditorState } from '@tiptap/pm/state';
import type { Transaction } from '@tiptap/pm/state';
import { describe, expect, it } from 'vitest';
import {
    joinIntoCarousel,
    mediaRun,
    moveSlide,
    openCarousel,
    removeSlide,
    slideAt,
} from './carousel';

const schema = new Schema({
    nodes: {
        doc: { content: 'block+' },
        text: { group: 'inline' },
        paragraph: { group: 'block', content: 'inline*' },
        callout: { group: 'block', content: 'block+' },
        image: {
            group: 'block',
            atom: true,
            attrs: { src: { default: null } },
        },
        video: {
            group: 'block',
            atom: true,
            attrs: { src: { default: null } },
        },
        carousel: { group: 'block', content: '(image|video)+' },
    },
});

const p = (words: string) =>
    schema.nodes.paragraph.create(null, schema.text(words));
const img = (src: string) => schema.nodes.image.create({ src });
const vid = (src: string) => schema.nodes.video.create({ src });
const carousel = (...slides: ProseMirrorNode[]) =>
    schema.nodes.carousel.create(null, slides);

const stateOf = (...blocks: ProseMirrorNode[]) =>
    EditorState.create({ doc: schema.nodes.doc.create(null, blocks) });

// Where the nth top-level block (or the nth slide of a carousel) starts
const posOf = (doc: ProseMirrorNode, ...path: number[]) => {
    let pos = 0;
    let node = doc;

    path.forEach((index, depth) => {
        if (depth > 0) pos += 1;
        for (let i = 0; i < index; i++) pos += node.child(i).nodeSize;
        node = node.child(index);
    });

    return pos;
};

// What the document is, briefly: p:words, image:src, carousel[...]
const shape = (node: ProseMirrorNode): unknown =>
    node.type.name === 'paragraph'
        ? `p:${node.textContent}`
        : node.type.name === 'carousel'
          ? node.content.content.map(shape)
          : `${node.type.name}:${node.attrs.src}`;

const run = (
    state: EditorState,
    change: (dispatch: (tr: Transaction) => void) => unknown,
) => {
    let next = state;
    change((tr) => (next = state.apply(tr)));
    return next.doc.content.content.map(shape);
};

describe('a carousel made from pictures next to one another', () => {
    const state = stateOf(
        p('before'),
        img('a'),
        vid('b'),
        img('c'),
        p('after'),
        img('d'),
    );

    it('finds the run the picture is in, and only that', () => {
        const run = mediaRun(state.doc, posOf(state.doc, 2));

        expect(run?.count).toBe(3);
        expect(run?.from).toBe(posOf(state.doc, 1));
        expect(run?.to).toBe(posOf(state.doc, 4));
        expect(mediaRun(state.doc, posOf(state.doc, 0))).toBeNull();
    });

    it('puts the run in one carousel, in its order', () => {
        expect(
            run(state, (d) => joinIntoCarousel(state, posOf(state.doc, 1), d)),
        ).toEqual([
            'p:before',
            ['image:a', 'video:b', 'image:c'],
            'p:after',
            'image:d',
        ]);
    });

    it('opens a carousel next to the run into the one it makes', () => {
        const state = stateOf(img('a'), carousel(img('b'), img('c')), img('d'));

        expect(
            run(state, (d) => joinIntoCarousel(state, posOf(state.doc, 2), d)),
        ).toEqual([['image:a', 'image:b', 'image:c', 'image:d']]);

        // One that is already all of its run is left as it is
        const alone = stateOf(p('x'), carousel(img('a')));
        expect(joinIntoCarousel(alone, posOf(alone.doc, 1))).toBe(false);
    });

    it('works inside a callout too', () => {
        const state = stateOf(
            schema.nodes.callout.create(null, [img('a'), img('b')]),
        );

        let next = state;
        joinIntoCarousel(
            state,
            posOf(state.doc, 0, 1),
            (tr) => (next = state.apply(tr)),
        );
        expect(next.doc.child(0).child(0).type.name).toBe('carousel');
        expect(next.doc.child(0).child(0).childCount).toBe(2);
    });

    it('opens a carousel back into its pictures', () => {
        const state = stateOf(p('x'), carousel(img('a'), vid('b')));

        expect(
            run(state, (d) => openCarousel(state, posOf(state.doc, 1), d)),
        ).toEqual(['p:x', 'image:a', 'video:b']);
    });
});

describe('the slides of a carousel', () => {
    const state = stateOf(p('x'), carousel(img('a'), img('b'), img('c')));
    const slide = (i: number) => posOf(state.doc, 1, i);

    it('knows where each slide is', () => {
        expect(slideAt(state.doc, slide(1))).toEqual({
            index: 1,
            count: 3,
            carousel: posOf(state.doc, 1),
        });
        expect(slideAt(state.doc, posOf(state.doc, 0))).toBeNull();
    });

    it('moves one earlier or later, and no further than the ends', () => {
        expect(run(state, (d) => moveSlide(state, slide(1), -1, d))).toEqual([
            'p:x',
            ['image:b', 'image:a', 'image:c'],
        ]);
        expect(run(state, (d) => moveSlide(state, slide(1), 1, d))).toEqual([
            'p:x',
            ['image:a', 'image:c', 'image:b'],
        ]);
        expect(moveSlide(state, slide(0), -1)).toBeNull();
        expect(moveSlide(state, slide(2), 1)).toBeNull();
    });

    it('answers where the moved slide now is', () => {
        let next = state;
        const at = moveSlide(
            state,
            slide(0),
            1,
            (tr) => (next = state.apply(tr)),
        );

        expect(next.doc.nodeAt(at!)?.attrs.src).toBe('a');
    });

    it('takes one out, and the last one takes the carousel with it', () => {
        expect(run(state, (d) => removeSlide(state, slide(1), d))).toEqual([
            'p:x',
            ['image:a', 'image:c'],
        ]);

        const one = stateOf(p('x'), carousel(img('a')));
        expect(
            run(one, (d) => removeSlide(one, posOf(one.doc, 1, 0), d)),
        ).toEqual(['p:x']);
    });
});
