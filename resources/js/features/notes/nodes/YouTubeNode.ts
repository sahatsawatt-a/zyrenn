import { Node, mergeAttributes } from '@tiptap/core';
import { VueNodeViewRenderer } from '@tiptap/vue-3';
import YouTubeView from '@/features/notes/components/YouTubeView.vue';
import { YOUTUBE_NODE, parseYouTube, youTubeUrl } from '@/lib/youtube';

// A YouTube video played in the note. Kept as the video's id, the second it
// starts at and a caption; Markdown has it as the link on a line of its own
// (App\Support\Markdown, @/lib/youtube).
export const YouTubeNode = Node.create({
    name: YOUTUBE_NODE,
    group: 'block',
    atom: true,
    draggable: true,

    addAttributes() {
        return {
            video: {
                default: null,
                parseHTML: (element) =>
                    element.getAttribute('data-youtube') ??
                    parseYouTube(element.getAttribute('src') ?? '')?.video ??
                    null,
                renderHTML: (attributes) => ({
                    'data-youtube': attributes.video,
                }),
            },
            start: {
                default: null,
                parseHTML: (element) =>
                    Number(element.getAttribute('data-start')) ||
                    parseYouTube(element.getAttribute('src') ?? '')?.start ||
                    null,
                renderHTML: (attributes) =>
                    attributes.start ? { 'data-start': attributes.start } : {},
            },
            caption: {
                default: null,
                parseHTML: (element) =>
                    element.getAttribute('data-caption') || null,
                renderHTML: (attributes) =>
                    attributes.caption
                        ? { 'data-caption': attributes.caption }
                        : {},
            },
        };
    },

    parseHTML() {
        return [
            { tag: 'div[data-youtube]' },
            // A player copied from another page
            {
                tag: 'iframe[src]',
                getAttrs: (element) =>
                    parseYouTube(element.getAttribute('src') ?? '')
                        ? null
                        : false,
            },
        ];
    },

    // Copied out of the note, it is the link to the video
    renderHTML({ node, HTMLAttributes }) {
        const url = youTubeUrl(node.attrs.video, node.attrs.start);

        return [
            'div',
            mergeAttributes(HTMLAttributes),
            ['a', { href: url }, node.attrs.caption || url],
        ];
    },

    addNodeView() {
        return VueNodeViewRenderer(YouTubeView);
    },
});
