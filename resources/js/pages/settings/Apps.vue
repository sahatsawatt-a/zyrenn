<script setup lang="ts">
import { Head, router } from '@inertiajs/vue3';
import { toast } from 'vue-sonner';
import AppsEditor from '@/components/app/AppsEditor.vue';
import Heading from '@/components/common/Heading.vue';
import { edit, update } from '@/routes/apps';
import type { AppGroup, AppKey } from '@/types/apps';

// The apps of one's own space: grouped as the app's admins lay one's own
// space out, each switched on or off by its owner. The apps only a project
// has are not here.
defineOptions({
    layout: {
        breadcrumbs: [{ title: 'Apps', href: edit() }],
    },
});

defineProps<{
    layout: AppGroup[];
    on: AppKey[];
}>();

const toggle = (key: AppKey, on: boolean) =>
    router.patch(
        update.url(),
        { apps: { [key]: on } },
        {
            preserveScroll: true,
            onError: (errors) =>
                toast.error(
                    Object.values(errors)[0] ?? 'Something went wrong.',
                ),
        },
    );
</script>

<template>
    <Head title="Apps" />

    <h1 class="sr-only">Apps</h1>

    <div class="space-y-6">
        <Heading
            variant="small"
            title="Apps"
            description="What your own space's sidebar shows. Switched off, an app is only out of sight: what is in it stays."
        />
        <AppsEditor
            :groups="layout"
            :on="on"
            :can-change="true"
            personal
            @toggle="toggle"
        />
    </div>
</template>
