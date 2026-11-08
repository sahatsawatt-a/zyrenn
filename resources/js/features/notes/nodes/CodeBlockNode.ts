import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight';
import { VueNodeViewRenderer } from '@tiptap/vue-3';
import type { VueNodeViewRendererOptions } from '@tiptap/vue-3';
import { Fragment } from '@tiptap/pm/model';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { createLowlight } from 'lowlight';

// 💡 THE UPGRADE: Load extensive programming language sets manually to guarantee tracking accuracy
import javascript from 'highlight.js/lib/languages/javascript';
import typescript from 'highlight.js/lib/languages/typescript';
import xml from 'highlight.js/lib/languages/xml'; // HTML wrapper helper
import css from 'highlight.js/lib/languages/css';
import php from 'highlight.js/lib/languages/php';
import python from 'highlight.js/lib/languages/python';
import sql from 'highlight.js/lib/languages/sql';
import json from 'highlight.js/lib/languages/json';
import markdown from 'highlight.js/lib/languages/markdown';
import bash from 'highlight.js/lib/languages/bash';
import rust from 'highlight.js/lib/languages/rust';
import plaintext from 'highlight.js/lib/languages/plaintext';

// Fallback Standard Highlight Code Block Component
import CodeBlockView from '@/features/notes/components/CodeBlockView.vue';
// Newly created Interactive Graphic Render Canvas Component
import MermaidBlock from '@/features/notes/components/MermaidBlock.vue';
// A circuit drawn from a few lines of text, with a board's own symbols
import CircuitBlock from '@/features/notes/components/CircuitBlock.vue';
// A graph drawn from a formula, or from the columns of a table
import PlotBlock from '@/features/notes/components/PlotBlock.vue';
// Signals over time, drawn from a row of steps for each
import TimingBlock from '@/features/notes/components/TimingBlock.vue';
// A board shown in the note, chosen from two dropdowns
import BoardBlock from '@/features/notes/components/BoardBlock.vue';
// A trip shown in the note, the whole of it or one day
import TripBlock from '@/features/notes/components/TripBlock.vue';
// One of the space's Tables, as a table, gallery, board, calendar, chart or map
import TableBlock from '@/features/notes/components/TableBlock.vue';
// A place shown on a small map
import MapBlock from '@/features/notes/components/MapBlock.vue';
// A link shown as a card: its page's picture, title and site
import LinkCard from '@/features/notes/components/LinkCard.vue';
// Questions to answer, marked as they are answered, the reader's best kept
import QuizBlock from '@/features/notes/components/QuizBlock.vue';
// A 3D model from the Drive, to turn
import ModelBlock from '@/features/notes/components/ModelBlock.vue';
import SongBlock from '@/features/notes/components/SongBlock.vue';
// A part from the Parts page: its 3D, seen working, and what it is rated for
import PartBlock from '@/features/notes/components/PartBlock.vue';
// A robot challenge to try in a lesson (#165)
import ChallengeBlock from '@/features/notes/components/ChallengeBlock.vue';
// One of the Exercises app's exercises, done in the note
import ExerciseBlock from '@/features/notes/components/ExerciseBlock.vue';
// The note's headings, listed as they are now
import TocBlock from '@/features/notes/components/TocBlock.vue';
import PrivateBlock from '@/features/notes/components/PrivateBlock.vue';
import { publicNote } from '@/features/notes/lib/publicNote';

const lowlight = createLowlight();

// Register languages into our compiler tracking index
lowlight.register('javascript', javascript);
lowlight.register('typescript', typescript);
lowlight.register('html', xml);
lowlight.register('css', css);
lowlight.register('php', php);
lowlight.register('python', python);
lowlight.register('sql', sql);
lowlight.register('json', json);
lowlight.register('markdown', markdown);
lowlight.register('bash', bash);
lowlight.register('rust', rust);
lowlight.register('plaintext', plaintext);
// Mermaid source has no highlight.js grammar; keep it from being auto-detected as another language
lowlight.register('mermaid', plaintext);
lowlight.register('circuit', plaintext);
lowlight.register('plot', plaintext);
lowlight.register('timing', plaintext);
// Nor does a board or a trip reference, a place, or a card's link: they are
// "key: value" lines naming what to show
lowlight.register('board', plaintext);
lowlight.register('trip', plaintext);
lowlight.register('table', plaintext);
lowlight.register('map', plaintext);
lowlight.register('link', plaintext);
// A quiz is lines of questions and their options
lowlight.register('quiz', plaintext);
// A 3D model is "key: value" lines too: the file, its name, its colour
lowlight.register('model', plaintext);
lowlight.register('part', plaintext);
lowlight.register('challenge', plaintext);
// An exercise is named by its ref: "ref: …", "title: …"
lowlight.register('exercise', plaintext);
// A song is named by its ref too: "ref: …", "title: …"
lowlight.register('song', plaintext);
// A table of contents only says which levels of heading to show: "levels: 1-3"
lowlight.register('toc', plaintext);

export const CodeBlockNode = CodeBlockLowlight.configure({
    lowlight,
    defaultLanguage: 'plaintext',
    HTMLAttributes: {
        class: 'custom-code-block',
    },
}).extend({
    // A block as it is drawn on the page -- its toolbar, its drawing, its
    // controls, its text -- read back as the block it is, however the page
    // comes to be read: pasted or dropped from a note on screen, or the
    // editor reading its own page again. Its kind is on its wrapper, its
    // text in its code (or, for one that keeps its text out of sight, on
    // the wrapper too); the rest is left out. Without, the toolbar's words
    // came back as paragraphs and the block as plain code (2026-10-25).
    parseHTML() {
        return [
            {
                tag: '[data-code-block][data-code-source]',
                priority: 60,
                preserveWhitespace: 'full',
                getAttrs: (element) => ({
                    language: element.getAttribute('data-code-block'),
                }),
                getContent: (element, schema) => {
                    const source = (element as HTMLElement).getAttribute(
                        'data-code-source',
                    );

                    return source
                        ? Fragment.from(schema.text(source))
                        : Fragment.empty;
                },
            },
            {
                tag: '[data-code-block]',
                priority: 60,
                preserveWhitespace: 'full',
                getAttrs: (element) => ({
                    language: element.getAttribute('data-code-block'),
                }),
                contentElement: (element) =>
                    (element as HTMLElement).querySelector<HTMLElement>(
                        '[data-node-view-content]',
                    ) ??
                    (element as HTMLElement).querySelector<HTMLElement>(
                        'code',
                    ) ??
                    document.createElement('code'),
            },
            ...(this.parent?.() ?? []),
        ];
    },

    addNodeView() {
        const EMBEDS = [
            'mermaid',
            'circuit',
            'plot',
            'timing',
            'board',
            'trip',
            'table',
            'map',
            'link',
            'quiz',
            'model',
            'part',
            'challenge',
            'exercise',
            'song',
            'toc',
        ] as const;
        // Those whose text is not on the page, only what it names
        const OUT_OF_SIGHT = new Set<string>([
            'board',
            'trip',
            'table',
            'map',
            'link',
            'model',
            'part',
            'challenge',
            'exercise',
            'song',
            'toc',
        ]);
        const kindOf = (
            node: ProseMirrorNode,
        ): (typeof EMBEDS)[number] | 'code' =>
            EMBEDS.find((kind) => kind === node.attrs.language) ?? 'code';

        // What a block's wrapper says of it, for it to be read back as itself
        // (parseHTML): its kind, and its text where that is not on the page
        const mark = (
            dom: Element | null | undefined,
            node: ProseMirrorNode,
        ) => {
            if (!(dom instanceof HTMLElement)) return;
            dom.setAttribute('data-code-block', node.attrs.language ?? '');

            if (OUT_OF_SIGHT.has(kindOf(node))) {
                dom.setAttribute('data-code-source', node.textContent);
            }
        };

        return (props) => {
            let dom: Element | null = null;

            // The view is picked once per node, so returning false when a
            // block changes kind makes ProseMirror rebuild it with the other
            // component
            const update: VueNodeViewRendererOptions['update'] = ({
                oldNode,
                newNode,
                updateProps,
            }) => {
                if (kindOf(oldNode) !== kindOf(newNode)) return false;
                updateProps();
                mark(dom, newNode);
                return true;
            };

            const views = {
                mermaid: MermaidBlock,
                circuit: CircuitBlock,
                plot: PlotBlock,
                timing: TimingBlock,
                board: BoardBlock,
                trip: TripBlock,
                table: TableBlock,
                map: MapBlock,
                link: LinkCard,
                quiz: QuizBlock,
                model: ModelBlock,
                part: PartBlock,
                challenge: ChallengeBlock,
                exercise: ExerciseBlock,
                song: SongBlock,
                toc: TocBlock,
                code: CodeBlockView,
            } as const;

            // Read through a public link, what is its owner's own -- a
            // board, a trip, a table, a map, a design of theirs -- is said,
            // not shown; a model from a file the note shows is shown
            const kind = kindOf(props.node);
            const kept =
                publicNote.value !== null &&
                (['board', 'trip', 'table', 'map', 'song'].includes(kind) ||
                    (kind === 'model' &&
                        /^design:/m.test(props.node.textContent)));

            const view = VueNodeViewRenderer(
                kept ? PrivateBlock : views[kind],
                { update },
            )(props);

            // A block that draws what its text names -- a board, a model, a
            // trip -- keeps the text out of the page. Tiptap gives it a
            // content element all the same, left off the page; and when
            // ProseMirror reads the note back from the page (an attribute
            // changed by a dialog, an extension, the browser) it finds that
            // element gone and takes the block's text for lost: the block was
            // saved empty. With none, its text is kept as it is.
            if (OUT_OF_SIGHT.has(kindOf(props.node))) {
                Object.defineProperty(view, 'contentDOM', { get: () => null });
            }

            dom = (view as { dom?: Element }).dom ?? null;
            mark(dom, props.node);

            return view;
        };
    },
});
