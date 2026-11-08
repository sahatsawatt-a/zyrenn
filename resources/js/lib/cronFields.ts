// A schedule picked part by part, for whatever the simple choices
// (cronPlan.ts) can't say: its minutes, hours, days of the month, months and
// days of the week, each "every one", "every so many", "only these" or
// "from one to another" -- written as the cron line, and read back from one.

export type Field =
    | { kind: 'any' }
    | { kind: 'every'; n: number }
    | { kind: 'list'; values: number[] }
    | { kind: 'range'; from: number; to: number };

export type FieldKey = 'minute' | 'hour' | 'date' | 'month' | 'weekday';
export type Fields = Record<FieldKey, Field>;

export const PARTS: {
    key: FieldKey;
    label: string;
    low: number;
    high: number;
    // What each value is called, where it has a name
    names?: string[];
}[] = [
    { key: 'minute', label: 'Minutes', low: 0, high: 59 },
    { key: 'hour', label: 'Hours', low: 0, high: 23 },
    { key: 'date', label: 'Days of the month', low: 1, high: 31 },
    {
        key: 'month',
        label: 'Months',
        low: 1,
        high: 12,
        names: [
            '',
            'Jan',
            'Feb',
            'Mar',
            'Apr',
            'May',
            'Jun',
            'Jul',
            'Aug',
            'Sep',
            'Oct',
            'Nov',
            'Dec',
        ],
    },
    {
        key: 'weekday',
        label: 'Days of the week',
        low: 0,
        high: 6,
        names: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
    },
];

const ORDER: FieldKey[] = ['minute', 'hour', 'date', 'month', 'weekday'];

/** One part of a cron line read, when it is one of the four kinds. */
export function readField(
    text: string,
    low: number,
    high: number,
    sunday = false,
): Field | null {
    const fit = (n: number) => (sunday && n === 7 ? 0 : n);
    const inside = (n: number) => n >= low && n <= (sunday ? 7 : high);

    if (text === '*') {
        return { kind: 'any' };
    }

    const every = /^\*\/(\d+)$/.exec(text);

    if (every) {
        const n = +every[1];

        return n >= 1 && n <= high ? { kind: 'every', n } : null;
    }

    const range = /^(\d+)-(\d+)$/.exec(text);

    if (
        range &&
        inside(+range[1]) &&
        inside(+range[2]) &&
        +range[1] < +range[2]
    ) {
        return { kind: 'range', from: fit(+range[1]), to: fit(+range[2]) };
    }

    // A list: numbers, and ranges within it, each one taken
    const values = new Set<number>();

    for (const part of text.split(',')) {
        const run = /^(\d+)(?:-(\d+))?$/.exec(part);

        if (!run || !inside(+run[1]) || (run[2] && !inside(+run[2]))) {
            return null;
        }

        for (let n = +run[1]; n <= +(run[2] ?? run[1]); n++) {
            values.add(fit(n));
        }
    }

    return values.size
        ? { kind: 'list', values: [...values].sort((a, b) => a - b) }
        : null;
}

/** A part written: a list's runs of three or more as ranges ("1-5"). */
export function writeField(field: Field): string {
    switch (field.kind) {
        case 'any':
            return '*';
        case 'every':
            return field.n === 1 ? '*' : `*/${field.n}`;
        case 'range':
            return `${field.from}-${field.to}`;
        case 'list': {
            const sorted = [...new Set(field.values)].sort((a, b) => a - b);
            const runs: string[] = [];

            for (let i = 0; i < sorted.length;) {
                let j = i;

                while (
                    j + 1 < sorted.length &&
                    sorted[j + 1] === sorted[j] + 1
                ) {
                    j++;
                }

                runs.push(
                    j - i >= 2
                        ? `${sorted[i]}-${sorted[j]}`
                        : sorted.slice(i, j + 1).join(','),
                );
                i = j + 1;
            }

            return runs.join(',') || '*';
        }
    }
}

/** A cron line, part by part; null when a part is none of the four kinds. */
export function fieldsFromCron(line: string): Fields | null {
    const texts = line.trim().split(/\s+/);

    if (texts.length !== 5) {
        return null;
    }

    const fields = {} as Fields;

    for (const [i, part] of PARTS.entries()) {
        const field = readField(
            texts[i],
            part.low,
            part.high,
            part.key === 'weekday',
        );

        if (!field) {
            return null;
        }

        fields[part.key] = field;
    }

    return fields;
}

export const fieldsToCron = (fields: Fields): string =>
    ORDER.map((key) => writeField(fields[key])).join(' ');
