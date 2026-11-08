// A JSON object as rows a beginner can fill in -- a name, what kind of value
// (words, a number, yes/no, nothing, a list, a group) and the value -- and
// the JSON they make, both ways. Groups hold rows of their own and lists hold
// items, so anything a JSON object is can be shown; rows only ever make valid
// JSON. What isn't a JSON object reads back as null and is left as text.

export type Kind = 'text' | 'number' | 'yes' | 'nothing' | 'list' | 'group';

export type JsonRow = {
    // Its name in a group; unused for a list's items
    name: string;
    kind: Kind;
    // Words, or a number as typed
    text: string;
    yes: boolean;
    // A group's rows, or a list's items
    rows: JsonRow[];
};

export const KINDS: { kind: Kind; said: string }[] = [
    { kind: 'text', said: 'Words' },
    { kind: 'number', said: 'Number' },
    { kind: 'yes', said: 'Yes / no' },
    { kind: 'nothing', said: 'Nothing' },
    { kind: 'list', said: 'List' },
    { kind: 'group', said: 'Group' },
];

export const blankRow = (kind: Kind = 'text'): JsonRow => ({
    name: '',
    kind,
    text: '',
    yes: true,
    rows: [],
});

/** A JSON value as a row (its name given). */
export function rowOf(name: string, value: unknown): JsonRow {
    const row = blankRow();
    row.name = name;

    if (value === null) {
        row.kind = 'nothing';
    } else if (typeof value === 'string') {
        row.text = value;
    } else if (typeof value === 'number') {
        row.kind = 'number';
        row.text = String(value);
    } else if (typeof value === 'boolean') {
        row.kind = 'yes';
        row.yes = value;
    } else if (Array.isArray(value)) {
        row.kind = 'list';
        row.rows = value.map((item) => rowOf('', item));
    } else {
        row.kind = 'group';
        row.rows = Object.entries(value as Record<string, unknown>).map(
            ([key, inner]) => rowOf(key, inner),
        );
    }

    return row;
}

/** A row's value as JSON reads it: a number never left unreadable (0). */
export function valueOf(row: JsonRow): unknown {
    switch (row.kind) {
        case 'number': {
            const number = Number(row.text.trim().replace(',', '.'));

            return Number.isFinite(number) ? number : 0;
        }
        case 'yes':
            return row.yes;
        case 'nothing':
            return null;
        case 'list':
            return row.rows.map(valueOf);
        case 'group':
            return objectOf(row.rows);
        default:
            return row.text;
    }
}

/** Rows as an object: rows with no name yet are left out. */
export function objectOf(rows: JsonRow[]): Record<string, unknown> {
    return Object.fromEntries(
        rows
            .filter((row) => row.name.trim() !== '')
            .map((row) => [row.name.trim(), valueOf(row)]),
    );
}

/** Rows as JSON, set out four spaces a level. */
export const toJson = (rows: JsonRow[]): string =>
    JSON.stringify(objectOf(rows), null, 4);

/**
 * JSON read as rows; null when it isn't a JSON object (or isn't JSON at
 * all, as one with {{ }} written outside its quotes). Empty is no rows.
 */
export function fromJson(text: string): JsonRow[] | null {
    if (text.trim() === '') {
        return [];
    }

    let parsed: unknown;

    try {
        parsed = JSON.parse(text);
    } catch {
        return null;
    }

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return null;
    }

    return rowOf('', parsed).rows;
}

/** Whether two JSON texts say the same, however they are set out. */
export const sameJson = (a: string, b: string): boolean => {
    try {
        return JSON.stringify(JSON.parse(a)) === JSON.stringify(JSON.parse(b));
    } catch {
        return a === b;
    }
};

/** Names given twice in one group: only the last would be kept. */
export function twice(rows: JsonRow[]): string[] {
    const seen = new Set<string>();
    const again = new Set<string>();

    for (const row of rows) {
        const name = row.name.trim();

        if (name !== '') {
            (seen.has(name) ? again : seen).add(name);
        }
    }

    return [...again];
}
