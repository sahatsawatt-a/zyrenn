// A circuit's text in the code field (lib/codeEditor), as parse.ts reads it:
// a part's name, what it is and its value coloured apart, wires and their
// ends, and as it is typed, what fits there -- what a part can be after its
// "NAME:", a part's own pins after "R1.", and the parts and nets already
// written at a wire's ends.
import type { Completion, CompletionContext } from '@codemirror/autocomplete';
import { StreamLanguage } from '@codemirror/language';
import type { StreamParser } from '@codemirror/language';
import {
    SYMBOLS,
    chipFrom,
    findSymbol,
    symbolForDesignator,
    symbolOf,
} from './symbols';
import type { SymbolDef } from './symbols';

// Lines that are not parts, though written as "word: ..."
const NOT_PARTS = new Set(['title', 'values']);
// Nets that need no part to be named
const NETS = ['gnd', 'vcc', 'out', 'in'];

type State = { start: boolean; kind: boolean };

export const circuitTokens: StreamParser<State> = {
    name: 'circuit',
    startState: () => ({ start: true, kind: false }),
    token(stream, state) {
        if (stream.sol()) {
            state.start = true;
            state.kind = false;
        }

        if (stream.eatSpace()) {
            return null;
        }

        if (stream.match('%%')) {
            stream.skipToEnd();

            return 'comment';
        }

        const first = state.start;
        state.start = false;

        // A part's name, before its colon
        if (first && stream.match(/^[A-Za-z_][\w-]*(?=\s*:)/)) {
            return NOT_PARTS.has(stream.current()) ? 'keyword' : 'property';
        }

        if (stream.eat(':')) {
            state.kind = true;

            return null;
        }

        if (stream.match('--')) {
            return 'operator';
        }

        // Its pins of its own, in brackets
        if (stream.match(/^\[[^\]]*\]?/)) {
            return 'string';
        }

        if (stream.match(/^@\w+/)) {
            return 'keyword';
        }

        if (stream.match(/^[+-]?\d[\w.]*/)) {
            state.kind = false;

            return 'number';
        }

        if (stream.match(/^[A-Za-z_][\w+-]*/)) {
            const word = stream.current();
            // What a part is: the first word after its colon, when it is one
            const kind = state.kind && !!findSymbol(word);
            state.kind = false;

            return kind ? 'type' : 'variable';
        }

        stream.next();

        return null;
    },
};

export const circuitLanguage = StreamLanguage.define(circuitTokens);

/** The parts written in a circuit's text, each with what it is. */
export function partsWritten(text: string): Map<string, SymbolDef | undefined> {
    const parts = new Map<string, SymbolDef | undefined>();

    for (const written of text.split('\n')) {
        const line = written.replace(/%%.*$/, '');
        const match = /^\s*([A-Za-z_][\w-]*)\s*:\s*(.*)$/.exec(line);

        if (!match || NOT_PARTS.has(match[1])) {
            continue;
        }

        const [, name, rest] = match;
        const pins = /\[([^\]]*)\]/.exec(rest);
        const first = rest.trim().split(/\s+/)[0] ?? '';

        parts.set(
            name,
            pins
                ? symbolOf(chipFrom(pins[1]))
                : (findSymbol(first) ?? symbolForDesignator(name)),
        );
    }

    return parts;
}

// What a part may be, once: the library's own words
const KINDS: Completion[] = [
    ...new Map(
        SYMBOLS.filter((symbol) => !symbol.id.startsWith('chip:')).map(
            (symbol) => [
                symbol.id,
                {
                    label: symbol.id,
                    type: 'type',
                    detail: symbol.label,
                } satisfies Completion,
            ],
        ),
    ).values(),
    {
        label: 'chip',
        type: 'type',
        detail: 'one of your own: chip NAME [A, B | C]',
    },
];

/** What fits where the cursor is in a circuit's text. */
export function circuitCompletions(context: CompletionContext) {
    const line = context.state.doc.lineAt(context.pos);
    const before = line.text.slice(0, context.pos - line.from);

    // "NAME: le" -- what the part is
    const kind = /^\s*([A-Za-z_][\w-]*)\s*:\s*([\w-]*)$/.exec(before);

    if (kind && !NOT_PARTS.has(kind[1])) {
        return {
            from: context.pos - kind[2].length,
            options: KINDS,
            validFor: /^[\w-]*$/,
        };
    }

    const parts = partsWritten(context.state.doc.toString());

    // "Q1.b" -- one of its pins
    const pin = /([A-Za-z_][\w-]*)\.([\w+-]*)$/.exec(before);

    if (pin) {
        const symbol = parts.get(pin[1]);

        if (!symbol) {
            return null;
        }

        return {
            from: context.pos - pin[2].length,
            options: symbol.pins.map((one) => ({
                label: one.name,
                type: 'property',
                detail: symbol.label,
            })),
            validFor: /^[\w+-]*$/,
        };
    }

    // A wire's end: a part, or a net
    if (/:/.test(before)) {
        return null;
    }

    const end = /([A-Za-z_][\w-]*)$/.exec(before);

    if (!end && !context.explicit) {
        return null;
    }

    return {
        from: context.pos - (end?.[1].length ?? 0),
        options: [
            ...[...parts.keys()].map((name) => ({
                label: name,
                type: 'variable',
                detail: parts.get(name)?.label ?? 'part',
            })),
            ...NETS.filter((net) => !parts.has(net)).map((net) => ({
                label: net,
                type: 'constant',
                detail: 'net',
            })),
        ],
        validFor: /^[\w-]*$/,
    };
}

/** The line a circuit's problem is on, from "Line 3: ...", if it says. */
export const problemLine = (error: string | null | undefined): number[] => {
    const at = /^Line (\d+):/.exec(error ?? '');

    return at ? [Number(at[1])] : [];
};
