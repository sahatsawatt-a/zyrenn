// What the dashboard's "New lately" lists, newest first, each to its page in
// the guide. Change WHATS_NEW_SINCE when adding one, so it shows again to those
// who hid it.
export const WHATS_NEW_SINCE = '2026-11-06';

export const WHATS_NEW: { title: string; href: string }[] = [
    { title: 'A trash in the Drive', href: '/guide/drive/files-and-folders' },
    {
        title: 'Timed exercises and open dates',
        href: '/guide/exercises/sharing-and-results',
    },
    {
        title: 'Go back to a workflow version',
        href: '/guide/workflows/publish',
    },
    { title: 'Import CSV into tables', href: '/guide/tables/find-and-sort' },
    { title: 'A full guide', href: '/guide/build-something' },
    { title: 'Music Studio', href: '/guide/music/studio' },
    { title: 'Callout colours', href: '/guide/notes/writing' },
    {
        title: 'Exercises that change their numbers',
        href: '/guide/exercises/values-that-change',
    },
    { title: 'New workflow steps', href: '/guide/workflows/steps' },
];
