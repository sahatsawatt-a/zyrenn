import { ref } from 'vue';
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
export const sort = ref<TableSort | null>(null);
export const density = ref<TableDensity>('normal');
export const selectedRowIds = ref<number[]>([]);
// Who a "user" column can name: the project's members, or the table's owner
export const people = ref<string[]>([]);
// Named values the table's formulas share (rate = 5), as the server keeps them
export const parameters = ref<TableParameter[]>([]);

// One change of one's own, able to take itself back and do itself again
export interface TableStep {
    undo: () => void;
    redo: () => void;
    // Set on a cell's step while more typing there still joins it
    typing?: { key: string; at: number };
}
export const pastSteps = ref<TableStep[]>([]);
export const futureSteps = ref<TableStep[]>([]);
