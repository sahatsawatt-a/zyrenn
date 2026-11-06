import type {
    FilterMatch,
    TableFilterGroup,
} from '@/features/tables/lib/filterGroups';
import type { TableLook, ViewOptions } from '@/features/tables/views/views';
import type { ColumnMeta, TableFilter, TableSort } from '@/types';

// A table's saved views (#138): a name for its filters and how they join, its
// sort, the columns it hides and how it is drawn. The server keeps them
// (App\Support\Table\SavedViews) and shares them with everyone who may see it.

export type ViewSettings = {
    filters: TableFilter[];
    match: FilterMatch;
    groups: TableFilterGroup[];
    sort: TableSort | null;
    hidden: string[];
    view: TableLook['view'];
    options: ViewOptions;
};

export type SavedView = {
    ref_id: string;
    name: string;
    is_default: boolean;
    settings: ViewSettings;
};

/**
 * Settings as this table can use them now, without any column since taken away:
 * a filter on one would hide every row, and a sort or a chart by one means nothing.
 */
export function fitted(
    settings: ViewSettings,
    columns: Pick<ColumnMeta, 'name'>[],
): ViewSettings {
    const here = new Set(columns.map((column) => column.name));
    const usable = (filter: TableFilter) => here.has(filter.column);
    const options: Record<string, unknown> = {};

    for (const [key, value] of Object.entries(settings.options ?? {})) {
        if (key === 'y' && Array.isArray(value)) {
            options.y = value.filter((name) => here.has(name));
        } else if (
            key === 'chart' ||
            key === 'sum' ||
            (typeof value === 'string' && here.has(value))
        ) {
            options[key] = value;
        }
    }

    return {
        filters: (settings.filters ?? [])
            .filter(usable)
            .map((one) => ({ ...one })),
        match: settings.match ?? 'and',
        groups: (settings.groups ?? []).map((group) => ({
            ...group,
            filters: group.filters.filter(usable).map((one) => ({ ...one })),
        })),
        sort:
            settings.sort && here.has(settings.sort.column)
                ? { ...settings.sort }
                : null,
        hidden: (settings.hidden ?? []).filter((name) => here.has(name)),
        view: settings.view ?? 'grid',
        options: options as ViewOptions,
    };
}

// What settings say, in one order: a filter's id says nothing, and the server's
// store gives keys back in an order of its own
const said = (settings: ViewSettings): string => {
    const condition = ({ column, operator, value }: TableFilter) => [
        column,
        operator,
        value ?? '',
    ];
    const options = settings.options ?? {};

    return JSON.stringify([
        (settings.filters ?? []).map(condition),
        settings.match ?? 'and',
        (settings.groups ?? []).map((group) => [
            group.match,
            group.filters.map(condition),
        ]),
        settings.sort ? [settings.sort.column, settings.sort.direction] : null,
        [...(settings.hidden ?? [])].sort(),
        settings.view ?? 'grid',
        Object.keys(options)
            .sort()
            .map((key) => [key, options[key as keyof ViewOptions]]),
    ]);
};

/** Whether two sets of settings show the same thing. */
export const sameSettings = (a: ViewSettings, b: ViewSettings): boolean =>
    said(a) === said(b);
