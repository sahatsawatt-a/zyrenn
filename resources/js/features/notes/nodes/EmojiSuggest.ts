import { Extension } from '@tiptap/core';
import type { Editor } from '@tiptap/core';
import { PluginKey } from '@tiptap/pm/state';
import Suggestion from '@tiptap/suggestion';
import type { SuggestionOptions } from '@tiptap/suggestion';
import { findEmoji, loadEmoji, rememberEmoji } from '@/components/common/emoji';
import type { SlashCommandItem } from '@/features/notes/composables/useSlashCommands';

// :rocket -- a colon and a word, in English or Thai, offers the emoji it finds
// as the letters are typed; Enter or a click puts the lit one in. Only at the
// start of a line or after a space, so 10:30 and https:// are left alone; and
// only for a word, once something is found, so :) is just :).

const MOST = 8;

// Two letters or more, starting with a letter in any language: :D, :3 and :)
// are faces, not words
const A_WORD = /^\p{L}.+/u;

/**
 * The : menu's suggestion. `shown` is handed each list as it arrives, for the
 * menu that draws it.
 */
export const EmojiSuggest = (
    render: () => Omit<
        SuggestionOptions<SlashCommandItem>,
        'editor' | 'char'
    >['render'],
    shown: (items: SlashCommandItem[]) => void,
) =>
    Extension.create({
        name: 'emojiSuggest',

        addProseMirrorPlugins() {
            // The answer to the letters typed last, not to an earlier one
            let latest = 0;

            return [
                Suggestion<SlashCommandItem>({
                    editor: this.editor,
                    // Its own key: the slash and [[ menus are suggestions too
                    pluginKey: new PluginKey('emojiSuggest'),
                    char: ':',
                    startOfLine: false,
                    allowedPrefixes: [' '],
                    // Not in code, where a colon is code's own
                    allow: ({ state, range }) => {
                        const at = state.doc.resolve(range.from);

                        return (
                            !at.parent.type.spec.code &&
                            !at
                                .marks()
                                .some((mark) => mark.type.name === 'code')
                        );
                    },
                    command: ({ editor, range, props }) =>
                        props.command({ editor, range }),
                    items: async ({ query }) => {
                        const asked = ++latest;
                        // :rocket: as some apps write it
                        const word = query.replace(/:$/, '');
                        const found = A_WORD.test(word)
                            ? findEmoji(await loadEmoji(), word, MOST)
                            : [];
                        const items = found.map(
                            ([emoji, name, thai]): SlashCommandItem => ({
                                title: name,
                                description: thai,
                                icon: emoji,
                                command: ({
                                    editor,
                                    range,
                                }: {
                                    editor: Editor;
                                    range: { from: number; to: number };
                                }) => {
                                    rememberEmoji(emoji);
                                    editor
                                        .chain()
                                        .focus()
                                        .deleteRange(range)
                                        .insertContent(emoji)
                                        .run();
                                },
                            }),
                        );

                        if (asked === latest) {
                            shown(items);
                        }

                        return items;
                    },
                    render: render as SuggestionOptions<SlashCommandItem>['render'],
                }),
            ];
        },
    });
