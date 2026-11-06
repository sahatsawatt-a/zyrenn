import { computed } from 'vue';
import * as api from '@/features/tables/lib/api';
import { fitted, sameSettings } from '@/features/tables/lib/savedViews';
import type { SavedView, ViewSettings } from '@/features/tables/lib/savedViews';
import {
    activeTable,
    activeView,
    columns,
    filterGroups,
    filterMatch,
    filters,
    lookOptions,
    lookView,
    personalLook,
    savedViews,
    sort,
    storedHidden,
} from './useTableState';

// Which of a table's saved views is on, and changing them. Hidden columns are
// kept on the column for everyone, so a view hides them on this screen only and
// the columns as they are kept are remembered, to go back to.
const showHidden = (hidden: (name: string) => boolean) => {
    columns.value.forEach((column) => {
        if (!column.isPrimary) {
            column.hidden = hidden(column.name);
        }
    });
};

/** What the columns have as they are kept, before any view is put on them. */
export const rememberHidden = (): void => {
    storedHidden.clear();
    columns.value.forEach((column) =>
        storedHidden.set(column.name, !!column.hidden),
    );
};

export function useSavedViews() {
    const active = computed<SavedView | null>(
        () =>
            savedViews.value.find((view) => view.ref_id === activeView.value) ??
            null,
    );

    /** What is on the screen now, as a view would keep it. */
    const current = computed<ViewSettings>(() => ({
        filters: filters.value,
        match: filterMatch.value,
        groups: filterGroups.value,
        sort: sort.value,
        hidden: columns.value
            .filter((column) => column.hidden && !column.isPrimary)
            .map((column) => column.name),
        view: lookView.value,
        options: lookOptions.value,
    }));

    /** The view on has been changed on this screen since it was kept. */
    const changed = computed(
        () =>
            active.value !== null &&
            !sameSettings(
                current.value,
                fitted(active.value.settings, columns.value),
            ),
    );

    /** Puts a view on the screen; none, and it goes back to the table as it is kept. */
    const apply = (view: SavedView | null): void => {
        activeView.value = view?.ref_id ?? null;

        if (!view) {
            filters.value = [];
            filterMatch.value = 'and';
            filterGroups.value = [];
            sort.value = null;
            showHidden((name) => storedHidden.get(name) ?? false);
            lookView.value = personalLook.value.view;
            lookOptions.value = personalLook.value.options;

            return;
        }

        const settings = fitted(view.settings, columns.value);

        filters.value = settings.filters;
        filterMatch.value = settings.match;
        filterGroups.value = settings.groups;
        sort.value = settings.sort;
        showHidden((name) => settings.hidden.includes(name));
        lookView.value = settings.view;
        lookOptions.value = settings.options;
    };

    /** A table's views as its page brings them, opening on its default if it has one. */
    const open = (views: SavedView[]): void => {
        savedViews.value = views;
        rememberHidden();

        const first = views.find((view) => view.is_default);

        if (first) {
            apply(first);
        }
    };

    /** Someone else changed them; one taken away goes from this screen too. */
    const heard = (views: SavedView[]): void => {
        savedViews.value = views;

        if (activeView.value && !active.value) {
            apply(null);
        }
    };

    /** The columns came again from the server: the view on still decides what is hidden. */
    const columnsCameBack = (): void => {
        rememberHidden();

        if (active.value) {
            const { hidden } = fitted(active.value.settings, columns.value);

            showHidden((name) => hidden.includes(name));
        }
    };

    const saveNew = async (name: string): Promise<void> => {
        const { views } = await api.createView(activeTable.value, {
            name,
            settings: current.value,
        });

        savedViews.value = views;
        activeView.value = views.at(-1)?.ref_id ?? null;
    };

    const change = async (
        view: SavedView,
        changes: Parameters<typeof api.updateView>[2],
    ): Promise<void> => {
        const { views } = await api.updateView(
            activeTable.value,
            view.ref_id,
            changes,
        );

        savedViews.value = views;
    };

    const remove = async (view: SavedView): Promise<void> => {
        const { views } = await api.deleteView(activeTable.value, view.ref_id);

        savedViews.value = views;

        if (activeView.value === view.ref_id) {
            apply(null);
        }
    };

    return {
        views: savedViews,
        active,
        changed,
        current,
        apply,
        open,
        heard,
        columnsCameBack,
        saveNew,
        change,
        remove,
    };
}
