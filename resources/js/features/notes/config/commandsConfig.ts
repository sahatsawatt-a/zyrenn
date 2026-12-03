import type { Editor, Range } from '@tiptap/core';
import { NodeSelection } from '@tiptap/pm/state';
import type { SlashCommandItem } from '@/features/notes/composables/useSlashCommands';
import type { PickKind } from '@/lib/drive';
import {
    circuitExamples,
    defaultCircuit,
} from '@/features/boards/circuit/examples';
import { defaultPlot, plotExamples } from '@/features/notes/plot/examples';
import {
    defaultTiming,
    timingExamples,
} from '@/features/notes/timing/examples';
import {
    DEFAULT_LEVELS,
    TOC_LANGUAGE,
    writeLevels,
} from '@/features/notes/lib/toc';
import { defaultMermaidTemplate, mermaidTemplates } from './mermaidTemplates';

// Fired on the editor DOM so TiptapEditor opens the LaTeX popover for a new formula
export const MATH_EDIT_EVENT = 'math:edit';

// Fired on the editor DOM so EmojiInsert opens the emoji list at the caret
export const EMOJI_PICK_EVENT = 'emoji:pick';

// Fired on the editor DOM so TiptapEditor opens its picker; the detail says
// for what ('image', 'video', 'model', or 'media' for both of the first) and,
// when it isn't the caret, where the choice goes; "carousel" puts what is
// chosen in a new carousel there
export const MEDIA_PICK_EVENT = 'media:pick';

export type MediaPick =
    | PickKind
    | { kind: PickKind; pos?: number; carousel?: boolean };

const insertMath = (
    editor: Editor,
    range: Range,
    type: 'inline' | 'block',
    latex: string,
) => {
    const nodeName = type === 'block' ? 'blockMath' : 'inlineMath';

    editor
        .chain()
        .focus()
        .deleteRange(range)
        .insertContent({ type: nodeName, attrs: { latex } })
        .run();

    // Find the formula just inserted (it sits right before the cursor)
    const { doc, selection } = editor.state;
    let pos: number | null = null;
    doc.nodesBetween(
        Math.max(0, range.from - 2),
        Math.min(doc.content.size, selection.to + 1),
        (node, nodePos) => {
            if (node.type.name === nodeName) pos = nodePos;
        },
    );

    if (pos !== null) {
        editor.view.dom.dispatchEvent(
            new CustomEvent(MATH_EDIT_EVENT, { detail: { type, pos } }),
        );
    }
};

export const commandItems: SlashCommandItem[] = [
    {
        title: 'Heading 1',
        description: 'Big section heading.',
        icon: 'H1',
        keywords: ['h1', '#', 'title', 'heading', 'header', 'big'],
        command: ({ editor, range }) =>
            editor
                .chain()
                .focus()
                .deleteRange(range)
                .setNode('heading', { level: 1 })
                .run(),
    },
    {
        title: 'Heading 2',
        description: 'Medium section heading.',
        icon: 'H2',
        keywords: ['h2', '##', 'subtitle', 'subheading', 'heading', 'header'],
        command: ({ editor, range }) =>
            editor
                .chain()
                .focus()
                .deleteRange(range)
                .setNode('heading', { level: 2 })
                .run(),
    },
    {
        title: 'Heading 3',
        description: 'Small section heading.',
        icon: 'H3',
        keywords: ['h3', '###', 'heading', 'header', 'small heading'],
        command: ({ editor, range }) =>
            editor
                .chain()
                .focus()
                .deleteRange(range)
                .setNode('heading', { level: 3 })
                .run(),
    },
    {
        title: 'To-do List',
        description: 'Track tasks with checkboxes.',
        icon: '☑️',
        keywords: [
            'todo',
            'task',
            'tasks',
            'checkbox',
            'checklist',
            'check',
            '[]',
        ],
        command: ({ editor, range }) =>
            editor.chain().focus().deleteRange(range).toggleTaskList().run(),
    },
    {
        title: 'Callout',
        description: 'Make writing stand out.',
        icon: '💡',
        keywords: [
            'note',
            'info',
            'tip',
            'warning',
            'alert',
            'highlight',
            'box',
            'aside',
        ],
        command: ({ editor, range }) =>
            editor.chain().focus().deleteRange(range).wrapIn('callout').run(),
    },
    {
        title: 'Synced block',
        description: 'The same words in several notes, changed in one place.',
        icon: '🔄',
        keywords: [
            'sync',
            'synced',
            'reuse',
            'shared',
            'transclude',
            'embed',
            'mirror',
            'linked',
            'reference',
        ],
        // Made, or found, in the block itself (see SyncedBlock). The caret goes
        // to its search box, so focus() is left out: it would take the caret
        // back a frame later, and what is typed by then would be in the note
        command: ({ editor, range }) =>
            editor
                .chain()
                .deleteRange(range)
                .insertContent({ type: 'synced' })
                // Put before words of its own line, it leaves the caret in
                // them: the block is what is chosen, or its search never asks
                // for the keys
                .command(({ tr }) => {
                    tr.doc.nodesBetween(
                        Math.max(0, range.from - 2),
                        tr.selection.to,
                        (node, pos) => {
                            if (
                                node.type.name === 'synced' &&
                                !node.attrs.ref
                            ) {
                                tr.setSelection(
                                    NodeSelection.create(tr.doc, pos),
                                );
                            }
                        },
                    );

                    return true;
                })
                .run(),
    },
    {
        title: 'Emoji',
        description: 'Find one by a word and put it in.',
        icon: '😀',
        keywords: [
            'emoji',
            'emoticon',
            'smiley',
            'face',
            'icon',
            'sticker',
            'อีโมจิ',
            'อิโมจิ',
        ],
        command: ({ editor, range }) => {
            editor.chain().focus().deleteRange(range).run();
            editor.view.dom.dispatchEvent(new CustomEvent(EMOJI_PICK_EVENT));
        },
    },
    {
        title: 'Numbered List',
        description: 'Create a list with sequential numbers.',
        icon: '1.',
        keywords: ['ol', '1.', 'ordered', 'numbers', 'steps', 'list'],
        command: ({ editor, range }) =>
            editor.chain().focus().deleteRange(range).toggleOrderedList().run(),
    },
    {
        title: 'Quote',
        description: 'Capture a quote or citation.',
        icon: '”',
        keywords: ['blockquote', 'citation', 'cite', '>', 'quotation'],
        command: ({ editor, range }) =>
            editor.chain().focus().deleteRange(range).toggleBlockquote().run(),
    },
    // 💡 Premium Upgraded Code Block option
    {
        title: 'Code Block',
        description: 'Snippets with syntax highlighting.',
        icon: '‹›',
        keywords: ['code', '```', 'snippet', 'pre', 'program', 'source'],
        command: ({ editor, range }) =>
            editor.chain().focus().deleteRange(range).toggleCodeBlock().run(),
    },
    {
        title: 'Table',
        description: 'Rows and columns with a header row.',
        icon: '▦',
        keywords: ['grid', 'spreadsheet', 'rows', 'columns', 'tbl', 'cells'],
        command: ({ editor, range }) =>
            editor
                .chain()
                .focus()
                .deleteRange(range)
                .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
                .run(),
    },
    {
        title: 'Image',
        description: 'Upload, pick from Drive, or link.',
        icon: '🖼️',
        keywords: [
            'picture',
            'photo',
            'upload',
            'img',
            'drive',
            'pic',
            'image',
            'png',
            'jpg',
            'gif',
        ],
        command: ({ editor, range }) => {
            editor.chain().focus().deleteRange(range).run();
            editor.view.dom.dispatchEvent(
                new CustomEvent(MEDIA_PICK_EVENT, { detail: 'image' }),
            );
        },
    },
    {
        title: 'Video',
        description: 'Play a video from Drive, an upload, a link or YouTube.',
        icon: '🎬',
        keywords: ['movie', 'clip', 'film', 'mp4', 'upload', 'drive', 'vid'],
        command: ({ editor, range }) => {
            editor.chain().focus().deleteRange(range).run();
            editor.view.dom.dispatchEvent(
                new CustomEvent(MEDIA_PICK_EVENT, { detail: 'video' }),
            );
        },
    },
    {
        title: 'Carousel',
        description: 'Several pictures and videos, one at a time, slid across.',
        icon: '🎠',
        keywords: [
            'slides',
            'slideshow',
            'gallery',
            'album',
            'swipe',
            'pictures',
            'photos',
            'images',
        ],
        command: ({ editor, range }) => {
            editor.chain().focus().deleteRange(range).run();

            const detail: MediaPick = { kind: 'media', carousel: true };
            editor.view.dom.dispatchEvent(
                new CustomEvent(MEDIA_PICK_EVENT, { detail }),
            );
        },
    },
    {
        title: '3D model',
        description: 'Show a 3D model to turn: STL, GLB, OBJ, 3MF or PLY.',
        icon: '🧊',
        keywords: [
            '3d',
            'model',
            'stl',
            'glb',
            'gltf',
            'obj',
            '3mf',
            'ply',
            'cad',
            'print',
            'enclosure',
            'mesh',
        ],
        command: ({ editor, range }) => {
            editor.chain().focus().deleteRange(range).run();
            editor.view.dom.dispatchEvent(
                new CustomEvent(MEDIA_PICK_EVENT, { detail: 'model' }),
            );
        },
    },
    {
        title: '3D design',
        description: 'Show one of your designs, built as it is now.',
        icon: '📐',
        keywords: ['3d', 'design', 'cad', 'part', 'enclosure', 'case'],
        // Chosen in the block itself (see ModelBlock)
        command: ({ editor, range }) =>
            editor
                .chain()
                .focus()
                .deleteRange(range)
                .insertContent({
                    type: 'codeBlock',
                    attrs: { language: 'model' },
                })
                .run(),
    },
    {
        title: 'Part',
        description:
            'A part from the Parts page: its 3D, seen working, and what it is rated for.',
        icon: '🔌',
        keywords: [
            'part',
            'component',
            'parts',
            'led',
            'resistor',
            'servo',
            'sensor',
            'arduino',
            'electronics',
            '3d',
        ],
        // Chosen in the block itself (see PartBlock)
        command: ({ editor, range }) =>
            editor
                .chain()
                .focus()
                .deleteRange(range)
                .insertContent({
                    type: 'codeBlock',
                    attrs: { language: 'part' },
                })
                .run(),
    },
    {
        title: 'Robot challenge',
        description:
            'A task a robot does in the physics: the reader programs it in blocks, and Run says whether it was done.',
        icon: '🏆',
        keywords: [
            'robot',
            'challenge',
            'blocks',
            'program',
            'physics',
            'task',
            'mechatronics',
        ],
        // Chosen in the block itself (see ChallengeBlock)
        command: ({ editor, range }) =>
            editor
                .chain()
                .focus()
                .deleteRange(range)
                .insertContent({
                    type: 'codeBlock',
                    attrs: { language: 'challenge' },
                })
                .run(),
    },
    {
        title: 'YouTube',
        description: 'Play a YouTube video, from its link.',
        icon: '▶️',
        keywords: ['youtube', 'yt', 'video link'],
        // An empty player that asks for the link (YouTubeView)
        command: ({ editor, range }) =>
            editor
                .chain()
                .focus()
                .deleteRange(range)
                .insertContent({ type: 'youtube' })
                .run(),
    },
    {
        title: 'Inline Math',
        description: 'LaTeX formula inside a line of text.',
        icon: '∑',
        keywords: ['math', 'latex', 'katex', 'formula', '$', 'inline'],
        command: ({ editor, range }) =>
            insertMath(editor, range, 'inline', 'E = mc^2'),
    },
    {
        title: 'Equation',
        description: 'Centered LaTeX equation block.',
        icon: '∫',
        keywords: [
            'math',
            'latex',
            'katex',
            'formula',
            'block',
            '$$',
            'formula block',
        ],
        command: ({ editor, range }) =>
            insertMath(
                editor,
                range,
                'block',
                '\\int_0^1 x^2\\,dx = \\frac{1}{3}',
            ),
    },
    {
        title: 'Bullet List',
        description: 'Create a simple bulleted list.',
        icon: '•',
        keywords: ['ul', '-', '*', 'unordered', 'bullets', 'points', 'list'],
        command: ({ editor, range }) =>
            editor.chain().focus().deleteRange(range).toggleBulletList().run(),
    },
    {
        title: 'Text',
        description: 'Just start writing plain text.',
        icon: '📄',
        keywords: ['p', 'paragraph', 'plain', 'normal', 'body', 'words'],
        command: ({ editor, range }) =>
            editor
                .chain()
                .focus()
                .deleteRange(range)
                .toggleNode('paragraph', 'paragraph')
                .run(),
    },
    {
        title: 'Page Break',
        description: 'Start a new page here in the PDF.',
        icon: '⤓',
        keywords: ['break', 'new page', 'pdf', 'print', 'pagebreak'],
        command: ({ editor, range }) =>
            editor.chain().focus().deleteRange(range).setPageBreak().run(),
    },
    {
        title: 'Table of contents',
        description: 'The note’s headings, listed as they are now.',
        icon: '☰',
        keywords: ['toc', 'contents', 'outline', 'headings', 'index'],
        // With a line after it, so what is typed next is not in its hidden text
        command: ({ editor, range }) =>
            editor
                .chain()
                .focus()
                .deleteRange(range)
                .insertContent([
                    {
                        type: 'codeBlock',
                        attrs: { language: TOC_LANGUAGE },
                        content: [
                            { type: 'text', text: writeLevels(DEFAULT_LEVELS) },
                        ],
                    },
                    { type: 'paragraph' },
                ])
                .run(),
    },
    {
        title: 'Live value',
        description: 'A number from a trip or table, kept up to date: {{ … }}.',
        icon: '=',
        keywords: [
            'value',
            'formula',
            'total',
            'sum',
            'live',
            'variable',
            '{{',
            'number',
            'calc',
            'computed',
        ],
        command: ({ editor, range }) =>
            editor
                .chain()
                .focus()
                .deleteRange(range)
                // Opens to be written (see FormulaChip)
                .insertContent({ type: 'formula', attrs: { expression: '' } })
                .run(),
    },
    {
        title: 'Board',
        description: 'Show a board, or one of its frames, in this note.',
        icon: '▦',
        keywords: [
            'board',
            'canvas',
            'frame',
            'slide',
            'diagram',
            'whiteboard',
            'drawing',
            'sketch',
        ],
        command: ({ editor, range }) => {
            editor
                .chain()
                .focus()
                .deleteRange(range)
                .insertContent({
                    type: 'codeBlock',
                    attrs: { language: 'board' },
                    // Filled in from the block's own dropdowns
                    content: [{ type: 'text', text: 'ref: \nframe: all' }],
                })
                .run();
        },
    },
    {
        title: 'Trip',
        description: 'Show a trip, or one day of it, in this note.',
        icon: '✈',
        keywords: [
            'trip',
            'travel',
            'itinerary',
            'day',
            'plan',
            'holiday',
            'journey',
        ],
        command: ({ editor, range }) => {
            editor
                .chain()
                .focus()
                .deleteRange(range)
                .insertContent({
                    type: 'codeBlock',
                    attrs: { language: 'trip' },
                    // Filled in from the block's own dropdowns
                    content: [{ type: 'text', text: 'ref: \nday: all' }],
                })
                .run();
        },
    },
    {
        title: 'Table view',
        description:
            'Show one of your tables here: as a table, gallery, board, calendar, chart or map.',
        icon: '▦',
        keywords: [
            'table',
            'database',
            'view',
            'gallery',
            'board',
            'kanban',
            'calendar',
            'chart',
            'graph',
            'embed',
            'rows',
        ],
        command: ({ editor, range }) => {
            editor
                .chain()
                .focus()
                .deleteRange(range)
                .insertContent({
                    type: 'codeBlock',
                    attrs: { language: 'table' },
                    // Filled in from the block's own dropdowns
                    content: [{ type: 'text', text: 'table: \nview: table' }],
                })
                .run();
        },
    },
    {
        title: 'Link',
        description:
            'A link shown as a card, with its page’s title and picture.',
        icon: '🔗',
        keywords: [
            'url',
            'link',
            'web',
            'website',
            'site',
            'href',
            'bookmark',
            'card',
            'embed',
            'preview',
            'http',
        ],
        command: ({ editor, range }) => {
            editor
                .chain()
                .focus()
                .deleteRange(range)
                // Asks for the link itself (see LinkCard)
                .insertContent({
                    type: 'codeBlock',
                    attrs: { language: 'link' },
                })
                .run();
        },
    },
    {
        title: 'Map',
        description: 'Show a place on a map in this note.',
        icon: '📍',
        keywords: [
            'map',
            'place',
            'location',
            'address',
            'pin',
            'where',
            'gps',
            'coordinates',
            'spot',
            'venue',
            'directions',
            'geo',
        ],
        command: ({ editor, range }) => {
            editor
                .chain()
                .focus()
                .deleteRange(range)
                // Chosen in the block's own search (see MapBlock)
                .insertContent({
                    type: 'codeBlock',
                    attrs: { language: 'map' },
                })
                .run();
        },
    },
    {
        title: 'Mermaid Diagram',
        description: 'Flowcharts, sequence, gantt, pie and 20+ more.',
        icon: '◇',
        // e.g. "/pie" or "/gantt" finds this item; pick the type from the block's menu
        keywords: [
            'diagram',
            'chart',
            'graph',
            ...mermaidTemplates.map((template) => template.label),
        ],
        command: ({ editor, range }) => {
            editor
                .chain()
                .focus()
                .deleteRange(range)
                .insertContent({
                    type: 'codeBlock',
                    attrs: { language: 'mermaid' },
                    content: [
                        { type: 'text', text: defaultMermaidTemplate.source },
                    ],
                })
                .run();
        },
    },
    {
        title: 'Circuit',
        description: 'A schematic drawn from a few lines of text.',
        icon: '⏚',
        keywords: [
            'electrical',
            'electronics',
            'schematic',
            'wiring',
            'resistor',
            ...circuitExamples.map((example) => example.label),
        ],
        command: ({ editor, range }) => {
            editor
                .chain()
                .focus()
                .deleteRange(range)
                .insertContent({
                    type: 'codeBlock',
                    attrs: { language: 'circuit' },
                    content: [{ type: 'text', text: defaultCircuit.source }],
                })
                .run();
        },
    },
    {
        title: 'Timing diagram',
        description: 'Signals over time, drawn from a row of steps each.',
        icon: '⎍',
        keywords: [
            'timing',
            'waveform',
            'signal',
            'clock',
            'digital',
            'protocol',
            'spi',
            'i2c',
            'uart',
            'pwm',
            ...timingExamples.map((example) => example.label),
        ],
        command: ({ editor, range }) => {
            editor
                .chain()
                .focus()
                .deleteRange(range)
                .insertContent({
                    type: 'codeBlock',
                    attrs: { language: 'timing' },
                    content: [{ type: 'text', text: defaultTiming.source }],
                })
                .run();
        },
    },
    {
        title: 'Graph',
        description: 'A curve from a formula, with values to slide.',
        icon: '📈',
        keywords: [
            'plot',
            'chart',
            'curve',
            'formula',
            'function',
            'slider',
            ...plotExamples.map((example) => example.label),
        ],
        command: ({ editor, range }) => {
            editor
                .chain()
                .focus()
                .deleteRange(range)
                .insertContent({
                    type: 'codeBlock',
                    attrs: { language: 'plot' },
                    content: [{ type: 'text', text: defaultPlot.source }],
                })
                .run();
        },
    },
    {
        title: 'Exercise',
        description:
            'One from Exercises, done here: checked, scored, each try kept.',
        icon: '📝',
        // A quiz is an exercise now: /quiz finds it
        keywords: [
            'exercise',
            'exercises',
            'quiz',
            'homework',
            'assignment',
            'questions',
            'test',
            'exam',
            'check yourself',
            'lesson',
        ],
        // Chosen or made in the block itself (see ExerciseBlock)
        command: ({ editor, range }) =>
            editor
                .chain()
                .focus()
                .deleteRange(range)
                .insertContent({
                    type: 'codeBlock',
                    attrs: { language: 'exercise' },
                })
                .run(),
    },
    {
        title: 'Song',
        description: 'One of your songs from Music, played here.',
        icon: '🎵',
        keywords: ['song', 'music', 'beat', 'audio', 'track', 'tune'],
        // Chosen in the block itself (see SongBlock)
        command: ({ editor, range }) =>
            editor
                .chain()
                .focus()
                .deleteRange(range)
                .insertContent({
                    type: 'codeBlock',
                    attrs: { language: 'song' },
                })
                .run(),
    },
    {
        title: 'Reveal',
        description: 'Kept out of sight until it is clicked: an answer.',
        icon: '▸',
        keywords: [
            'answer',
            'hint',
            'spoiler',
            'hide',
            'show',
            'toggle',
            'collapse',
            'details',
            'solution',
        ],
        command: ({ editor, range }) =>
            editor.chain().focus().deleteRange(range).wrapIn('reveal').run(),
    },
];
