<script setup lang="ts">
// A house in 3D on its own page (#140): made from its floor plan, which it
// follows live as anyone draws on it; looked round or walked through, a
// storey at a time. Its plan is a click away.
import { Head, Link, setLayoutProps } from '@inertiajs/vue3';
import { Layers, PencilRuler } from '@lucide/vue';
import { computed, ref, watchEffect } from 'vue';
import { Button } from '@/components/ui/button';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { sharingIsOn, useShared } from '@/composables/useShared';
import { useSharedItems } from '@/features/boards/canvas/useBoardSync';
import type { Item } from '@/features/boards/model/items';
import type { PlanSettings } from '@/features/floorplans/model';
import { settingsOf } from '@/features/floorplans/model';
import HousePane from '@/features/houses/HousePane.vue';
import { owned } from '@/lib/projects';
import { show as planShow } from '@/routes/floorplans';
import { index as ownIndex, show } from '@/routes/houses';
import { index as projectIndex } from '@/routes/projects/houses';

const props = defineProps<{
    board: {
        ref_id: string;
        title: string;
        content: { items?: Item[] } | null;
        updated_at: string;
    };
    plan: Partial<PlanSettings>;
    can_edit: boolean;
}>();

// Followed live as the plan is drawn on, when the collaboration server is on
const shared = sharingIsOn() ? useShared(`boards.${props.board.ref_id}`) : null;
const items = shared
    ? useSharedItems(shared.document, props.board.content?.items ?? [])
    : ref<Item[]>(props.board.content?.items ?? []);

const settings = computed(() => settingsOf(props.plan));
const storeys = computed(() =>
    [...settings.value.storeys].sort((a, b) => b.elevation - a.elevation),
);
const storey = ref(settings.value.storeys[0].id);
const title = computed(() => props.board.title || 'Untitled house');

watchEffect(() => {
    setLayoutProps({
        breadcrumbs: [
            { title: 'Houses', href: owned(ownIndex, projectIndex)() },
            { title: title.value, href: show(props.board.ref_id) },
        ],
    });
});
</script>

<template>
    <Head :title="title" />

    <div class="flex h-[calc(100dvh-4rem)] min-h-[420px] flex-col">
        <div class="flex items-center gap-2 border-b px-3 py-2">
            <h1
                class="min-w-0 flex-1 truncate text-sm font-medium"
                data-test="house-title"
            >
                {{ title }}
            </h1>
            <Select v-if="storeys.length > 1" v-model="storey">
                <SelectTrigger
                    size="sm"
                    class="h-8 w-auto gap-1 text-xs"
                    aria-label="Storey"
                    data-test="house-storey"
                >
                    <Layers class="size-3.5" />
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    <SelectItem
                        v-for="one in storeys"
                        :key="one.id"
                        :value="one.id"
                        >{{ one.name }}</SelectItem
                    >
                </SelectContent>
            </Select>
            <Button variant="outline" size="sm" as-child data-test="house-plan">
                <Link :href="planShow(board.ref_id)">
                    <PencilRuler />
                    {{ can_edit ? 'Edit the plan' : 'The plan' }}
                </Link>
            </Button>
        </div>

        <div class="min-h-0 flex-1">
            <HousePane
                :items="items"
                :settings="plan"
                :storey="storey"
                :title="title"
                :remember="board.ref_id"
            />
        </div>
    </div>
</template>
