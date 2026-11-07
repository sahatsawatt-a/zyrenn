// A note's live value, {{ … }}, in the shared formula box: the note owner's
// tables and trips by title (table("Budget"), trip("Shanghai")), a table's
// columns and a trip's parts after them, a title or column it hasn't caught
// with what was likely meant, and formulas built a step at a time -- a table
// or trip, then a column or day, then what of it. The names come from the
// server (NoteValueNamesController); what a value comes to, from the note's
// own values (NoteValueController).
import type { BoxOption, Slip } from '@/lib/formulaBox';
import { closestName, startingWith } from '@/lib/suggest';

export type ValueNames = {
    tables: {
        title: string;
        columns: {
            name: string;
            label: string;
            type: string;
            primary?: boolean;
        }[];
    }[];
    trips: { title: string; days: number }[];
    functions: Record<string, string>;
};

/** A value as the note shows it: a number to two places, else its words. */
export const valueShown = (
    answer: { value?: unknown; text?: string } | null | undefined,
): string =>
    typeof answer?.value === 'number'
        ? answer.value.toLocaleString('en-US', { maximumFractionDigits: 2 })
        : (answer?.text ?? '');

/** The column a value built from a table starts on: a number, not the row's id. */
export function firstColumn(
    columns: { name: string; type: string; primary?: boolean }[],
): string {
    const own = columns.filter((one) => !one.primary);
    const numbers = own.find((one) =>
        ['numeric', 'integer', 'currency', 'percent', 'formula'].includes(
            one.type,
        ),
    );

    return (numbers ?? own[0] ?? columns[0])?.name ?? '';
}

/** What a trip gives a formula, by name (App\Support\Formula\TripValues). */
export const TRIP_PARTS: Record<string, string> = {
    total_cost: 'what it all costs',
    stops_cost: 'what its stops cost',
    rides_cost: 'what its rides cost',
    stays_cost: 'what its hotels cost',
    nights: 'nights',
    days: 'days',
    start_date: 'its first day',
    end_date: 'its last day',
    currency: 'its currency',
    title: 'its title',
};

const quoted = (words: string) => `"${words.replace(/"/g, "'")}"`;

export const tableText = (title: string) => `table(${quoted(title)})`;
export const tripText = (title: string) => `trip(${quoted(title)})`;

/** A column as a formula reads it after table("…"): its name. */
const columnText = (column: { name: string }) => column.name;

/** Every name offered: each table and its columns, each trip and its parts. */
export function noteOptions(names: ValueNames): BoxOption[] {
    return [
        ...names.tables.flatMap((table) => [
            {
                kind: 'name' as const,
                label: table.title,
                insert: tableText(table.title),
                hint: 'table',
            },
        ]),
        ...names.trips.map((trip) => ({
            kind: 'name' as const,
            label: trip.title,
            insert: tripText(trip.title),
            hint: 'trip',
        })),
    ];
}

/** The tables and trips as chips: the most recently changed first. */
export const noteChips = (names: ValueNames, most = 8): BoxOption[] =>
    noteOptions(names).slice(0, most);

/**
 * What goes on from what is typed, where a title, a column or a trip's part
 * is being written; null elsewhere, for the box's own suggestions.
 */
export function suggestNote(
    text: string,
    cursor: number,
    names: ValueNames,
    most = 6,
): { from: number; items: BoxOption[] } | null {
    const before = text.slice(0, cursor);

    // A title, inside table("… or trip("…
    const title = /\b(table|trip)\(\s*"([^"]*)$/.exec(before);

    if (title) {
        const kind = title[1] as 'table' | 'trip';
        const titles = (kind === 'table' ? names.tables : names.trips).map(
            (one) => one.title,
        );
        const typed = title[2];
        const found = typed
            ? startingWith(titles, typed, most)
            : titles.slice(0, most);

        return {
            from: before.length - typed.length,
            items: found.map((one) => ({
                kind: 'name',
                label: one,
                insert: `${one.replace(/"/g, "'")}")`,
                hint: kind,
            })),
        };
    }

    // A table's column, after table("…").
    const column =
        /\btable\(\s*"([^"]+)"\s*\)\.([\p{L}_][\p{L}\p{N}_]*)?$/u.exec(before);

    if (column) {
        const table = names.tables.find(
            (one) => one.title.toLowerCase() === column[1].toLowerCase(),
        );
        const typed = column[2] ?? '';
        const columns = table?.columns ?? [];
        const labels = typed
            ? startingWith(
                  columns.map((one) => one.label),
                  typed,
                  most,
              )
            : columns.map((one) => one.label).slice(0, most);
        const byName = typed
            ? startingWith(
                  columns.map((one) => one.name),
                  typed,
                  most,
              )
            : [];
        const found = [
            ...labels.map((label) =>
                columns.find((one) => one.label === label)!,
            ),
            ...byName.map((name) => columns.find((one) => one.name === name)!),
        ].filter((one, at, all) => all.indexOf(one) === at);

        return {
            from: before.length - typed.length,
            items: found.slice(0, most).map((one) => ({
                kind: 'field',
                label: one.label,
                insert: columnText(one),
                hint: one.type,
            })),
        };
    }

    // A trip's part, after trip("…").
    const part = /\btrip\(\s*"([^"]+)"\s*\)\.([\p{L}_]*)$/u.exec(before);

    if (part) {
        const typed = part[2];
        const parts = typed
            ? startingWith(Object.keys(TRIP_PARTS), typed, most)
            : Object.keys(TRIP_PARTS).slice(0, most);

        return {
            from: before.length - typed.length,
            items: [
                ...parts.map((one) => ({
                    kind: 'value' as const,
                    label: one,
                    insert: one,
                    hint: TRIP_PARTS[one],
                })),
                ...('day'.startsWith(typed.toLowerCase())
                    ? [
                          {
                              kind: 'value' as const,
                              label: 'day(1).cost',
                              insert: 'day(1).cost',
                              hint: 'a day’s cost',
                          },
                      ]
                    : []),
            ].slice(0, most),
        };
    }

    return null;
}

/**
 * A title the owner hasn't, a column its table hasn't, or a part a trip
 * hasn't -- each where it is, with what was likely meant.
 */
export function noteSlips(text: string, names: ValueNames): Slip[] {
    const slips: Slip[] = [];
    const find =
        /\b(table|trip)\(\s*"([^"]*)"\s*\)(\.([\p{L}_][\p{L}\p{N}_]*))?/gu;

    for (const match of text.matchAll(find)) {
        const kind = match[1];
        const title = match[2];
        const titleFrom = (match.index ?? 0) + match[0].indexOf('"') + 1;
        const titles = (kind === 'table' ? names.tables : names.trips).map(
            (one) => one.title,
        );
        const known = titles.find(
            (one) => one.toLowerCase() === title.toLowerCase(),
        );

        if (!known) {
            const meant = closestName(title, titles);
            slips.push({
                word: title,
                from: titleFrom,
                to: titleFrom + title.length,
                bracket: false,
                meant,
                insert: meant ? meant.replace(/"/g, "'") : null,
            });
            continue;
        }

        const after = match[4];

        if (!after) {
            continue;
        }

        const afterFrom = (match.index ?? 0) + match[0].length - after.length;
        let wanted: string[];

        if (kind === 'table') {
            const columns =
                names.tables.find((one) => one.title === known)?.columns ?? [];
            const all = columns.flatMap((one) => [one.name, one.label]);

            if (all.some((one) => one.toLowerCase() === after.toLowerCase())) {
                continue;
            }

            wanted = columns.map((one) => one.name);
        } else {
            const parts = [...Object.keys(TRIP_PARTS), 'day', 'stay'];

            if (parts.includes(after.toLowerCase())) {
                continue;
            }

            wanted = Object.keys(TRIP_PARTS);
        }

        const meant = closestName(after, wanted);
        slips.push({
            word: after,
            from: afterFrom,
            to: afterFrom + after.length,
            bracket: false,
            meant,
            insert: meant,
        });
    }

    return slips;
}

/** How a table's column is taken whole, in plain words. */
export const TABLE_HOW: { how: string; label: string }[] = [
    { how: 'sum', label: 'Add up' },
    { how: 'avg', label: 'Average' },
    { how: 'count', label: 'Count' },
    { how: 'min', label: 'Smallest' },
    { how: 'max', label: 'Largest' },
];

/** A table's column, taken whole: sum(table("Budget").thb). */
export const fromTable = (title: string, column: string, how: string) =>
    `${how}(${tableText(title)}.${column})`;

/** A trip's part, or a day's: trip("Shanghai").total_cost, trip("Shanghai").day(2).cost. */
export const fromTrip = (title: string, part: string, day = 1) =>
    part === 'day.cost' || part === 'day.date'
        ? `${tripText(title)}.day(${day}).${part.slice(4)}`
        : `${tripText(title)}.${part}`;
