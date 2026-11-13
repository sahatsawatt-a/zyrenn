<script setup lang="ts">
import { Link, router, usePage } from '@inertiajs/vue3';
import {
    BookOpen,
    Cpu,
    FolderGit2,
    LayoutTemplate,
    Server,
    SquareCode,
    TestTubes,
} from '@lucide/vue';
import { watchDebounced } from '@vueuse/core';
import { computed, onBeforeUnmount } from 'vue';
import AppLogo from './AppLogo.vue';
import { appHref } from '@/lib/apps';
import NavFooter from './NavFooter.vue';
import NavUser from './NavUser.vue';
import ProjectSwitcher from './ProjectSwitcher.vue';
import SidebarGroups from './SidebarGroups.vue';
import {
    Sidebar,
    SidebarContent,
    SidebarFooter,
    SidebarHeader,
    SidebarMenu,
    SidebarMenuButton,
    SidebarMenuItem,
    useSidebar,
} from '@/components/ui/sidebar';
import { dashboard, guide } from '@/routes';
import { inboxChanges, useUnreadChats } from '@/composables/useUnreadChats';
import { page as codeAdminPage } from '@/routes/admin/code';
import { index as projectTypesPage } from '@/routes/admin/project-types';
import { page as serverPage } from '@/routes/admin/server';
import { page as testRunsPage } from '@/routes/admin/test-runs';
import { edit as appsSettings } from '@/routes/apps';
import {
    dashboard as projectDashboard,
    edit as projectSettings,
} from '@/routes/projects';
import type { NavItem } from '@/types';

const page = usePage();
const unread = useUnreadChats();

// On a phone the menu is a sheet over the page, and it stays across visits
// with the layout: a page chosen in it -- or reached any other way -- closes it
const { isMobile, setOpenMobile } = useSidebar();
const stopClosing = router.on('navigate', () => {
    if (isMobile.value) {
        setOpenMobile(false);
    }
});
onBeforeUnmount(stopClosing);

// How many of the project's chats with customers are to be answered: asked for again, a moment
// after one is written in or changed, so a run of them asks once
watchDebounced(
    inboxChanges,
    () => page.props.project && router.reload({ only: ['project'] }),
    { debounce: 400 },
);

// The apps of the space the page is in -- a project's, or one's own --
// grouped as its type says, the server having worked out which are on
const project = computed(() => page.props.project?.ref_id ?? null);
const groups = computed(() => page.props.sidebar?.groups ?? []);

const home = computed(() =>
    project.value ? projectDashboard(project.value) : dashboard(),
);

const badges = computed(() => ({
    chat: unread.value,
    inbox: page.props.project?.inbox ?? 0,
}));

// For whoever may switch apps on: where to do it
const more = computed(() => {
    if (!page.props.sidebar?.more) {
        return null;
    }

    return project.value
        ? `${projectSettings(project.value).url}#apps`
        : appsSettings();
});

// Help, and the app's own pages for whoever runs it: apart from the apps
const helpNavItems = computed<NavItem[]>(() => [
    {
        title: 'Repository',
        href: 'https://github.com/sahatsawatt-a/zyrenn',
        icon: FolderGit2,
    },
    { title: 'Guide', href: guide(), icon: BookOpen },
    // Every part the app knows, to look up
    { title: 'Parts', href: appHref('parts', project.value)!, icon: Cpu },
]);

const adminNavItems = computed<NavItem[]>(() =>
    page.props.auth.user?.is_admin
        ? [
              { title: 'Test runs', href: testRunsPage(), icon: TestTubes },
              {
                  title: 'Workflow settings',
                  href: codeAdminPage(),
                  icon: SquareCode,
              },
              {
                  title: 'Project types',
                  href: projectTypesPage(),
                  icon: LayoutTemplate,
              },
              { title: 'Server', href: serverPage(), icon: Server },
          ]
        : [],
);
</script>

<template>
    <Sidebar collapsible="icon" variant="inset">
        <SidebarHeader>
            <SidebarMenu>
                <SidebarMenuItem>
                    <SidebarMenuButton size="lg" as-child>
                        <Link :href="dashboard()">
                            <AppLogo />
                        </Link>
                    </SidebarMenuButton>
                </SidebarMenuItem>
            </SidebarMenu>
            <ProjectSwitcher />
        </SidebarHeader>

        <SidebarContent>
            <SidebarGroups
                :groups="groups"
                :project="project"
                :dashboard="home"
                :badges="badges"
                :more="more"
            />
        </SidebarContent>

        <SidebarFooter>
            <NavFooter :help="helpNavItems" :admin="adminNavItems" />
            <NavUser />
        </SidebarFooter>
    </Sidebar>
    <slot />
</template>
