<script lang="ts">
import type { JSONContent } from '@tiptap/vue-3';
import type { VNode } from 'vue';
import { defineComponent, h, shallowRef } from 'vue';
import type { Slot, SlotsType } from 'vue';
import MessageText from './MessageText.vue';

// Words written as Markdown, drawn light: the document the server makes of
// them (ChatMarkdown, the same code that reads a note), laid out as plain
// elements -- no editor behind each message, and nothing ever taken as HTML.
// Bold, italic, struck out, code, links; paragraphs, lists, quotes, code
// that scrolls sideways; a heading is a bold line, as a chat has no titles.
// Whatever else comes is shown as its words. Drawn `full` -- an exercise's
// questions -- pictures and formulas are drawn too, as a note draws them.
// A gap marked "blank" (a fill-in-the-blanks question) is what the `blank`
// slot gives for its number, given one; otherwise the gap's own words.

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
            // A value that changes, as whoever writes the question sees it
            case 'value':
                drawn = h('span', { class: 'chat-doc-value' }, drawn);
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

type TrustContext = { command: string; class?: string };

// KaTeX, loaded the first time a formula is to be drawn; drawn again then
const katex = shallowRef<typeof import('katex').default | null>(null);
let loadingKatex = false;

const formula = (latex: string, display: boolean): VNode => {
    if (!katex.value && !loadingKatex) {
        loadingKatex = true;
        void Promise.all([
            import('katex'),
            import('katex/dist/katex.min.css'),
        ]).then(([module]) => (katex.value = module.default));
    }

    return katex.value
        ? h(display ? 'div' : 'span', {
              class: display ? 'chat-doc-math' : undefined,
              innerHTML: katex.value.renderToString(latex, {
                  displayMode: display,
                  throwOnError: false,
                  // Maths may mark a value (Values::drawnByName), and nothing else of the kind
                  trust: ({ command, class: name }: TrustContext) =>
                      command === '\\htmlClass' && name === 'chat-doc-value',
                  strict: (code: string) =>
                      code === 'htmlExtension' ? 'ignore' : 'warn',
              }),
          })
        : h('code', latex);
};

// A picture's address: the web, or this app's own (a Drive file)
const PICTURE = /^(https?:\/\/|\/(?!\/))/i;

// The blank slot, while a document is being drawn with one
let blankSlot: Slot | undefined;

const blankOf = (node: JSONContent) =>
    node.marks?.find((mark) => mark.type === 'blank');

const inline = (nodes: JSONContent[] = [], full = false): (VNode | string)[] =>
    nodes.flatMap((node) =>
        node.type === 'hardBreak'
            ? h('br')
            : node.type === 'text'
              ? blankSlot && blankOf(node)
                  ? blankSlot({ n: Number(blankOf(node)!.attrs?.n ?? 0) })
                  : marked(node)
              : full && node.type === 'inlineMath'
                ? formula(String(node.attrs?.latex ?? ''), false)
                : text(node),
    );

const block = (node: JSONContent, full = false): VNode | null => {
    const inner = () => (node.content ?? []).map((one) => block(one, full));

    if (full && node.type === 'blockMath') {
        return formula(String(node.attrs?.latex ?? ''), true);
    }

    if (full && node.type === 'image') {
        const src = String(node.attrs?.src ?? '');

        return PICTURE.test(src)
            ? h('img', {
                  src,
                  alt: node.attrs?.alt ?? '',
                  loading: 'lazy',
                  class: 'chat-doc-picture',
              })
            : null;
    }

    switch (node.type) {
        case 'paragraph':
            return h('p', inline(node.content, full));
        case 'heading':
            return h(
                'p',
                { class: 'font-semibold' },
                inline(node.content, full),
            );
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
        // A table, scrolled sideways rather than widening a phone's page
        case 'table':
            return h('div', { class: 'chat-doc-table' }, [
                h('table', [h('tbody', inner())]),
            ]);
        case 'tableRow':
            return h('tr', inner());
        case 'tableHeader':
            return h('th', inner());
        case 'tableCell':
            return h('td', inner());
        default:
            // Anything a chat doesn't draw: its words, if it has any
            return text(node) ? h('p', text(node)) : null;
    }
};

export default defineComponent({
    name: 'DocView',
    props: {
        doc: { type: Object as () => JSONContent, required: true },
        // Pictures and formulas drawn as well
        full: { type: Boolean, default: false },
    },
    // A fill-in-the-blanks question's box, for the gap of that number
    slots: Object as SlotsType<{ blank: { n: number } }>,
    setup(props, { slots }) {
        return () => {
            // Read here, so a formula is drawn again once KaTeX has come
            void katex.value;

            blankSlot = slots.blank as Slot | undefined;

            try {
                return h(
                    'div',
                    { class: 'chat-doc', 'data-chat-doc': '' },
                    (props.doc.content ?? []).map((node) =>
                        block(node, props.full),
                    ),
                );
            } finally {
                blankSlot = undefined;
            }
        };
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

.chat-doc-picture {
    max-width: 100%;
    max-height: 22rem;
    border-radius: 0.5em;
}

.chat-doc-value {
    border-radius: 0.25em;
    padding-inline: 0.2em;
    background: color-mix(in oklab, var(--primary) 18%, transparent);
    /* This much foreground keeps it readable in every theme, light and dark */
    color: color-mix(in oklab, var(--primary) 60%, var(--foreground));
    font-weight: 600;
    box-decoration-break: clone;
}

.chat-doc-math {
    max-width: 100%;
    overflow-x: auto;
}

.chat-doc-rule {
    border: 0;
    border-top: 1px solid color-mix(in oklab, currentColor 25%, transparent);
}

.chat-doc-table {
    max-width: 100%;
    overflow-x: auto;
}

.chat-doc-table table {
    border-collapse: collapse;
    font-size: 0.95em;
}

.chat-doc-table th,
.chat-doc-table td {
    border: 1px solid color-mix(in oklab, currentColor 20%, transparent);
    padding: 0.3em 0.6em;
    text-align: left;
    vertical-align: top;
}

.chat-doc-table th {
    font-weight: 600;
    background: color-mix(in oklab, currentColor 6%, transparent);
}

.chat-doc-table p {
    margin: 0;
}
</style>
