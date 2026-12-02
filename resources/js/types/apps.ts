// The apps a space shows, and how its sidebar groups them. App admins keep
// the project types -- each a template of groups and the apps a new project
// of that type starts with -- and the layout of a person's own space; a
// project's owners and editors switch its apps on or off. The server works
// out what a page shows (App\Support\Apps) and hands it over as the shared
// `sidebar` prop; the page only draws it.

/** Every app a space can have, by key. Dashboard is always shown, first. */
export type AppKey =
    | 'chat'
    | 'inbox'
    // The content planner (#198): a project's posts for social media
    | 'planner'
    | 'notes'
    | 'boards'
    // Beside Boards in the sidebar, and on whenever Boards is (lib/appFamilies)
    | 'presentations'
    // Houses drawn to scale (#140): beside Boards as Floor plans, and in 3D
    // as Houses, on whenever Boards and Designs are (lib/appFamilies)
    | 'floorplans'
    | 'houses'
    | 'tables'
    | 'sheets'
    | 'exercises'
    | 'drive'
    | 'maps'
    | 'trips'
    | 'designs'
    | 'cad'
    | 'circuits'
    // Real boards on the MQTT broker (#147)
    | 'things'
    | 'parts'
    | 'media'
    | 'music'
    | 'workflows'
    | 'agents'
    | 'knowledge'
    | 'product'
    | 'tickets'
    | 'prototypes'
    | 'browser_checks'
    | 'lab'
    // The Downloader (#199): videos and posts' photos from a link, into one's own Drive
    | 'downloads';

/** A heading in the sidebar and its apps in order; no title, no heading. */
export type AppGroup = { title: string | null; apps: AppKey[] };

/**
 * A project type, as an app admin keeps it: its groups (every app placed in
 * one, or left out of the sidebar altogether) and the apps a new project of
 * it starts with switched on.
 */
export type ProjectType = {
    key: string;
    name: string;
    description: string;
    // A lucide icon's name
    icon: string;
    groups: AppGroup[];
    on: AppKey[];
};

/**
 * What the sidebar shows here (the shared `sidebar` prop): the space's groups
 * with only its apps that are on, empty groups left out; whether this person
 * may switch apps on ("+ More apps"); and the type, in a project.
 */
export type Sidebar = {
    groups: AppGroup[];
    more: boolean;
    type: { key: string; name: string } | null;
};
