<script setup lang="ts">
import { defineAsyncComponent } from 'vue';
import AppContent from '@/components/app/AppContent.vue';
import AppShell from '@/components/app/AppShell.vue';
import AppSidebar from '@/components/app/AppSidebar.vue';
import AppSidebarHeader from '@/components/app/AppSidebarHeader.vue';
import { Toaster } from '@/components/ui/sonner';
import type { BreadcrumbItem } from '@/types';

// Shown only while files go up or a tour plays: fetched after the page is
// drawn, not with the app -- the uploads bring the Drive's routes with them
const UploadQueue = defineAsyncComponent(
    () => import('@/features/drive/components/UploadQueue.vue'),
);
const TourPlayer = defineAsyncComponent(
    () => import('@/features/browser/TourPlayer.vue'),
);

type Props = {
    breadcrumbs?: BreadcrumbItem[];
};

withDefaults(defineProps<Props>(), {
    breadcrumbs: () => [],
});
</script>

<template>
    <AppShell variant="sidebar">
        <AppSidebar />
        <AppContent variant="sidebar" class="min-w-0 overflow-x-clip">
            <AppSidebarHeader :breadcrumbs="breadcrumbs" />
            <slot />
        </AppContent>
        <Toaster />
        <UploadQueue />
        <TourPlayer />
    </AppShell>
</template>
