import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { EditorState } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { findIn } from '@/features/notes/lib/findText';
import type { FindOptions, Found } from '@/features/notes/lib/findText';

/** What is being looked for, and which of the matches is the one shown. */
export type Finding = {
    words: string;
    options: FindOptions;
    found: Found[];
    current: number;
};

export const findKey = new PluginKey<Finding>('findMarks');

const NOTHING: Finding = {
    words: '',
    options: { matchCase: false, wholeWord: false },
    found: [],
    current: -1,
};

/** What the find bar has asked for so far, in the editor's state. */
export const findingIn = (state: EditorState): Finding =>
    findKey.getState(state) ?? NOTHING;

/**
 * The matches of the note's find bar (NoteFind) lit in the text, the one shown
 * more strongly. Kept as decorations, so nothing is written into the note --
 * the others in a shared note see none of it -- and looked for again as the
 * note changes, by anyone. Ctrl/Cmd+F in the note opens the bar.
 */
/** Fired on the editor DOM to open its find bar from outside it. */
export const FIND_OPEN_EVENT = 'find:open';

export const FindMarks = Extension.create<{ onOpen: () => void }>({
    name: 'findMarks',

    addOptions() {
        return { onOpen: () => {} };
    },

    addKeyboardShortcuts() {
        return {
            'Mod-f': () => {
                this.options.onOpen();

                return true;
            },
        };
    },

    addProseMirrorPlugins() {
        return [
            new Plugin<Finding>({
                key: findKey,
                state: {
                    init: () => NOTHING,
                    apply(tr, was, _old, now) {
                        const asked = tr.getMeta(findKey) as
                            | Partial<Finding>
                            | undefined;

                        if (!asked && !tr.docChanged) {
                            return was;
                        }

                        const next = { ...was, ...asked };
                        const found =
                            asked?.words !== undefined ||
                            asked?.options ||
                            tr.docChanged
                                ? findIn(now.doc, next.words, next.options)
                                : was.found;
                        const current =
                            found.length === 0
                                ? -1
                                : Math.min(
                                      Math.max(next.current, 0),
                                      found.length - 1,
                                  );

                        return { ...next, found, current };
                    },
                },
                props: {
                    decorations(state) {
                        const { found, current } = findingIn(state);

                        if (found.length === 0) {
                            return DecorationSet.empty;
                        }

                        return DecorationSet.create(
                            state.doc,
                            found.map(({ from, to }, index) =>
                                Decoration.inline(from, to, {
                                    class:
                                        index === current
                                            ? 'find-match find-current'
                                            : 'find-match',
                                }),
                            ),
                        );
                    },
                },
            }),
        ];
    },
});
