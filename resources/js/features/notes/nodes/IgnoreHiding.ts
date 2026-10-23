import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';

/**
 * A dialog, menu or picker opened from the page hides everything else from
 * screen readers while it is open, by putting aria-hidden (and its own
 * data-aria-hidden marker) or inert on the elements round it -- the note's
 * blocks among them. ProseMirror takes a changed attribute on a block for an
 * edit and reads the note back from the page, and a block drawn by a view of
 * its own that keeps its text out of sight (a board, a 3D model, a trip) is
 * read back empty: a lesson's slides and its model were lost so when its
 * model's Change was clicked. Those attributes are never the note's, so the
 * editor is told to look past them.
 */
const HIDING = new Set(['aria-hidden', 'data-aria-hidden', 'inert']);

type Observer = {
    registerMutation: (mutation: MutationRecord, added: Node[]) => unknown;
};

export const IgnoreHiding = Extension.create({
    name: 'ignoreHiding',

    addProseMirrorPlugins() {
        return [
            new Plugin({
                key: new PluginKey('ignoreHiding'),
                view(view: EditorView) {
                    // ProseMirror's own observer of the page; not in its types
                    const observer = (
                        view as unknown as { domObserver?: Observer }
                    ).domObserver;

                    if (observer) {
                        const register =
                            observer.registerMutation.bind(observer);
                        observer.registerMutation = (mutation, added) =>
                            mutation.type === 'attributes' &&
                            HIDING.has(mutation.attributeName ?? '')
                                ? null
                                : register(mutation, added);
                    }

                    return {};
                },
            }),
        ];
    },
});
