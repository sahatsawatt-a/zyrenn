import { Extension } from '@tiptap/core';
import { blockMarks } from './blockMarks';

/**
 * Each code block's id on the element it is drawn as, `data-block-id`, so the
 * renderer can find a diagram and take its picture: a note exported as
 * Markdown carries its circuits, graphs and boards as pictures
 * (App\Support\Note\NoteExport). A decoration, as in PdfHidden, because these
 * blocks are drawn by views of their own, which Tiptap renders no attributes
 * onto.
 */
export const BlockAnchors = Extension.create({
    name: 'blockAnchors',

    addProseMirrorPlugins() {
        return [
            blockMarks('blockAnchors', (node) =>
                node.type.name === 'codeBlock' && node.attrs.id
                    ? { 'data-block-id': String(node.attrs.id) }
                    : null,
            ),
        ];
    },
});
