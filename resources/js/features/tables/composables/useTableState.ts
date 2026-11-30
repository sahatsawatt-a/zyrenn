import { ref } from 'vue';
import type {
    FilterMatch,
    TableFilterGroup,
} from '@/features/tables/lib/filterGroups';
import type { FormatRule } from '@/features/tables/lib/formats';
import type { SavedView } from '@/features/tables/lib/savedViews';
import type { TableLook, ViewOptions } from '@/features/tables/views/views';
import type {
    ColumnMeta,
    RowData,
    TableFilter,
    TableSort,
    TableDensity,
    TableParameter,
} from '@/types';

// Pinned global module-level references ensuring single-source-of-truth reactivity
export const activeTable = ref<string>('');
export const columns = ref<ColumnMeta[]>([]);
export const rows = ref<RowData[]>([]);
export const isLoading = ref<boolean>(false);
export const searchQuery = ref<string>('');
export const filters = ref<TableFilter[]>([]);
// How those filters join, and groups of conditions beside them
export const filterMatch = ref<FilterMatch>('and');
export const filterGroups = ref<TableFilterGroup[]>([]);
export const sort = ref<TableSort | null>(null);
export const density = ref<TableDensity>('normal');
export const selectedRowIds = ref<number[]>([]);
// Only the rows that share a value in a unique column, to choose which to keep
export const onlyRepeated = ref<boolean>(false);
// Who a "user" column can name: the project's members, or the table's owner
export const people = ref<string[]>([]);
// Named values the table's formulas share (rate = 5), as the server keeps them
export const parameters = ref<TableParameter[]>([]);
// Its colour rules, in the order they are tried
export const formatRules = ref<FormatRule[]>([]);
// The grid or a view it is being looked at through, and what that is drawn by
export const lookView = ref<TableLook['view']>('grid');
export const lookOptions = ref<ViewOptions>({});
// That, as this person keeps it for themselves when no saved view is on
export const personalLook = ref<TableLook>({ view: 'grid', options: {} });
// Its saved views, and which is on: changing what shows then stays on this screen
export const savedViews = ref<SavedView[]>([]);
export const activeView = ref<string | null>(null);
// Whether each column is hidden as the table keeps it, whatever a view shows
export const storedHidden = new Map<string, boolean>();

// One change of one's own, able to take itself back and do itself again
export interface TableStep {
    undo: () => void;
    redo: () => void;
    // Set on a cell's step while more typing there still joins it
    typing?: { key: string; at: number };
}
export const pastSteps = ref<TableStep[]>([]);
export const futureSteps = ref<TableStep[]>([]);
