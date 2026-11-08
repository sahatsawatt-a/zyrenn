import { computed } from 'vue';
import { SYMBOL_GROUPS, symbolOf } from '@/features/boards/circuit/symbols';
import {
    BREADBOARD_PARTS,
    PARTS,
    recordOf,
} from '@/features/circuits/catalogue';
import { MODELLED, builtModelOf, modelOf } from '@/features/circuits/models';
import {
    SYSTEM_DESIGNS,
    aboutOf,
    systemDesigns,
    titleOf,
} from '@/features/designs/system';
import { edited as editedParts } from '@/features/designs/system/edited';

// The Parts page's list: every part from its one record, kept as one entry
// per family, and the schematic symbols with the parts used as each. Read
// again whenever an admin's changes come in (edited.ts).

export type Changed = { updated_at: string | null; by: string | null };

export type Model = {
    // How it is named: "system:aa_cell", or a breadboard part's id
    key: string;
    // ...and as the design that stands in for it: "model:bb_led"
    name: string;
    title: string;
    about: string;
    // As it is now, and as built
    source: string;
    built: string;
    group: Group;
};

// The parts a circuit is built from first; then the system's own designs,
// those made of other parts apart from the single pieces they are made of
const GROUPS = [
    'Breadboard parts',
    'Boards and assemblies',
    'Components',
    // Servos, motors, nuts and bolts, bearings, frames (#150)
    'Mechanical parts',
] as const;
type Group = (typeof GROUPS)[number];

export type Entry = {
    id: string;
    title: string;
    options: { key: string; label: string }[];
};

/** A built-in design's own, rather than a breadboard part's. */
export const isDesign = (model: { group: Group }) =>
    model.group !== 'Breadboard parts';

/** The system designs a design's text uses whole. */
export const usesOf = (source: string) => [
    ...new Set(
        [...source.matchAll(/\bcomponent\s+(system:[a-z0-9_]+)/g)].map(
            (match) => match[1],
        ),
    ),
];

export const models = computed<Model[]>(() => {
    // Read again when the changes come in
    void editedParts.value;
    const now = systemDesigns();

    return [
        ...MODELLED.map((id) => {
            const part = BREADBOARD_PARTS.find((each) => each.id === id)!;
            const built = builtModelOf(id, part.value ?? '')!;

            return {
                key: id,
                name: `model:${id}`,
                title: part.label,
                about: titleOf(built),
                source: modelOf(id, part.value ?? '')!,
                built,
                group: 'Breadboard parts' as const,
            };
        }),
        ...Object.entries(SYSTEM_DESIGNS).map(([key, design]) => {
            const source = now[key]?.source ?? design.source;

            return {
                key,
                name: key,
                title: design.title,
                about: aboutOf(design.source),
                source,
                built: design.source,
                // A board, or a holder with its springs: placing other parts
                group:
                    recordOf(key)?.kind === 'mechanical'
                        ? ('Mechanical parts' as const)
                        : usesOf(source).length
                          ? ('Boards and assemblies' as const)
                          : ('Components' as const),
            };
        }),
    ];
});

export const byKey = computed(
    () => new Map(models.value.map((model) => [model.key, model])),
);

// A part's 3D that is the whole of it -- the DC motor's is the 130 motor,
// the Uno's its board -- is that part, not another: listed once, as it is
// wired; the 3D itself opened from what that part is made of
const standsIn = (model: Model) => {
    const of = recordOf(model.key)?.ratingsOf;
    const part = of ? byKey.value.get(of) : undefined;

    return !!part && part !== model && usesOf(part.source).includes(model.key);
};
const listed = computed(() => models.value.filter((model) => !standsIn(model)));

// The same part in other sizes, colours or kinds, kept as one entry with
// its options to choose from: a component by its title, "Name, option" --
// "SMD LED, 0805 red" beside "SMD LED, 5050 RGB"; a breadboard part by the
// family its record says it is of -- Battery: 2 × AA, 9 V (PP3), CR2032
const familyOf = (model: Model) =>
    isDesign(model)
        ? model.title.split(', ')[0]
        : (PARTS[model.key]?.family?.id ?? model.key);
const optionOf = (model: Model) =>
    isDesign(model)
        ? model.title.split(', ').slice(1).join(', ')
        : (PARTS[model.key]?.family?.type ?? '');

export const groups = computed(() =>
    GROUPS.map((name) => {
        const entries = new Map<string, Entry>();

        for (const model of listed.value.filter(
            (each) => each.group === name,
        )) {
            const id = familyOf(model);
            const entry = entries.get(id) ?? { id, title: '', options: [] };
            entry.options.push({ key: model.key, label: optionOf(model) });
            entries.set(id, entry);
        }

        // One option: its whole title; several: the name they share, its
        // options smallest first (6, 8, 10 pins)
        for (const entry of entries.values()) {
            if (isDesign(byKey.value.get(entry.options[0].key)!)) {
                entry.options.sort((one, other) =>
                    one.label.localeCompare(other.label, undefined, {
                        numeric: true,
                    }),
                );
            }

            const first = byKey.value.get(entry.options[0].key)!;
            entry.title =
                entry.options.length === 1
                    ? first.title
                    : isDesign(first)
                      ? first.title.split(', ')[0]
                      : (PARTS[first.key]?.family?.name ?? first.title);
        }

        return { name, entries: [...entries.values()] };
    }).filter((group) => group.entries.length),
);

export const entryOf = (key: string) =>
    groups.value
        .flatMap((group) => group.entries)
        .find((entry) => entry.options.some((option) => option.key === key));

// ------------------------------------------- Symbols, and what is used as one
// A schematic's symbol (a resistor's zigzag, an LED's triangle) is any part
// of its kind: under it, the parts that can be used as it -- a part's record
// says which symbol it is drawn as. Named in the address "symbol:resistor"
export const SYMBOL = 'symbol:';

/** The symbol shown, when what is picked is one rather than a part. */
export const shownSymbol = (picked: string) =>
    picked.startsWith(SYMBOL)
        ? (symbolOf(picked.slice(SYMBOL.length)) ?? null)
        : null;

/** The symbol a part is drawn as on a schematic, if it is one. */
export const schematicOf = (key: string) => {
    const id = recordOf(key)?.schematic;
    const found = id ? symbolOf(id) : undefined;

    return found && !found.real ? found : null;
};

/** What a part is called among the others of its symbol. */
export const partName = (key: string) => {
    const shown = byKey.value.get(key);
    const family = PARTS[key]?.family;

    return family ? `${family.name}, ${family.type}` : (shown?.title ?? key);
};

// Symbols that are another drawn otherwise -- the US zigzag for a resistor
// -- have the same parts used as them
const SAME_AS: Record<string, string> = { resistor_us: 'resistor' };

export const symbolGroups = computed(() =>
    SYMBOL_GROUPS.map((group) => ({
        name: group.name,
        symbols: group.symbols
            .filter((each) => !each.real)
            .map((each) => ({
                id: each.id,
                label: each.label,
                parts: listed.value
                    .filter(
                        (one) =>
                            schematicOf(one.key)?.id ===
                            (SAME_AS[each.id] ?? each.id),
                    )
                    .map((one) => one.key),
            })),
    })).filter((group) => group.symbols.length),
);

/** Who changed a part's drawing, 3D or record last, and when. */
export const changedNote = (changed: Changed | null) =>
    changed
        ? `Changed${changed.by ? ` by ${changed.by}` : ''}${
              changed.updated_at
                  ? `, ${new Date(changed.updated_at).toLocaleDateString(undefined, { dateStyle: 'medium' })}`
                  : ''
          }`
        : '';
