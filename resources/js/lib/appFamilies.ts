// Apps built on one engine sit under one entry in the sidebar: the kinds of board
// together, and what is made in 3D. Only how they are shown: the server still
// says which apps a space has and how they are grouped (App\Support\Apps), and
// each keeps its own address.
import type { AppGroup, AppKey } from '@/types/apps';

export type AppFamily = {
    key: string;
    title: string;
    apps: AppKey[];
    // What an app is called beside the others, where its own name would mislead
    labels?: Partial<Record<AppKey, string>>;
    // Kept on with another: the server doesn't list these as apps of their own
    alongside?: Partial<Record<AppKey, AppKey>>;
};

export const APP_FAMILIES: AppFamily[] = [
    {
        key: 'boards',
        title: 'Boards',
        apps: [
            'boards',
            'presentations',
            'floorplans',
            'circuits',
            'cad',
            'prototypes',
        ],
        labels: { boards: 'Whiteboards' },
        alongside: { presentations: 'boards', floorplans: 'boards' },
    },
    // Parts made from sizes, and houses made from their floor plans
    {
        key: '3d',
        title: '3D',
        apps: ['designs', 'houses'],
        alongside: { houses: 'designs' },
    },
];

/** Reference to look things up in: in the Help menu, not among the apps. */
export const IN_HELP: AppKey[] = ['parts'];

export type SidebarEntry =
    | { kind: 'app'; key: AppKey }
    | { kind: 'family'; family: AppFamily; apps: AppKey[] };

export type SidebarSection = { group: AppGroup; entries: SidebarEntry[] };

/**
 * A space's groups as the sidebar lists them. A family with two or more apps
 * here is one entry, where the first of them is, holding the others wherever
 * they were put. One left alone is a plain entry in its place: a list of one is
 * no help. A group left with nothing isn't shown.
 */
export function sidebarSections(
    groups: AppGroup[],
    isThere: (key: AppKey) => boolean,
    families: AppFamily[] = APP_FAMILIES,
): SidebarSection[] {
    const here = (key: AppKey) => !IN_HELP.includes(key) && isThere(key);
    const listed = groups.flatMap((group) => group.apps.filter(here));
    const present = [
        ...listed,
        ...families.flatMap((family) =>
            Object.entries(family.alongside ?? {}).flatMap(([app, withApp]) =>
                listed.includes(withApp) ? [app as AppKey] : [],
            ),
        ),
    ];
    const familyOf = (key: AppKey) => {
        const family = families.find((one) => one.apps.includes(key));

        return family &&
            family.apps.filter((app) => present.includes(app)).length > 1
            ? family
            : null;
    };
    const placed = new Set<string>();

    return groups
        .map((group) => ({
            group,
            entries: group.apps.filter(here).flatMap((key): SidebarEntry[] => {
                const family = familyOf(key);

                if (!family) {
                    return [{ kind: 'app', key }];
                }

                if (placed.has(family.key)) {
                    return [];
                }

                placed.add(family.key);

                return [
                    {
                        kind: 'family',
                        family,
                        apps: family.apps.filter((app) =>
                            present.includes(app),
                        ),
                    },
                ];
            }),
        }))
        .filter(({ entries }) => entries.length > 0);
}

/** The apps in the order a sidebar lists them, for what walks through them. */
export const appsInOrder = (sections: SidebarSection[]): AppKey[] =>
    sections.flatMap(({ entries }) =>
        entries.flatMap((entry) =>
            entry.kind === 'app' ? [entry.key] : entry.apps,
        ),
    );
