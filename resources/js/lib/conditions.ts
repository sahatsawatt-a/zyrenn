// A condition in plain words -- [name] [is / is more than / contains / is
// empty …] [value], several joined by All or Any -- and the formula it is
// (app/Support/Formula), both ways. What the words can't say (brackets, sums,
// "and" mixed with "or") reads back as null: the formula is left as it is.

export type Op =
    | 'is'
    | 'is_not'
    | 'more'
    | 'less'
    | 'at_least'
    | 'at_most'
    | 'contains'
    | 'not_contains'
    | 'starts'
    | 'empty'
    | 'not_empty';

export type Row = {
    // A name the screen has: trigger.order.total, a, V
    left: string;
    op: Op;
    // Typed words or a number, or (`name`) another of the screen's names
    right: string;
    name?: boolean;
};

export type Condition = { join: 'and' | 'or'; rows: Row[] };

/** Each choice, as it is said. */
export const OPS: { op: Op; said: string }[] = [
    { op: 'is', said: 'is' },
    { op: 'is_not', said: 'is not' },
    { op: 'more', said: 'is more than' },
    { op: 'less', said: 'is less than' },
    { op: 'at_least', said: 'is at least' },
    { op: 'at_most', said: 'is at most' },
    { op: 'contains', said: 'contains' },
    { op: 'not_contains', said: 'does not contain' },
    { op: 'starts', said: 'starts with' },
    { op: 'empty', said: 'is empty' },
    { op: 'not_empty', said: 'is not empty' },
];

const SYMBOLS: Partial<Record<Op, string>> = {
    is: '=',
    is_not: '!=',
    more: '>',
    less: '<',
    at_least: '>=',
    at_most: '<=',
};

/** Whether the op is said with no value after it. */
export const alone = (op: Op): boolean => op === 'empty' || op === 'not_empty';

/** A typed value as the formula writes it: a number or true/false as itself, else quoted. */
export function literal(value: string): string {
    const trimmed = value.trim();

    if (/^-?\d+(\.\d+)?$/.test(trimmed) || /^(true|false)$/i.test(trimmed)) {
        return trimmed.toLowerCase();
    }

    return value.includes('"') ? `'${value}'` : `"${value}"`;
}

const rowFormula = (row: Row): string => {
    const right = row.name ? row.right.trim() : literal(row.right);

    switch (row.op) {
        case 'contains':
            return `contains(${row.left}, ${right})`;
        case 'not_contains':
            return `not contains(${row.left}, ${right})`;
        case 'starts':
            return `starts(${row.left}, ${right})`;
        case 'empty':
            return `coalesce(${row.left}, "") = ""`;
        case 'not_empty':
            return `coalesce(${row.left}, "") != ""`;
        default:
            return `${row.left} ${SYMBOLS[row.op]} ${right}`;
    }
};

/** The formula a condition is; rows with no name yet are left out. */
export function toFormula(condition: Condition): string {
    return condition.rows
        .filter((row) => row.left.trim() !== '')
        .map(rowFormula)
        .join(` ${condition.join} `);
}

// ---------------------------------------------------------------- reading

type Token =
    | { type: 'name'; value: string; from: number; to: number }
    | { type: 'string'; value: string; from: number; to: number }
    | { type: 'number'; value: string; from: number; to: number }
    | { type: 'bool'; value: string; from: number; to: number }
    | { type: 'op'; value: string; from: number; to: number };

function tokens(text: string): Token[] | null {
    const out: Token[] = [];
    let at = 0;

    while (at < text.length) {
        const char = text[at];

        if (/\s/.test(char)) {
            at++;
            continue;
        }

        if (char === '"' || char === "'") {
            const end = text.indexOf(char, at + 1);

            if (end < 0) {
                return null;
            }

            out.push({
                type: 'string',
                value: text.slice(at + 1, end),
                from: at,
                to: end + 1,
            });
            at = end + 1;
            continue;
        }

        const number = /^-?\d+(\.\d+)?/.exec(text.slice(at));

        if (number && (char !== '-' || out.at(-1)?.type === 'op')) {
            out.push({
                type: 'number',
                value: number[0],
                from: at,
                to: at + number[0].length,
            });
            at += number[0].length;
            continue;
        }

        const word = /^[\p{L}_][\p{L}\p{N}_]*/u.exec(text.slice(at));

        if (word) {
            const lower = word[0].toLowerCase();
            const type = ['and', 'or', 'not'].includes(lower)
                ? 'op'
                : ['true', 'false'].includes(lower)
                  ? 'bool'
                  : 'name';
            out.push({
                type,
                value: type === 'name' ? word[0] : lower,
                from: at,
                to: at + word[0].length,
            });
            at += word[0].length;
            continue;
        }

        const symbol = [
            '<=',
            '>=',
            '!=',
            '<>',
            '==',
            '=',
            '<',
            '>',
            '(',
            ')',
            ',',
            '.',
        ].find((one) => text.startsWith(one, at));

        if (!symbol) {
            return null;
        }

        out.push({
            type: 'op',
            value: symbol === '<>' ? '!=' : symbol === '==' ? '=' : symbol,
            from: at,
            to: at + symbol.length,
        });
        at += symbol.length;
    }

    return out;
}

/** Reads tokens from `at`; each reader answers what it read and where it ended, or null. */
class Reader {
    constructor(
        private text: string,
        private list: Token[],
    ) {}

    is(at: number, type: Token['type'], value?: string): boolean {
        const one = this.list[at];

        return (
            !!one &&
            one.type === type &&
            (value === undefined || one.value === value)
        );
    }

    /** A name as the screen writes it: trigger.order.total, node("check").ok, V. */
    path(at: number): { text: string; end: number } | null {
        if (!this.is(at, 'name')) {
            return null;
        }

        const from = this.list[at].from;
        let end = at + 1;

        for (;;) {
            if (
                this.is(end, 'op', '(') &&
                this.is(end + 1, 'string') &&
                this.is(end + 2, 'op', ')')
            ) {
                end += 3;
            } else if (this.is(end, 'op', '.') && this.is(end + 1, 'name')) {
                end += 2;
            } else {
                break;
            }
        }

        // A function called with something else is not a name
        if (this.is(end, 'op', '(')) {
            return null;
        }

        return { text: this.text.slice(from, this.list[end - 1].to), end };
    }

    /** What a row compares with: a typed value, or another name. */
    value(at: number): { right: string; name: boolean; end: number } | null {
        const one = this.list[at];

        if (!one) {
            return null;
        }

        if (
            one.type === 'string' ||
            one.type === 'number' ||
            one.type === 'bool'
        ) {
            return { right: one.value, name: false, end: at + 1 };
        }

        const path = this.path(at);

        return path ? { right: path.text, name: true, end: path.end } : null;
    }

    /** fn(NAME, VALUE) */
    call(
        at: number,
        fn: string,
    ): { left: string; right: string; name: boolean; end: number } | null {
        if (
            !this.is(at, 'name') ||
            this.list[at].value.toLowerCase() !== fn ||
            !this.is(at + 1, 'op', '(')
        ) {
            return null;
        }

        const left = this.path(at + 2);

        if (!left || !this.is(left.end, 'op', ',')) {
            return null;
        }

        const right = this.value(left.end + 1);

        return right && this.is(right.end, 'op', ')')
            ? {
                  left: left.text,
                  right: right.right,
                  name: right.name,
                  end: right.end + 1,
              }
            : null;
    }

    row(at: number): { row: Row; end: number } | null {
        if (this.is(at, 'op', 'not')) {
            const inside = this.call(at + 1, 'contains');

            return inside
                ? {
                      row: {
                          left: inside.left,
                          op: 'not_contains',
                          right: inside.right,
                          name: inside.name,
                      },
                      end: inside.end,
                  }
                : null;
        }

        for (const [fn, op] of [
            ['contains', 'contains'],
            ['starts', 'starts'],
        ] as const) {
            const called = this.call(at, fn);

            if (called) {
                return {
                    row: {
                        left: called.left,
                        op,
                        right: called.right,
                        name: called.name,
                    },
                    end: called.end,
                };
            }
        }

        // coalesce(NAME, "") = "" -- empty, a part not there counted so too
        const blank = this.call(at, 'coalesce');

        if (blank) {
            const symbol = this.list[blank.end];

            if (
                blank.right === '' &&
                !blank.name &&
                symbol?.type === 'op' &&
                (symbol.value === '=' || symbol.value === '!=') &&
                this.is(blank.end + 1, 'string', '')
            ) {
                return {
                    row: {
                        left: blank.left,
                        op: symbol.value === '=' ? 'empty' : 'not_empty',
                        right: '',
                    },
                    end: blank.end + 2,
                };
            }

            return null;
        }

        const left = this.path(at);
        const symbol = left ? this.list[left.end] : null;
        const op = (Object.entries(SYMBOLS) as [Op, string][]).find(
            ([, sign]) => sign === symbol?.value,
        )?.[0];

        if (!left || !op || symbol?.type !== 'op') {
            return null;
        }

        const right = this.value(left.end + 1);

        return right
            ? {
                  row: {
                      left: left.text,
                      op,
                      right: right.right,
                      name: right.name,
                  },
                  end: right.end,
              }
            : null;
    }
}

/**
 * A formula read as rows joined by All (and) or Any (or); null when the
 * words can't say it. An empty formula is one empty row.
 */
export function fromFormula(text: string): Condition | null {
    if (text.trim() === '') {
        return { join: 'and', rows: [] };
    }

    const list = tokens(text);

    if (!list) {
        return null;
    }

    const reader = new Reader(text, list);
    const rows: Row[] = [];
    let join: 'and' | 'or' | null = null;
    let at = 0;

    for (;;) {
        const read = reader.row(at);

        if (!read) {
            return null;
        }

        rows.push(read.row);
        at = read.end;

        if (at === list.length) {
            return { join: join ?? 'and', rows };
        }

        const joiner = list[at];

        if (
            joiner.type !== 'op' ||
            (joiner.value !== 'and' && joiner.value !== 'or') ||
            (join !== null && join !== joiner.value)
        ) {
            return null;
        }

        join = joiner.value;
        at++;
    }
}
