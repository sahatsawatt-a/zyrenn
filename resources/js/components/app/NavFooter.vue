<script setup lang="ts">
import { Link } from '@inertiajs/vue3';
import { ChevronRight, LifeBuoy } from '@lucide/vue';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
    SidebarMenu,
    SidebarMenuButton,
    SidebarMenuItem,
    useSidebar,
} from '@/components/ui/sidebar';
import { toUrl } from '@/lib/utils';
import type { NavItem } from '@/types';

// Help, and the app's own pages for whoever runs it: one row at the foot of
// the sidebar that opens them as a menu, so they never crowd the apps above

type Props = {
    help: NavItem[];
    // For the app's admins alone; none for anyone else
    admin?: NavItem[];
};

const props = withDefaults(defineProps<Props>(), { admin: () => [] });

const { isMobile } = useSidebar();

// Another site opens beside the app; a page of the app's own opens in it
const outside = (item: NavItem) => toUrl(item.href).startsWith('http');

const title = () => (props.admin.length ? 'Help & admin' : 'Help');
</script>

<template>
    <SidebarMenu>
        <SidebarMenuItem>
            <DropdownMenu>
                <DropdownMenuTrigger as-child>
                    <SidebarMenuButton
                        :tooltip="title()"
                        class="data-[state=open]:bg-sidebar-accent text-neutral-600 hover:text-neutral-800 dark:text-neutral-300 dark:hover:text-neutral-100"
                        data-test="sidebar-help"
                    >
                        <LifeBuoy />
                        <span>{{ title() }}</span>
                        <ChevronRight class="ml-auto size-4 opacity-60" />
                    </SidebarMenuButton>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                    class="min-w-52 rounded-lg"
                    :side="isMobile ? 'top' : 'right'"
                    align="end"
                    :side-offset="6"
                >
                    <template
                        v-for="(items, at) in [help, admin].filter(
                            (one) => one.length,
                        )"
                        :key="at"
                    >
                        <DropdownMenuSeparator v-if="at > 0" />
                        <DropdownMenuLabel
                            class="text-muted-foreground text-xs font-medium"
                        >
                            {{ at === 0 ? 'Help' : 'Admin' }}
                        </DropdownMenuLabel>
                        <DropdownMenuGroup>
                            <DropdownMenuItem
                                v-for="item in items"
                                :key="item.title"
                                as-child
                            >
                                <a
                                    v-if="outside(item)"
                                    :href="toUrl(item.href)"
                                    target="_blank"
                                    rel="noopener noreferrer"
                                >
                                    <component :is="item.icon" />
                                    {{ item.title }}
                                </a>
                                <Link v-else :href="toUrl(item.href)">
                                    <component :is="item.icon" />
                                    {{ item.title }}
                                </Link>
                            </DropdownMenuItem>
                        </DropdownMenuGroup>
                    </template>
                </DropdownMenuContent>
            </DropdownMenu>
        </SidebarMenuItem>
    </SidebarMenu>
</template>
