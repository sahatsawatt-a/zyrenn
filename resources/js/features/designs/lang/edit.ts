// A design's text changed one line at a time, as the page's controls change
// it: a slider's size given a new value, keeping its range and its comment;
// a part moved, turned, sized or made a hole on the preview, its line written
// again from what was read of it. App\Support\Design\DesignText::change does
// the same for MCP.
import { SHAPE_OPTIONS, parseDesign, uncommented } from './parse';
import type { PartLine, SizeLine } from './parse';

/** A number as a size is written: no floating-point noise. */
export const written = (value: number) => String(Math.round(value * 1e4) / 1e4);

/** The text with size `name` set to `value`; as it was when there is none. */
export function setSize(source: string, name: string, value: number): string {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const line = new RegExp(
        `^(\\s*let\\s+${escaped}\\s*=\\s*)(.*?)(\\s+(?:from|to|step)\\s.*|\\s*//.*)?$`,
        'm',
    );

    return source.replace(
        line,
        (_, start: string, __: string, rest = '') =>
            `${start}${written(value)}${rest}`,
    );
}

// ---- parts, as the preview changes them (moved, turned, sized, made a hole) ----

/** A part as its line is written, from what parseDesign read of it. */
export function writePart(part: PartLine): string {
    const body =
        part.shape === 'text'
            ? `"${part.text ?? ''}"`
            : part.shape === 'prism' ||
                part.shape === 'revolve' ||
                part.shape === 'tube'
              ? part.points.map((point) => point.join(', ')).join('; ')
              : part.shape === 'component'
                ? (part.ref ?? '')
                : part.args.join(', ');
    const options = SHAPE_OPTIONS[part.shape]
        .filter((word) => part.options[word] !== undefined)
        .map((word) => ` ${word} ${part.options[word]}`)
        .join('');
    const at = part.at ? ` at ${part.at.join(', ')}` : '';
    const turn = part.turn ? ` turn ${part.turn.join(', ')}` : '';
    const repeat = part.repeat
        .map((r) => ` repeat ${r.count} every ${r.every} along ${r.along}`)
        .join('');
    const mirror = part.mirror.length
        ? ` mirror ${part.mirror.join(', ')}`
        : '';
    const color = part.color ? ` color ${part.color}` : '';
    const ghost = part.ghost ? ' ghost' : '';
    const wrap = part.wrap ? ' wrap' : '';

    return `${part.name}: ${part.hole ? 'hole ' : ''}${part.shape} ${body}${options}${at}${turn}${repeat}${mirror}${color}${ghost}${wrap}`;
}

const lineOf = (source: string, name: string) =>
    parseDesign(source).parts.find((part) => part.name === name) ?? null;

/**
 * The text with line `at` (counted from 1) written as `text`: its indent and
 * its comment kept.
 */
function rewrite(source: string, at: number, text: string): string {
    const lines = source.split('\n');
    const old = lines[at - 1];
    const indent = /^\s*/.exec(old)?.[0] ?? '';
    const comment = /\s+\/\/.*$/.exec(
        old.replace(/"[^"]*"/g, (q) => ' '.repeat(q.length)),
    )?.[0];
    const kept = comment ? old.slice(old.length - comment.length) : '';
    lines[at - 1] = `${indent}${text}${kept}`;

    return lines.join('\n');
}

/**
 * The text with part `name` changed by `change`, written again in place: its
 * indent and its comment kept. As it was when there is no such part.
 */
export function changePart(
    source: string,
    name: string,
    change: (part: PartLine) => PartLine,
): string {
    const part = lineOf(source, name);

    return part
        ? rewrite(source, part.line, writePart(change(structuredClone(part))))
        : source;
}

/**
 * The text with part `name` swapped with the part above it (-1) or below it
 * (1): each part is added to or cut from those above it, so this changes
 * what it does. The lines between, sizes and comments, stay where they are.
 */
export function movePart(source: string, name: string, by: -1 | 1): string {
    const parts = parseDesign(source).parts;
    const at = parts.findIndex((part) => part.name === name);
    const other = parts[at + by];

    if (at < 0 || !other) {
        return source;
    }

    const lines = source.split('\n');
    const [a, b] = [parts[at].line - 1, other.line - 1];
    [lines[a], lines[b]] = [lines[b], lines[a]];

    return lines.join('\n');
}

/** A name for a new part, not yet taken: "box", then "box2", "box3"… */
export function freeName(source: string, base: string): string {
    const taken = new Set(parseDesign(source).parts.map((part) => part.name));
    let name = base;

    for (let n = 2; taken.has(name); n++) {
        name = `${base}${n}`;
    }

    return name;
}

/** The text with a part line added at the end. */
export const addPart = (source: string, line: string): string =>
    `${source.replace(/\s*$/, '')}\n${line}\n`;

/** The text without part `name`'s line. */
export function removePart(source: string, name: string): string {
    const part = lineOf(source, name);

    if (!part) {
        return source;
    }

    const lines = source.split('\n');
    lines.splice(part.line - 1, 1);

    return lines.join('\n');
}

/** The text with a copy of part `name` just after it, `offset` along x. Answers with the copy's name. */
export function duplicatePart(
    source: string,
    name: string,
    offset: number,
): { source: string; name: string } {
    const part = lineOf(source, name);

    if (!part) {
        return { source, name };
    }

    const copy = freeName(source, name.replace(/\d+$/, ''));
    const [x = '0', y = '0', z = '0'] = part.at ?? [];
    // A number moves by the offset; a formula has it added
    const moved = Number.isFinite(Number(x))
        ? written(Number(x) + offset)
        : `${x} + ${offset}`;
    const line = writePart({
        ...structuredClone(part),
        name: copy,
        at: [moved, y, z],
    });
    const lines = source.split('\n');
    lines.splice(part.line, 0, line);

    return { source: lines.join('\n'), name: copy };
}

/**
 * The text with a setting ("color", "units") set to `value`: its line
 * changed, or written before the first part; taken away when null.
 */
export function setSetting(
    source: string,
    name: 'color' | 'units',
    value: string | null,
): string {
    const lines = source.split('\n');
    const at = lines.findIndex((line) =>
        new RegExp(`^\\s*${name}\\s*:`).test(line),
    );

    if (at >= 0) {
        if (value === null) {
            lines.splice(at, 1);
        } else {
            lines[at] = `${name}: ${value}`;
        }

        return lines.join('\n');
    }

    if (value === null) {
        return source;
    }

    const first = parseDesign(source).parts[0]?.line ?? lines.length + 1;
    lines.splice(first - 1, 0, `${name}: ${value}`);

    return lines.join('\n');
}

// ---- sizes, as the builder changes them ----

/** A size as its line is written: "let w = 60 from 30 to 150 step 5". */
export function writeSize(size: SizeLine): string {
    const range =
        size.from !== null && size.to !== null
            ? ` from ${size.from} to ${size.to}`
            : '';
    const step = range && size.step !== null ? ` step ${size.step}` : '';

    return `let ${size.name} = ${size.value}${range}${step}`;
}

const sizeOf = (source: string, name: string) =>
    parseDesign(source).sizes.find((size) => size.name === name) ?? null;

/** The text with size `name` changed by `change`, its comment kept. */
export function changeSize(
    source: string,
    name: string,
    change: (size: SizeLine) => SizeLine,
): string {
    const size = sizeOf(source, name);

    return size
        ? rewrite(source, size.line, writeSize(change(structuredClone(size))))
        : source;
}

/**
 * The text with a new size: after the last size, or before the first part
 * or setting when there are none yet, after any comment at the top.
 */
export function addSize(source: string, name: string, value: string): string {
    const read = parseDesign(source);
    const lines = source.split('\n');
    const line = `let ${name} = ${value}`;
    const last = read.sizes.at(-1)?.line;

    if (last !== undefined) {
        lines.splice(last, 0, line);

        return lines.join('\n');
    }

    const first = lines.findIndex((text) => {
        const code = uncommented(text).trim();

        return code !== '';
    });

    if (first < 0) {
        return `${source.replace(/\s*$/, '')}${source.trim() ? '\n' : ''}${line}\n`;
    }

    lines.splice(first, 0, line);

    return lines.join('\n');
}

/** A size's name where it stands as a word, outside quotes and comments. */
const wordOf = (name: string) =>
    new RegExp(
        `(?<![A-Za-z0-9_])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9_])`,
        'g',
    );

/**
 * Each line's formulas, as `edit` gives them back: what follows a part's
 * name or a size's "=", outside its quotes and comment.
 */
function formulas(
    source: string,
    edit: (code: string, line: number) => string,
): string {
    return source
        .split('\n')
        .map((text, index) => {
            const code = uncommented(text);
            const comment = text.slice(code.length);
            // Where the formulas start: after "let name =" or "name:"
            const head =
                /^\s*let\s+[^=\s]+\s*=/.exec(code)?.[0] ??
                /^\s*[^:\s]+\s*:/.exec(code)?.[0] ??
                '';
            // Quoted words (a text's) are kept as they are
            const pieces = code.slice(head.length).split(/("[^"]*")/);

            return (
                head +
                pieces
                    .map((piece, at) =>
                        at % 2 === 1 ? piece : edit(piece, index + 1),
                    )
                    .join('') +
                comment
            );
        })
        .join('\n');
}

/** How many lines other than its own use size `name`. */
export function sizeUses(source: string, name: string): number {
    const own = sizeOf(source, name)?.line;
    const used = new Set<number>();
    const word = wordOf(name);

    formulas(source, (code, line) => {
        if (line !== own && word.test(code)) {
            used.add(line);
        }

        word.lastIndex = 0;

        return code;
    });

    return used.size;
}

/** The text with size `name` called `to`, in its own line and every formula that uses it. */
export function renameSize(source: string, name: string, to: string): string {
    const size = sizeOf(source, name);

    if (!size || name === to) {
        return source;
    }

    const renamed = changeSize(source, name, (line) => ({ ...line, name: to }));

    return formulas(renamed, (code, line) =>
        line === size.line ? code : code.replace(wordOf(name), to),
    );
}

/** The text without size `name`'s line. */
export function removeSize(source: string, name: string): string {
    const size = sizeOf(source, name);

    if (!size) {
        return source;
    }

    const lines = source.split('\n');
    lines.splice(size.line - 1, 1);

    return lines.join('\n');
}

// ---- quick maths, as the builder's fields offer it ----

/** Whether a formula is one term: a number, a name, or something in brackets. */
const single = (formula: string) =>
    /^-?[\w.]+$/.test(formula.trim()) ||
    /^\(.*\)$/.test(formula.trim()) ||
    // a product or quotient, which binds tighter than what it joins
    !/[+-]/.test(formula.trim().replace(/^-/, ''));

/** A formula made bigger or smaller by a click: written as the text reads it. */
export function quickMaths(
    formula: string,
    change: 'double' | 'half' | 'plus' | 'minus',
    name = '',
): string {
    const now = formula.trim();
    const number = Number(now);

    if (
        now !== '' &&
        Number.isFinite(number) &&
        (change === 'double' || change === 'half')
    ) {
        return written(change === 'double' ? number * 2 : number / 2);
    }

    if (change === 'double' || change === 'half') {
        const by = change === 'double' ? '* 2' : '/ 2';
        // "2 * w" halved is w
        const twice = /^2 \* ([A-Za-z_]\w*)$/.exec(now);

        if (change === 'half' && twice) {
            return twice[1];
        }

        if (change === 'double' && /^[A-Za-z_]\w*$/.test(now)) {
            return `2 * ${now}`;
        }

        return single(now) ? `${now} ${by}` : `(${now}) ${by}`;
    }

    const sign = change === 'plus' ? '+' : '-';

    if (now === '' || now === '0') {
        return change === 'plus' ? name : `-${name}`;
    }

    // The same size again: counted, not repeated -- w - wall - wall is w - 2 * wall
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const again = new RegExp(
        `^(.*?)\\s*\\${sign}\\s*(?:(\\d+(?:\\.\\d+)?) \\* )?${escaped}$`,
    ).exec(now);

    if (again && again[1] !== '') {
        const times = Number(again[2] ?? 1) + 1;

        return `${again[1]} ${sign} ${times} * ${name}`;
    }

    return `${now} ${sign} ${name}`;
}

/** Edits apart, for "did you mean": how many letters to change, add or take away. */
const distance = (a: string, b: string): number => {
    const row = Array.from({ length: b.length + 1 }, (_, i) => i);

    for (let i = 1; i <= a.length; i++) {
        let last = row[0];
        row[0] = i;

        for (let j = 1; j <= b.length; j++) {
            const kept = row[j];
            row[j] = Math.min(
                row[j] + 1,
                row[j - 1] + 1,
                last +
                    (a[i - 1].toLowerCase() === b[j - 1].toLowerCase() ? 0 : 1),
            );
            last = kept;
        }
    }

    return row[b.length];
};

/** The name among `names` that `word` was most likely meant to be, or null. */
export function closestName(word: string, names: string[]): string | null {
    let best: string | null = null;
    // A slip or two -- two letters swapped is two -- more for a longer word
    let least = Math.max(1, Math.floor(word.length / 3)) + 1.5;

    for (const name of names) {
        const apart = name.toLowerCase().startsWith(word.toLowerCase())
            ? 0.5
            : distance(word, name);

        if (apart < least) {
            least = apart;
            best = name;
        }
    }

    return best;
}

/** Where a part keeps its numbers: each a formula as written, by its place in the line. */
const numbersOf = (part: PartLine): string[] => [
    ...part.args,
    ...Object.values(part.options),
    ...(part.at ?? []),
    ...(part.turn ?? []),
    ...part.repeat.flatMap((row) => [row.count, row.every]),
    ...part.points.flat(),
];

/** How many of the parts' numbers are written as exactly `number`. */
export function countNumber(source: string, number: string): number {
    return parseDesign(source)
        .parts.flatMap(numbersOf)
        .filter((each) => each.trim() === number.trim()).length;
}

/** The text with every one of the parts' numbers written as `number` made `name` instead. */
export function linkNumber(
    source: string,
    number: string,
    name: string,
): string {
    const swap = (each: string) =>
        each.trim() === number.trim() ? name : each;
    let out = source;

    for (const part of parseDesign(source).parts) {
        if (!numbersOf(part).some((each) => each.trim() === number.trim())) {
            continue;
        }

        out = changePart(out, part.name, (line) => ({
            ...line,
            args: line.args.map(swap),
            options: Object.fromEntries(
                Object.entries(line.options).map(([word, value]) => [
                    word,
                    swap(value),
                ]),
            ),
            at: line.at ? (line.at.map(swap) as typeof line.at) : null,
            turn: line.turn ? (line.turn.map(swap) as typeof line.turn) : null,
            repeat: line.repeat.map((row) => ({
                ...row,
                count: swap(row.count),
                every: swap(row.every),
            })),
            points: line.points.map(
                ([x, y]) => [swap(x), swap(y)] as [string, string],
            ),
        }));
    }

    return out;
}
