/** The parts of a dashboard that can be left off it. */
export type SectionKey =
    | 'waiting'
    | 'news'
    | 'projects'
    | 'glance'
    | 'activity'
    | 'chats'
    | 'members'
    | 'recent'
    | 'counts';

/** Which dashboard: one's own, or a project's (all projects share the choice). */
export type DashboardKind = 'mine' | 'project';

export type Section = { key: SectionKey; label: string; on: DashboardKind[] };

/** In the order they come down the page. */
export const SECTIONS: Section[] = [
    { key: 'waiting', label: 'Waiting on you', on: ['mine', 'project'] },
    { key: 'news', label: 'What’s new', on: ['mine', 'project'] },
    { key: 'projects', label: 'Your projects', on: ['mine'] },
    { key: 'glance', label: 'At a glance', on: ['project'] },
    { key: 'activity', label: 'What happened', on: ['project'] },
    { key: 'chats', label: 'Chat', on: ['project'] },
    { key: 'members', label: 'Members', on: ['project'] },
    {
        key: 'recent',
        label: 'Pick up where you left off',
        on: ['mine', 'project'],
    },
    { key: 'counts', label: 'How much is here', on: ['mine', 'project'] },
];

/** The parts a dashboard of `kind` has. */
export const sectionsOn = (kind: DashboardKind): Section[] =>
    SECTIONS.filter((section) => section.on.includes(kind));

/** What is left off each dashboard, as kept in the browser. */
export type Hidden = Partial<Record<DashboardKind, SectionKey[]>>;

/**
 * What a browser kept, read with care: anything not a known part of that
 * dashboard is let go, so an old or edited value can't hide what it means not to.
 */
export const hiddenOn = (kept: unknown, kind: DashboardKind): SectionKey[] => {
    const list =
        kept && typeof kept === 'object'
            ? (kept as Record<string, unknown>)[kind]
            : undefined;
    const known = new Set(sectionsOn(kind).map((section) => section.key));

    return Array.isArray(list)
        ? list.filter((key): key is SectionKey => known.has(key as SectionKey))
        : [];
};

/** `kept` with `key` shown or left off on `kind`'s dashboard, the other untouched. */
export const withShown = (
    kept: Hidden,
    kind: DashboardKind,
    key: SectionKey,
    shown: boolean,
): Hidden => {
    const now = hiddenOn(kept, kind).filter((hidden) => hidden !== key);

    return { ...kept, [kind]: shown ? now : [...now, key] };
};
