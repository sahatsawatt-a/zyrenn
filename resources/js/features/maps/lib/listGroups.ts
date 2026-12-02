// Place lists named with a shared prefix -- "Ideas: Cafés", "Ideas: Food",
// "IG: Cafés" -- kept together under that prefix, each shown by the rest of
// its name. A prefix only one list has is left as part of its name. A group
// stands where its first list was.

export type ListRow<T> =
    | { kind: 'group'; prefix: string; lists: T[] }
    | { kind: 'list'; list: T; short: string; group: string | null };

const PREFIX = /^([^:]{1,24}):\s+(\S.*)$/;

export function prefixOf(
    name: string,
): { prefix: string; rest: string } | null {
    const found = PREFIX.exec(name.trim());

    return found ? { prefix: found[1].trim(), rest: found[2].trim() } : null;
}

export function groupLists<T extends { name: string }>(
    lists: T[],
): ListRow<T>[] {
    const counts = new Map<string, number>();

    for (const list of lists) {
        const prefix = prefixOf(list.name)?.prefix;

        if (prefix) {
            counts.set(prefix, (counts.get(prefix) ?? 0) + 1);
        }
    }

    const grouped = (list: T) => {
        const found = prefixOf(list.name);

        return found && (counts.get(found.prefix) ?? 0) > 1 ? found : null;
    };

    const rows: ListRow<T>[] = [];
    const placed = new Set<string>();

    for (const list of lists) {
        const found = grouped(list);

        if (!found) {
            rows.push({ kind: 'list', list, short: list.name, group: null });
            continue;
        }

        if (placed.has(found.prefix)) {
            continue;
        }

        placed.add(found.prefix);
        const members = lists.filter(
            (each) => grouped(each)?.prefix === found.prefix,
        );
        rows.push({ kind: 'group', prefix: found.prefix, lists: members });

        for (const member of members) {
            rows.push({
                kind: 'list',
                list: member,
                short: grouped(member)!.rest,
                group: found.prefix,
            });
        }
    }

    return rows;
}
