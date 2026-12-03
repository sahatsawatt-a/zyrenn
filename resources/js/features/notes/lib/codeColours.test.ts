import { Schema } from '@tiptap/pm/model';
import { EditorState } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { codeColours } from './codeColours';
import { coloursOf } from './codeLanguages';

// Nothing is printed here, and there is no page to say so on
vi.mock('@/lib/printReady', () => ({ holdPrint: () => () => {} }));

const schema = new Schema({
    nodes: {
        doc: { content: 'block+' },
        paragraph: { group: 'block', content: 'text*' },
        codeBlock: {
            group: 'block',
            content: 'text*',
            code: true,
            attrs: { language: { default: null } },
        },
        text: {},
    },
});
const code = (language: string | null, text: string) =>
    schema.node('codeBlock', { language }, schema.text(text));
const words = (text: string) =>
    schema.node('paragraph', null, schema.text(text));

const plugin = codeColours('codeBlock', new Set(['plaintext', 'mermaid']));
const stateOf = (...blocks: ReturnType<typeof code>[]) =>
    EditorState.create({
        doc: schema.node('doc', null, blocks),
        plugins: [plugin],
    });

/** Each coloured run as its words and classes. */
const coloured = (state: EditorState) => {
    const set = plugin.props.decorations?.call(plugin, state) as unknown as
        | { find: () => { from: number; to: number }[] }
        | undefined;

    return (set?.find() ?? []).map(({ from, to }) =>
        state.doc.textBetween(from, to),
    );
};

/** The plugin's view on a state, as the editor has it; what it dispatches is kept. */
const shown = (first: EditorState) => {
    const view = {
        state: first,
        isDestroyed: false,
        dispatch(tr: EditorState['tr']) {
            view.state = view.state.apply(tr);
        },
    };

    plugin.spec.view?.(view as unknown as EditorView);

    return view;
};

describe('coloursOf', () => {
    it('says where each colour goes, and colours a language it lacks by its looks', () => {
        const text = "const a = 'b';";
        const words = coloursOf('javascript', text).map(([from, to, name]) => [
            text.slice(from, to),
            name,
        ]);

        expect(words).toContainEqual(['const', 'hljs-keyword']);
        expect(words).toContainEqual(["'b'", 'hljs-string']);
        expect(coloursOf('js', text)).toEqual(coloursOf('javascript', text));
        expect(
            coloursOf('cpp', 'int main() { return 0; }').length,
        ).toBeGreaterThan(0);
    });
});

describe('codeColours', () => {
    const drawing = code('mermaid', 'const a = 1');
    const plain = code(null, 'const a = 1');

    beforeAll(() => {
        // Asked for by no drawing or plain text
        const view = shown(stateOf(drawing, plain));
        expect(coloured(view.state)).toEqual([]);
    });

    it('colours code once its languages have come, and no other block', async () => {
        const view = shown(
            stateOf(drawing, words('Then'), code('javascript', 'const a = 1')),
        );

        await vi.waitFor(() =>
            expect(coloured(view.state)).toEqual(['const', '1']),
        );
    });

    it('keeps to its words as the note changes round it and in it', () => {
        let state = stateOf(words('Then'), code('javascript', 'const a = 1'));
        expect(coloured(state)).toEqual(['const', '1']);

        state = state.apply(state.tr.insertText('And ', 1));
        expect(coloured(state)).toEqual(['const', '1']);

        state = state.apply(
            state.tr.insertText('23', state.doc.content.size - 1),
        );
        expect(coloured(state)).toEqual(['const', '123']);

        // Made plain text
        state = state.apply(
            state.tr.setNodeMarkup(state.doc.child(0).nodeSize, undefined, {
                language: 'plaintext',
            }),
        );
        expect(coloured(state)).toEqual([]);
    });
});
