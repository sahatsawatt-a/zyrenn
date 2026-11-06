<script setup lang="ts">
import { Link } from '@inertiajs/vue3';
import { computed } from 'vue';
import {
    SidebarMenuBadge,
    SidebarMenuButton,
    SidebarMenuItem,
} from '@/components/ui/sidebar';
import { useCurrentUrl } from '@/composables/useCurrentUrl';
import { APPS, appHref } from '@/lib/apps';
import type { AppKey } from '@/types/apps';

// One app in the sidebar: its picture and name, going to its page, with how many
// wait in it. In a preview of a project type, nothing to click.
const props = defineProps<{
    app: AppKey;
    name: string;
    project: string | null;
    preview: boolean;
    faded: boolean;
    badge?: number;
}>();

const { isCurrentUrl } = useCurrentUrl();

const href = computed(() => appHref(props.app, props.project));
</script>

<template>
    <SidebarMenuItem :class="{ 'opacity-45': faded }" :data-app="app">
        <SidebarMenuButton
            :as-child="!preview && !!href"
            :is-active="!preview && !!href && isCurrentUrl(href)"
            :tooltip="name"
        >
            <Link v-if="!preview && href" :href="href">
                <component :is="APPS[app].icon" />
                <span>{{ name }}</span>
            </Link>
            <template v-else>
                <component :is="APPS[app].icon" />
                <span>{{ name }}</span>
            </template>
        </SidebarMenuButton>
        <SidebarMenuBadge
            v-if="badge"
            class="bg-primary text-primary-foreground rounded-full"
            :data-badge="APPS[app].title"
        >
            {{ badge > 99 ? '99+' : badge }}
        </SidebarMenuBadge>
    </SidebarMenuItem>
</template>
