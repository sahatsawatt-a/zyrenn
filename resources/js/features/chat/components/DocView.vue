<script lang="ts">
import type { JSONContent } from '@tiptap/vue-3';
import type { VNode } from 'vue';
import { defineComponent, h } from 'vue';
import MessageText from './MessageText.vue';

// Words written as Markdown, drawn light: the document the server makes of
// them (ChatMarkdown, the same code that reads a note), laid out as plain
// elements -- no editor behind each message, and nothing ever taken as HTML.
// Bold, italic, struck out, code, links; paragraphs, lists, quotes, code
// that scrolls sideways; a heading is a bold line, as a chat has no titles.
// Whatever else comes is shown as its words.

// Where a link may go: the web and mail, never script
const SAFE = /^(https?:|mailto:)/i;

const text = (node: JSONContent): string =>
    node.text ?? (node.content ?? []).map(text).join('');

const marked = (node: JSONContent): VNode | string => {
    let drawn: VNode | string = node.marks?.length
        ? (node.text ?? '')
        : // Plain words: an address among them still links
          h(MessageText, { content: node.text ?? '' });

    for (const mark of node.marks ?? []) {
        const href = String(mark.attrs?.href ?? '');

        switch (mark.type) {
            case 'bold':
                drawn = h('strong', drawn);
                break;
            case 'italic':
                drawn = h('em', drawn);
                break;
            case 'strike':
                drawn = h('s', drawn);
                break;
            case 'underline':
                drawn = h('u', drawn);
                break;
            case 'code':
                drawn = h('code', { class: 'chat-doc-code' }, drawn);
                break;
            case 'link':
                drawn = SAFE.test(href)
                    ? h(
                          'a',
                          {
                              href,
                              target: '_blank',
                              rel: 'noopener noreferrer',
                              class: 'underline underline-offset-2 hover:opacity-80',
                          },
                          drawn,
                      )
                    : drawn;
                break;
        }
    }

    return drawn;
};

const inline = (nodes: JSONContent[] = []): (VNode | string)[] =>
    nodes.map((node) =>
        node.type === 'hardBreak'
            ? h('br')
            : node.type === 'text'
              ? marked(node)
              : text(node),
    );

const block = (node: JSONContent): VNode | null => {
    const inner = () => (node.content ?? []).map(block);

    switch (node.type) {
        case 'paragraph':
            return h('p', inline(node.content));
        case 'heading':
            return h('p', { class: 'font-semibold' }, inline(node.content));
        case 'bulletList':
            return h('ul', { class: 'list-disc' }, inner());
        case 'orderedList':
            return h(
                'ol',
                { class: 'list-decimal', start: node.attrs?.start ?? 1 },
                inner(),
            );
        case 'taskList':
            return h('ul', { class: 'list-none' }, inner());
        case 'listItem':
            return h('li', inner());
        case 'taskItem':
            return h('li', [
                h(
                    'span',
                    { 'aria-hidden': 'true' },
                    node.attrs?.checked ? '☑ ' : '☐ ',
                ),
                ...inner(),
            ]);
        case 'blockquote':
            return h('blockquote', { class: 'chat-doc-quote' }, inner());
        case 'codeBlock':
            return h('pre', { class: 'chat-doc-pre' }, [h('code', text(node))]);
        case 'horizontalRule':
            return h('hr', { class: 'chat-doc-rule' });
        default:
            // Anything a chat doesn't draw: its words, if it has any
            return text(node) ? h('p', text(node)) : null;
    }
};

export default defineComponent({
    name: 'DocView',
    props: {
        doc: { type: Object as () => JSONContent, required: true },
    },
    setup(props) {
        return () =>
            h(
                'div',
                { class: 'chat-doc', 'data-chat-doc': '' },
                (props.doc.content ?? []).map(block),
            );
    },
});
</script>

<style>
/* Room between blocks, none round the outside: it sits in a bubble */
.chat-doc > * + *,
.chat-doc li > * + * {
    margin-top: 0.4em;
}

.chat-doc ul,
.chat-doc ol {
    padding-left: 1.25em;
}

.chat-doc li + li {
    margin-top: 0.15em;
}

/* Code and quotes take their colour from the bubble's words, so they read on
   the accent of one's own as on the grey of someone else's, light or dark */
.chat-doc-code {
    border-radius: 0.3em;
    background: color-mix(in oklab, currentColor 14%, transparent);
    padding: 0.05em 0.3em;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 0.92em;
}

.chat-doc-pre {
    max-width: 100%;
    overflow-x: auto;
    border-radius: 0.5em;
    background: color-mix(in oklab, currentColor 12%, transparent);
    padding: 0.5em 0.7em;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 0.85em;
    line-height: 1.45;
    white-space: pre;
}

.chat-doc-quote {
    border-left: 3px solid color-mix(in oklab, currentColor 40%, transparent);
    padding-left: 0.6em;
    opacity: 0.9;
}

.chat-doc-rule {
    border: 0;
    border-top: 1px solid color-mix(in oklab, currentColor 25%, transparent);
}
</style>
