<script setup lang="ts">
import { Link } from '@inertiajs/vue3';
import {
    Box,
    ChartNoAxesCombined,
    ChevronRight,
    Plus,
    Presentation,
} from '@lucide/vue';
import { useLocalStorage } from '@vueuse/core';
import { computed, ref } from 'vue';
import type { Component } from 'vue';
import {
    SidebarGroup,
    SidebarGroupLabel,
    SidebarMenu,
    SidebarMenuButton,
    SidebarMenuItem,
    SidebarProvider,
} from '@/components/ui/sidebar';
import { useCurrentUrl } from '@/composables/useCurrentUrl';
import { sidebarSections } from '@/lib/appFamilies';
import type { AppFamily } from '@/lib/appFamilies';
import { APPS, appHref } from '@/lib/apps';
import type { RouteDefinition } from '@/wayfinder';
import type { AppGroup, AppKey } from '@/types/apps';
import AppEntry from './AppEntry.vue';

// A space's apps as the sidebar lists them: Dashboard first, then each group
// under its heading, folding, the fold remembered by whoever folded it. The
// same drawing makes the admin's preview of a project type (`preview`):
// nothing to click, nothing remembered, and the apps a new project starts
// without drawn faded rather than left out. Apps on one engine show as one
// entry that unfolds (lib/appFamilies); with the sidebar drawn as icons, they
// are icons like any others, one click from where they go.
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

// The apps that are there: one's own space has no project-only ones
const shown = computed(() =>
    sidebarSections(
        props.groups,
        (key) => !!APPS[key] && (!!props.project || !APPS[key].projectOnly),
    ),
);

const FAMILY_ICONS: Record<string, Component> = {
    boards: Presentation,
    '3d': Box,
};

// Families left open, each person's own, kept in their browser. One holding the
// page you are on opens by itself, until you close it
const opened = useLocalStorage<string[]>('sidebar.families', []);
const shut = ref<string[]>([]);

const isIn = (apps: AppKey[]) =>
    apps.some((key) => {
        const href = appHref(key, props.project);

        return !!href && isCurrentUrl(href, undefined, true);
    });

const isOpen = (family: AppFamily, apps: AppKey[]) =>
    props.preview ||
    opened.value.includes(family.key) ||
    (isIn(apps) && !shut.value.includes(family.key));

const toggleFamily = (family: AppFamily, apps: AppKey[]) => {
    const open = isOpen(family, apps);

    opened.value = open
        ? opened.value.filter((key) => key !== family.key)
        : [...opened.value, family.key];
    shut.value = open
        ? [...shut.value, family.key]
        : shut.value.filter((key) => key !== family.key);
};

const nameIn = (family: AppFamily, key: AppKey) =>
    family.labels?.[key] ?? APPS[key].title;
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
            v-for="{ group, entries } in shown"
            :key="group.title ?? entries.length"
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
                <template
                    v-for="entry in entries"
                    :key="entry.kind === 'app' ? entry.key : entry.family.key"
                >
                    <AppEntry
                        v-if="entry.kind === 'app'"
                        :app="entry.key"
                        :name="APPS[entry.key].title"
                        :project="project"
                        :preview="preview"
                        :faded="preview && off.includes(entry.key)"
                        :badge="badges[entry.key]"
                    />
                    <template v-else>
                        <!-- The entry that unfolds; as icons, only what is in it -->
                        <SidebarMenuItem
                            class="group-data-[collapsible=icon]:hidden"
                            :data-family="entry.family.key"
                        >
                            <SidebarMenuButton
                                :aria-expanded="
                                    isOpen(entry.family, entry.apps)
                                "
                                :disabled="preview"
                                data-test="sidebar-family"
                                @click="toggleFamily(entry.family, entry.apps)"
                            >
                                <component
                                    :is="FAMILY_ICONS[entry.family.key]"
                                />
                                <span>{{ entry.family.title }}</span>
                                <ChevronRight
                                    v-if="!preview"
                                    class="ml-auto size-3.5 transition-transform"
                                    :class="{
                                        'rotate-90': isOpen(
                                            entry.family,
                                            entry.apps,
                                        ),
                                    }"
                                />
                            </SidebarMenuButton>
                        </SidebarMenuItem>
                        <div
                            class="border-sidebar-border ml-3.5 flex flex-col gap-1 border-l pl-2 group-data-[collapsible=icon]:ml-0 group-data-[collapsible=icon]:flex group-data-[collapsible=icon]:border-0 group-data-[collapsible=icon]:pl-0"
                            :class="{
                                hidden: !isOpen(entry.family, entry.apps),
                            }"
                            :data-family-apps="entry.family.key"
                        >
                            <AppEntry
                                v-for="key in entry.apps"
                                :key="key"
                                :app="key"
                                :name="nameIn(entry.family, key)"
                                :project="project"
                                :preview="preview"
                                :faded="preview && off.includes(key)"
                                :badge="badges[key]"
                            />
                        </div>
                    </template>
                </template>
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
