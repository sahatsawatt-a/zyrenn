import type { Completion, CompletionContext } from '@codemirror/autocomplete';
import { indentWithTab } from '@codemirror/commands';
import { html } from '@codemirror/lang-html';
import { javascript } from '@codemirror/lang-javascript';
import { syntaxHighlighting } from '@codemirror/language';
import { Compartment, EditorState, Transaction } from '@codemirror/state';
import {
    Decoration,
    type DecorationSet,
    EditorView,
    keymap,
    MatchDecorator,
    ViewPlugin,
    type ViewUpdate,
} from '@codemirror/view';
import { classHighlighter } from '@lezer/highlight';
import { basicSetup } from 'codemirror';
import {
    designCompletions,
    designLanguage,
} from '@/features/designs/lang/highlight';

// CodeMirror, as the app's code fields use it: loaded only once one is
// opened (CodeEditor.vue imports this), so no other page carries it. Its
// colours are classes (tok-*), set in CodeEditor.vue for light and dark.

// OpenSCAD is coloured as JavaScript, which it reads much like
export type Language = 'html' | 'design' | 'openscad' | 'arduino';

export type Made = {
    view: EditorView;
    /** Lines to mark as having something wrong (from 1). */
    setMarks: (lines: number[]) => void;
    /** The cursor to the start of a line (from 1), scrolled to; focused unless said. */
    goTo: (line: number, focus?: boolean) => void;
    setWrap: (wrap: boolean) => void;
    setReadonly: (readonly: boolean) => void;
    setNames: (names: string[]) => void;
    setText: (text: string) => void;
    insert: (text: string) => void;
};

// A {{ formula }} stands out from what is around it
const formulas = new MatchDecorator({
    regexp: /\{\{[\s\S]*?\}\}/g,
    decoration: Decoration.mark({ class: 'cm-formula' }),
});

const formulaMarks = ViewPlugin.fromClass(
    class {
        marks: DecorationSet;

        constructor(view: EditorView) {
            this.marks = formulas.createDeco(view);
        }

        update(update: ViewUpdate) {
            this.marks = formulas.updateDeco(update, this.marks);
        }
    },
    { decorations: (plugin) => plugin.marks },
);

/**
 * An editor in `parent`, written in `language`, telling `changed` each time
 * its text does. Inside a {{ it offers `names` -- what the test data gives.
 */
export function makeEditor(
    parent: HTMLElement,
    {
        text,
        language,
        wrap,
        readonly,
        names,
        changed,
        moved,
        label,
    }: {
        text: string;
        language: Language;
        wrap: boolean;
        readonly: boolean;
        names: string[];
        changed: (text: string) => void;
        /** The line the cursor is on now (from 1). */
        moved?: (line: number) => void;
        label: string;
    },
): Made {
    const wrapping = new Compartment();
    const reading = new Compartment();
    const marking = new Compartment();
    const marked = Decoration.line({ class: 'cm-wrong-line' });
    let offered = names;

    // Inside an open {{: the names there are, each as the rest of a formula
    function inFormula(context: CompletionContext) {
        const before = context.matchBefore(/\{\{\s*[\w."()\-[\]]*$/);

        if (!before || offered.length === 0) {
            return null;
        }

        const typed = before.text.replace(/^\{\{\s*/, '');
        const from = before.to - typed.length;
        const closed = /^\s*\}\}/.test(
            context.state.sliceDoc(context.pos, context.pos + 4),
        );

        return {
            from,
            options: offered.map((name): Completion => ({
                label: name,
                type: 'variable',
                apply: closed ? name : `${name} }}`,
            })),
            validFor: /^[\w."()\-[\]]*$/,
        };
    }

    const view = new EditorView({
        parent,
        state: EditorState.create({
            doc: text,
            extensions: [
                basicSetup,
                keymap.of([indentWithTab]),
                language === 'html'
                    ? html({ autoCloseTags: true, matchClosingTags: true })
                    : // OpenSCAD and an Arduino's C++ read near enough as JavaScript
                      language === 'openscad' || language === 'arduino'
                      ? javascript()
                      : designLanguage,
                syntaxHighlighting(classHighlighter),
                formulaMarks,
                // Offered beside the language's own -- HTML's tags and names
                EditorState.languageData.of(() => [
                    {
                        autocomplete:
                            language === 'design'
                                ? designCompletions(() => offered)
                                : inFormula,
                    },
                ]),
                marking.of([]),
                wrapping.of(wrap ? EditorView.lineWrapping : []),
                reading.of(EditorState.readOnly.of(readonly)),
                EditorView.contentAttributes.of({
                    'aria-label': label,
                    spellcheck: 'false',
                    autocapitalize: 'off',
                }),
                EditorView.updateListener.of((update) => {
                    if (update.docChanged) {
                        changed(update.state.doc.toString());
                    }

                    // Only where the person put the cursor (or a jump asked
                    // for): text put in from outside keeps it where it was
                    const theirs = update.transactions.some(
                        (tr) =>
                            tr.annotation(Transaction.userEvent) !== undefined,
                    );

                    if (
                        moved &&
                        theirs &&
                        (update.selectionSet || update.docChanged)
                    ) {
                        moved(
                            update.state.doc.lineAt(
                                update.state.selection.main.head,
                            ).number,
                        );
                    }
                }),
            ],
        }),
    });

    return {
        view,
        setWrap: (on) =>
            view.dispatch({
                effects: wrapping.reconfigure(
                    on ? EditorView.lineWrapping : [],
                ),
            }),
        setReadonly: (on) =>
            view.dispatch({
                effects: reading.reconfigure(EditorState.readOnly.of(on)),
            }),
        setNames: (next) => (offered = next),
        setMarks: (lines) =>
            view.dispatch({
                effects: marking.reconfigure(
                    EditorView.decorations.of(
                        Decoration.set(
                            [...new Set(lines)]
                                .filter(
                                    (n) => n >= 1 && n <= view.state.doc.lines,
                                )
                                .sort((a, b) => a - b)
                                .map((n) =>
                                    marked.range(view.state.doc.line(n).from),
                                ),
                        ),
                    ),
                ),
            }),
        goTo: (line, focus = true) => {
            const at = view.state.doc.line(
                Math.min(Math.max(line, 1), view.state.doc.lines),
            ).from;
            view.dispatch({
                selection: { anchor: at },
                scrollIntoView: true,
                userEvent: 'select',
            });

            if (focus) {
                view.focus();
            }
        },
        // From outside, as when another copy of it was written in: kept
        // where it was being written, as far as it still can be
        setText: (next) => {
            const now = view.state.doc.toString();

            if (next === now) {
                return;
            }

            const head = Math.min(view.state.selection.main.head, next.length);
            view.dispatch({
                changes: { from: 0, to: now.length, insert: next },
                selection: { anchor: head },
            });
        },
        insert: (piece) => {
            const { from, to } = view.state.selection.main;
            view.dispatch({
                changes: { from, to, insert: piece },
                selection: { anchor: from + piece.length },
                scrollIntoView: true,
            });
            view.focus();
        },
    };
}
