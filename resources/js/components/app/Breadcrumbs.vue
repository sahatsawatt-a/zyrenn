<script setup lang="ts">
import { Link } from '@inertiajs/vue3';
import { computed } from 'vue';
import {
    Breadcrumb,
    BreadcrumbEllipsis,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList,
    BreadcrumbPage,
    BreadcrumbSeparator,
} from '@/components/ui/breadcrumb';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { BreadcrumbItem as BreadcrumbItemType } from '@/types';

// Where the page is, on one line however long: each step cut short when it
// must. On a phone only the page itself shows, the steps before it folded
// behind "…", so the bar keeps its height.
type Props = {
    breadcrumbs: BreadcrumbItemType[];
};

const props = defineProps<Props>();

const before = computed(() => props.breadcrumbs.slice(0, -1));
</script>

<template>
    <Breadcrumb class="min-w-0">
        <BreadcrumbList class="min-w-0 flex-nowrap">
            <!-- A phone: the steps before, behind one button -->
            <template v-if="before.length">
                <BreadcrumbItem class="md:hidden">
                    <DropdownMenu>
                        <DropdownMenuTrigger
                            class="hover:text-foreground rounded"
                            aria-label="The pages before this one"
                            data-test="breadcrumbs-before"
                        >
                            <BreadcrumbEllipsis class="size-6" />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="start">
                            <DropdownMenuItem
                                v-for="(item, index) in before"
                                :key="index"
                                as-child
                            >
                                <Link :href="item.href">{{ item.title }}</Link>
                            </DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                </BreadcrumbItem>
                <BreadcrumbSeparator class="md:hidden" />
            </template>

            <template v-for="(item, index) in breadcrumbs" :key="index">
                <BreadcrumbItem
                    v-if="index === breadcrumbs.length - 1"
                    class="min-w-0"
                >
                    <BreadcrumbPage class="block truncate">{{
                        item.title
                    }}</BreadcrumbPage>
                </BreadcrumbItem>
                <template v-else>
                    <BreadcrumbItem class="hidden min-w-0 md:inline-flex">
                        <BreadcrumbLink as-child>
                            <Link
                                :href="item.href"
                                class="block max-w-[14rem] truncate"
                                >{{ item.title }}</Link
                            >
                        </BreadcrumbLink>
                    </BreadcrumbItem>
                    <BreadcrumbSeparator class="hidden md:block" />
                </template>
            </template>
        </BreadcrumbList>
    </Breadcrumb>
</template>
