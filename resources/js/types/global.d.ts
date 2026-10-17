import type { CurrentProject, ProjectSummary } from '@/lib/projects';
import type { Sidebar } from '@/types/apps';
import type { Auth } from '@/types/auth';

// Extend ImportMeta interface for Vite...
declare module 'vite/client' {
    interface ImportMetaEnv {
        readonly VITE_APP_NAME: string;
        [key: string]: string | boolean | undefined;
    }

    interface ImportMeta {
        readonly env: ImportMetaEnv;
        readonly glob: <T>(pattern: string) => Record<string, () => Promise<T>>;
    }
}

declare module '@inertiajs/core' {
    export interface InertiaConfig {
        sharedPageProps: {
            name: string;
            // Whose the app is, as the LICENSE says: the notice at the foot of the public pages
            copyright: string;
            auth: Auth;
            // The project the page is in; null on the user's own things
            project: CurrentProject | null;
            // Every project the user is in, by name
            projects: ProjectSummary[];
            sidebarOpen: boolean;
            // What the sidebar shows here, grouped (App\\Support\\Apps); none for a guest
            sidebar: Sidebar | null;
            // Messages from others not yet read, in rooms shared with people
            unreadChats: number;
            [key: string]: unknown;
        };
    }
}

declare module 'vue' {
    interface ComponentCustomProperties {
        $inertia: typeof Router;
        $page: Page;
        $headManager: ReturnType<typeof createHeadManager>;
    }
}
