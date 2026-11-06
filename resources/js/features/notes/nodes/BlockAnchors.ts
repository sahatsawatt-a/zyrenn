import { Extension } from '@tiptap/core';
import { headingAnchor } from '@/features/notes/lib/toc';
import { blockMarks } from './blockMarks';

/**
 * Each code block's id on the element it is drawn as, `data-block-id`, so the
 * renderer can find a diagram and take its picture: a note exported as
 * Markdown carries its circuits, graphs and boards as pictures
 * (App\Support\Note\NoteExport). A decoration, as in PdfHidden, because these
 * blocks are drawn by views of their own, which Tiptap renders no attributes
 * onto.
 *
 * Each heading gets an address too, for a table of contents' links to go to:
 * the browser needs a real `id`, and a PDF keeps those links only with one.
 */
export const BlockAnchors = Extension.create({
    name: 'blockAnchors',

    addProseMirrorPlugins() {
        return [
            blockMarks(
                'blockAnchors',
                (node): Record<string, string> | null => {
                    if (!node.attrs.id) {
                        return null;
                    }

                    if (node.type.name === 'codeBlock') {
                        return { 'data-block-id': String(node.attrs.id) };
                    }

                    return node.type.name === 'heading'
                        ? { id: headingAnchor(String(node.attrs.id)) }
                        : null;
                },
            ),
        ];
    },
});
