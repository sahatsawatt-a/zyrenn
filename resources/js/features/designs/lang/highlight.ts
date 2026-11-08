import type { Completion, CompletionContext } from '@codemirror/autocomplete';
import { StreamLanguage } from '@codemirror/language';
import type { StreamParser } from '@codemirror/language';
import { SETTINGS, SHAPES, WORDS } from './parse';

// A design's text in the code field (lib/codeEditor): part names, shapes,
// the words a line reads by, numbers and comments each in their colour, and
// the shapes, words and sizes offered as they are typed.

// A robot's lines (robot.ts): a joint, a sensor, a move, the tip, and the
// words they read by -- coloured and offered as the rest are
export const ROBOT_WORDS = [
    'joint',
    'sensor',
    'move',
    'tip',
    'base',
    'hinge',
    'slide',
    'wheel',
    'motor',
    'servo',
    'dc',
    'none',
    'torque',
    'speed',
    'parts',
    'on',
    'facing',
    'fixed',
    'free',
    'distance',
    'line',
    'touch',
    'light',
    'tilt',
    'heading',
    'angle',
];

const shapes = new Set<string>(SHAPES);
const words = new Set<string>([...WORDS, ...SETTINGS, ...ROBOT_WORDS]);

// How a design's text is read into coloured words, line by line
export const designTokens: StreamParser<{ start: boolean }> = {
    name: 'design',
    startState: () => ({ start: true }),
    token(stream, state) {
        if (stream.sol()) {
            state.start = true;
        }

        if (stream.eatSpace()) {
            return null;
        }

        const first = state.start;
        state.start = false;

        if (stream.match('//')) {
            stream.skipToEnd();

            return 'comment';
        }

        if (stream.match(/^"[^"]*"?/)) {
            return 'string';
        }

        // A part's name, before its colon
        if (first && stream.match(/^[A-Za-z_][\w-]*(?=\s*:)/)) {
            return words.has(stream.current()) ? 'keyword' : 'property';
        }

        if (stream.match(/^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i)) {
            return 'number';
        }

        if (stream.match(/^[A-Za-z_]\w*/)) {
            const word = stream.current();

            return shapes.has(word)
                ? 'type'
                : words.has(word)
                  ? 'keyword'
                  : 'variable';
        }

        stream.next();

        return null;
    },
};

export const designLanguage = StreamLanguage.define(designTokens);

const OFFERED: Completion[] = [
    ...SHAPES.map((label) => ({ label, type: 'type', detail: 'shape' })),
    ...[
        'hole',
        'at',
        'turn',
        'repeat',
        'every',
        'along',
        'mirror',
        'color',
        'round',
        'sides',
        'size',
        'depth',
        'height',
        'let',
        'from',
        'to',
        'step',
    ].map((label) => ({ label, type: 'keyword' })),
    ...ROBOT_WORDS.map((label) => ({
        label,
        type: 'keyword',
        detail: 'robot',
    })),
];

/** The shapes, words and sizes there are, for the word being typed. */
export const designCompletions =
    (sizes: () => string[]) => (context: CompletionContext) => {
        const before = context.matchBefore(/[A-Za-z_]\w*$/);

        if (!before || (before.from === before.to && !context.explicit)) {
            return null;
        }

        return {
            from: before.from,
            options: [
                ...OFFERED,
                ...sizes().map((label) => ({
                    label,
                    type: 'variable',
                    detail: 'size',
                })),
            ],
            validFor: /^\w*$/,
        };
    };
