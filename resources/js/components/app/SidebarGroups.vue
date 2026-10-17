<script setup lang="ts">
import { Link } from '@inertiajs/vue3';
import { ChartNoAxesCombined, ChevronRight, Plus } from '@lucide/vue';
import { useLocalStorage } from '@vueuse/core';
import { computed } from 'vue';
import {
    SidebarGroup,
    SidebarGroupLabel,
    SidebarMenu,
    SidebarMenuBadge,
    SidebarMenuButton,
    SidebarMenuItem,
    SidebarProvider,
} from '@/components/ui/sidebar';
import { useCurrentUrl } from '@/composables/useCurrentUrl';
import { APPS, appHref } from '@/lib/apps';
import type { RouteDefinition } from '@/wayfinder';
import type { AppGroup, AppKey } from '@/types/apps';

// A space's apps as the sidebar lists them: Dashboard first, then each group
// under its heading, folding, the fold remembered by whoever folded it. The
// same drawing makes the admin's preview of a project type (`preview`):
// nothing to click, nothing remembered, and the apps a new project starts
// without drawn faded rather than left out.
const props = withDefaults(
    defineProps<{
        groups: AppGroup[];
        // The project the links go to; none, one's own space
        project?: string | null;
        dashboard?: RouteDefinition<'get'> | null;
        // How many wait in an app: unread chats, customers to answer
        badges?: Partial<Record<AppKey, number>>;
        // Where "+ More apps" leads, for those who may switch apps on
        more?: RouteDefinition<'get'> | string | null;
        preview?: boolean;
        // In a preview: the apps that start off
        off?: AppKey[];
    }>(),
    {
        project: null,
        dashboard: null,
        badges: () => ({}),
        more: null,
        preview: false,
        off: () => [],
    },
);

const { isCurrentUrl } = useCurrentUrl();

// Folded groups, by heading: each person's own, kept in their browser
const folded = useLocalStorage<string[]>('sidebar.folded', []);

const isFolded = (group: AppGroup) =>
    !props.preview && !!group.title && folded.value.includes(group.title);

const fold = (group: AppGroup) => {
    if (props.preview || !group.title) {
        return;
    }

    folded.value = isFolded(group)
        ? folded.value.filter((title) => title !== group.title)
        : [...folded.value, group.title];
};

// The apps of a group that are there: one's own space has no project-only ones
const appsOf = (group: AppGroup) =>
    group.apps.filter(
        (key) => APPS[key] && (props.project || !APPS[key].projectOnly),
    );

const shown = computed(() =>
    props.groups
        .map((group) => ({ group, apps: appsOf(group) }))
        .filter(({ apps }) => apps.length > 0),
);
</script>

<template>
    <component
        :is="preview ? SidebarProvider : 'div'"
        v-bind="preview ? { open: true, class: 'min-h-0' } : {}"
        class="contents"
        data-test="sidebar-groups"
    >
        <SidebarGroup class="px-2 py-0">
            <SidebarMenu>
                <SidebarMenuItem>
                    <SidebarMenuButton
                        :as-child="!preview && !!dashboard"
                        :is-active="
                            !preview && !!dashboard && isCurrentUrl(dashboard)
                        "
                        tooltip="Dashboard"
                    >
                        <Link v-if="!preview && dashboard" :href="dashboard">
                            <ChartNoAxesCombined />
                            <span>Dashboard</span>
                        </Link>
                        <template v-else>
                            <ChartNoAxesCombined />
                            <span>Dashboard</span>
                        </template>
                    </SidebarMenuButton>
                </SidebarMenuItem>
            </SidebarMenu>
        </SidebarGroup>

        <SidebarGroup
            v-for="{ group, apps } in shown"
            :key="group.title ?? apps.join()"
            class="group-data-[collapsible=icon]:border-sidebar-border px-2 py-0 group-data-[collapsible=icon]:mt-1 group-data-[collapsible=icon]:border-t group-data-[collapsible=icon]:pt-1"
            :data-group="group.title ?? ''"
        >
            <SidebarGroupLabel
                v-if="group.title"
                as-child
                class="cursor-pointer select-none"
            >
                <button
                    type="button"
                    class="flex w-full items-center gap-1 tracking-wide uppercase"
                    :aria-expanded="!isFolded(group)"
                    :disabled="preview"
                    data-test="sidebar-group-toggle"
                    @click="fold(group)"
                >
                    <span class="truncate">{{ group.title }}</span>
                    <ChevronRight
                        v-if="!preview"
                        class="ml-auto size-3.5 transition-transform"
                        :class="{ 'rotate-90': !isFolded(group) }"
                    />
                </button>
            </SidebarGroupLabel>

            <!-- Folded, its apps still show as icons when the sidebar is -->
            <SidebarMenu
                :class="{
                    'hidden group-data-[collapsible=icon]:flex':
                        isFolded(group),
                }"
            >
                <SidebarMenuItem
                    v-for="key in apps"
                    :key="key"
                    :class="{ 'opacity-45': preview && off.includes(key) }"
                    :data-app="key"
                >
                    <SidebarMenuButton
                        :as-child="!preview && !!appHref(key, project)"
                        :is-active="
                            !preview &&
                            !!appHref(key, project) &&
                            isCurrentUrl(appHref(key, project)!)
                        "
                        :tooltip="APPS[key].title"
                    >
                        <Link
                            v-if="!preview && appHref(key, project)"
                            :href="appHref(key, project)!"
                        >
                            <component :is="APPS[key].icon" />
                            <span>{{ APPS[key].title }}</span>
                        </Link>
                        <template v-else>
                            <component :is="APPS[key].icon" />
                            <span>{{ APPS[key].title }}</span>
                        </template>
                    </SidebarMenuButton>
                    <SidebarMenuBadge
                        v-if="badges[key]"
                        class="bg-primary text-primary-foreground rounded-full"
                        :data-badge="APPS[key].title"
                    >
                        {{ badges[key]! > 99 ? '99+' : badges[key] }}
                    </SidebarMenuBadge>
                </SidebarMenuItem>
            </SidebarMenu>
        </SidebarGroup>

        <SidebarGroup v-if="more && !preview" class="px-2 py-0">
            <SidebarMenu>
                <SidebarMenuItem>
                    <SidebarMenuButton
                        as-child
                        tooltip="More apps"
                        class="text-muted-foreground"
                    >
                        <Link :href="more" data-test="sidebar-more">
                            <Plus />
                            <span>More apps</span>
                        </Link>
                    </SidebarMenuButton>
                </SidebarMenuItem>
            </SidebarMenu>
        </SidebarGroup>
    </component>
</template>
