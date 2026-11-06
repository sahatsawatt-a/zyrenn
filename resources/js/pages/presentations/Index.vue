<script setup lang="ts">
import { Head, Link, router } from '@inertiajs/vue3';
import { LoaderCircle, MonitorPlay, Plus } from '@lucide/vue';
import { onMounted, ref } from 'vue';
import EmptyState from '@/components/common/EmptyState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import { Button } from '@/components/ui/button';
import { useSpaceChanges } from '@/composables/useSpaceChanges';
import BoardGlimpse from '@/features/dashboard/components/BoardGlimpse.vue';
import type { Preview } from '@/features/dashboard/preview';
import { canChange, owned } from '@/lib/projects';
import { formatRelativeTime } from '@/lib/utils';
import { show, store } from '@/routes/presentations';
import { store as projectStore } from '@/routes/projects/presentations';

// The presentations, newest first, and a new one, opened on its first slide.
type Presentation = {
    ref_id: string;
    title: string;
    slides: number;
    updated_at: string;
    edited_by: string | null;
};

defineProps<{
    presentations: Presentation[];
    previews: Record<string, Preview>;
}>();

useSpaceChanges(['boards'], ['presentations', 'previews']);

const editable = canChange();
const storeRoute = owned(store, projectStore);
const making = ref(false);

const make = () => {
    making.value = true;
    router.post(
        storeRoute.url(),
        {},
        { onFinish: () => (making.value = false) },
    );
};

// Opened from New elsewhere: made straight away
onMounted(() => {
    if (editable && new URLSearchParams(window.location.search).has('new')) {
        make();
    }
});
</script>

<template>
    <Head title="Presentations" />

    <div class="flex flex-col gap-4 p-4 sm:p-6">
        <PageHeader
            :icon="MonitorPlay"
            title="Presentations"
            description="Slides to show: themes, layouts, animations and notes for the speaker."
        >
            <Button
                v-if="editable"
                :disabled="making"
                data-test="presentation-new"
                @click="make"
            >
                <LoaderCircle v-if="making" class="animate-spin" />
                <Plus v-else />
                New presentation
            </Button>
        </PageHeader>

        <div
            v-if="presentations.length"
            class="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-3"
            data-test="presentations"
        >
            <Link
                v-for="presentation in presentations"
                :key="presentation.ref_id"
                :href="show(presentation.ref_id)"
                class="bg-card hover:border-primary/40 flex min-w-0 flex-col overflow-hidden rounded-xl border transition-colors"
                data-test="presentation-card"
            >
                <div
                    class="bg-muted text-muted-foreground h-[140px] shrink-0 overflow-hidden"
                    aria-hidden="true"
                >
                    <BoardGlimpse
                        :preview="previews[`board:${presentation.ref_id}`]"
                        :width="280"
                        :height="140"
                    />
                </div>
                <div class="grid gap-0.5 px-3 py-2.5">
                    <p class="truncate text-sm font-medium">
                        {{ presentation.title || 'Untitled presentation' }}
                    </p>
                    <p class="text-muted-foreground truncate text-xs">
                        {{ presentation.slides }}
                        {{ presentation.slides === 1 ? 'slide' : 'slides' }} ·
                        {{ formatRelativeTime(presentation.updated_at) }}
                        <template v-if="presentation.edited_by">
                            · {{ presentation.edited_by }}</template
                        >
                    </p>
                </div>
            </Link>
        </div>

        <EmptyState v-else :icon="MonitorPlay" title="No presentations yet">
            <p class="text-muted-foreground text-sm">
                Make slides here with only the tools slides need. A whiteboard
                can still have slides of its own.
            </p>
        </EmptyState>
    </div>
</template>
