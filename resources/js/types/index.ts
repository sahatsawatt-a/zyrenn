export * from './auth';
export * from './navigation';
export * from './ui';

export interface ColumnOption {
    id: string;
    value: string;
    color: string; // A tone's name, like "amber" -- see features/tables/composables/tones.ts
}

export type ColumnType =
    | 'varchar'
    | 'text'
    | 'integer'
    | 'numeric'
    | 'boolean'
    | 'select'
    | 'multi_select'
    | 'date'
    | 'email'
    | 'url'
    | 'phone'
    | 'currency'
    | 'percent'
    | 'rating'
    | 'user'
    | 'location'
    | 'formula';

/** What a table's footer shows under a column, over its rows. */
export type ColumnSummary = 'sum' | 'avg' | 'min' | 'max' | 'count';

/** A named value a table's formulas share, e.g. rate = 5. */
export interface TableParameter {
    name: string;
    value: string | number | boolean | null;
}

/** A place in a location cell: WGS84, and its address or name. */
export interface LocationValue {
    lat: number;
    lng: number;
    label: string;
    /** The saved place it is, if it is one: renamed or moved on the map, it follows. */
    place?: string;
}

export interface ColumnMeta {
    name: string;
    label: string;
    type: ColumnType;
    isPrimary: boolean;
    width?: number;
    options?: ColumnOption[]; // Target data options array for select elements
    hidden?: boolean;
    currencySymbol?: string;
    maxRating?: number;
    // The decimal places its numbers are shown to; left out, as usual
    decimals?: number | null;
    defaultValue?: any;
    // A formula column's formula, worked out by the server for every row
    expression?: string | null;
    summary?: ColumnSummary | null;
    // A number column's lowest and highest values (features/tables/lib/limits)
    // ...or a words column's longest, in characters
    limits?: {
        min?: number | null;
        max?: number | null;
        longest?: number | null;
        // Each value in one row only (TableLimits::uniqueOf)
        unique?: boolean | null;
    } | null;
}

export interface RowData {
    id: number;
    [columnName: string]: any;
}

export type FilterOperator =
    | 'contains'
    | 'not_contains'
    | 'equals'
    | 'not_equals'
    | 'is_empty'
    | 'is_not_empty'
    | 'gt'
    | 'lt';

export interface TableFilter {
    id: string;
    column: string;
    operator: FilterOperator;
    value: string;
}

export interface TableSort {
    column: string;
    direction: 'asc' | 'desc';
}

export type TableDensity = 'compact' | 'normal' | 'spacious';
