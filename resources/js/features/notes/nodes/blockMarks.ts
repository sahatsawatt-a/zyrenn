import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

/**
 * A plugin putting attributes on the element each block is drawn as, kept
 * up as the note changes. A decoration, not the rendered attribute, so it
 * reaches the blocks drawn by a view of their own -- code, diagrams, boards,
 * pictures -- which Tiptap renders no attributes onto. `marks` says what a
 * block gets, or null for none; a block marked takes in everything inside.
 * BlockAnchors and PdfHidden mark blocks this way.
 */
export function blockMarks(
    name: string,
    marks: (node: ProseMirrorNode) => Record<string, string> | null,
): Plugin {
    const marked = (doc: ProseMirrorNode) => {
        const decorations: Decoration[] = [];

        doc.descendants((node, pos) => {
            const attributes = marks(node);

            if (attributes) {
                decorations.push(
                    Decoration.node(pos, pos + node.nodeSize, attributes),
                );

                // Everything inside goes with it
                return false;
            }
        });

        return DecorationSet.create(doc, decorations);
    };

    const key = new PluginKey<DecorationSet>(name);

    return new Plugin({
        key,
        state: {
            init: (_, { doc }) => marked(doc),
            apply: (tr, set) => (tr.docChanged ? marked(tr.doc) : set),
        },
        props: {
            decorations: (state) => key.getState(state),
        },
    });
}
