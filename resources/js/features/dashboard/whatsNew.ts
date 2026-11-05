// What the dashboard's "New lately" lists, newest first, each to its page in
// the guide. Change WHATS_NEW_SINCE when adding one, so it shows again to those
// who hid it.
export const WHATS_NEW_SINCE = '2026-11-05';

export const WHATS_NEW: { title: string; href: string }[] = [
    { title: 'A full guide', href: '/guide/build-something' },
    { title: 'Music Studio', href: '/guide/music/studio' },
    { title: 'Callout colours', href: '/guide/notes/writing' },
    {
        title: 'Exercises that change their numbers',
        href: '/guide/exercises/values-that-change',
    },
    { title: 'New workflow steps', href: '/guide/workflows/steps' },
];
