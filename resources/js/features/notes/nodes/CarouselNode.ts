import { Node, mergeAttributes } from '@tiptap/core';
import { VueNodeViewRenderer } from '@tiptap/vue-3';
import CarouselBlock from '@/features/notes/components/CarouselBlock.vue';
import { CAROUSEL } from '@/features/notes/lib/carousel';

// Several pictures and videos shown one at a time, slid across: a swipe on a
// phone, arrows and dots on a desktop. It holds the note's own picture and
// video blocks, so the PDF, the Markdown zip and a shared link see them as
// they see any other. In Markdown it is ":::carousel", a line each, ":::"
// (App\Support\Markdown\MarkdownToTiptap).
export const CarouselNode = Node.create({
    name: CAROUSEL,
    group: 'block',
    content: '(image|video)+',
    draggable: true,
    // The caret doesn't fall in or out of it on Backspace or Delete
    isolating: true,

    parseHTML() {
        return [{ tag: 'div[data-type="carousel"]' }];
    },

    renderHTML({ HTMLAttributes }) {
        return [
            'div',
            mergeAttributes(HTMLAttributes, { 'data-type': CAROUSEL }),
            0,
        ];
    },

    addNodeView() {
        return VueNodeViewRenderer(CarouselBlock);
    },
});
