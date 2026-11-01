import { computed } from 'vue';
import type { Ref } from 'vue';
import { newId } from '../model/items';
import type { Item } from '../model/items';

// What is selected on a board (useBoard), and the groups that are picked whole.

export function useSelection(
    items: Ref<Item[]>,
    selection: Ref<string[]>,
    commit: () => void,
) {
    const selected = computed(() =>
        items.value.filter((item) => selection.value.includes(item.id)),
    );

    const byId = computed(
        () => new Map(items.value.map((item) => [item.id, item])),
    );

    // A group is picked whole: whatever names one of its items names them all
    const withGroups = (ids: string[]): string[] => {
        const groups = new Set(
            ids.map((id) => byId.value.get(id)?.group).filter(Boolean),
        );

        if (!groups.size) {
            return ids;
        }

        return [
            ...new Set([
                ...ids,
                ...items.value
                    .filter((item) => item.group && groups.has(item.group))
                    .map((item) => item.id),
            ]),
        ];
    };

    const select = (ids: string[]) => {
        selection.value = withGroups(ids);
    };

    const toggleInSelection = (id: string) => {
        const together = withGroups([id]);

        selection.value = selection.value.includes(id)
            ? selection.value.filter((other) => !together.includes(other))
            : [...new Set([...selection.value, ...together])];
    };

    /** The group the selection is, whole and alone; null when it is not one. */
    const selectionGroup = computed(() => {
        const group = selected.value[0]?.group;

        return group &&
            selected.value.every((item) => item.group === group) &&
            items.value.filter((item) => item.group === group).length ===
                selected.value.length
            ? group
            : null;
    });

    /** What is selected, made one group: picked, moved and sized together. */
    const group = () => {
        if (selected.value.length < 2) {
            return;
        }

        commit();
        const id = `g${newId()}`;

        for (const item of selected.value) {
            item.group = id;
        }
    };

    /** The selection's groups undone: each of its items on its own again. */
    const ungroup = () => {
        if (!selected.value.some((item) => item.group)) {
            return;
        }

        commit();

        for (const item of selected.value) {
            delete item.group;
        }
    };

    return {
        selected,
        byId,
        select,
        toggleInSelection,
        selectionGroup,
        group,
        ungroup,
    };
}
