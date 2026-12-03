<script setup lang="ts">
import { Link } from '@inertiajs/vue3';
import type { InertiaLinkProps } from '@inertiajs/vue3';
import { Folder } from '@lucide/vue';
import { useTemplateRef } from 'vue';
import type { Component } from 'vue';
import Highlight from '@/components/common/Highlight.vue';
import ItemActions from './ItemActions.vue';
import { formatRelativeTime } from '@/lib/utils';
import Tip from '@/components/common/Tip.vue';

// A note, board or table in a folder view, as a card in the grid or a row in
// the list. Drag handlers bound on it fall through to the card.
defineProps<{
    layout: 'grid' | 'list';
    href: InertiaLinkProps['href'];
    icon: Component;
    // A picture of it in place of the icon, where its kind keeps one
    picture?: string | null;
    title: string;
    query: string;
    // Only in search results, which span every folder
    path?: string | null;
    snippet?: string | null;
    searching: boolean;
    rootLabel: string;
    time: string;
    timeLabel: string;
    // Who changed it last, in a project
    by?: string | null;
    dragging: boolean;
    // Its place, in a folder shown in its own order
    place?: number | null;
    // Where something dragged onto it would go
    dropSide?: 'before' | 'after' | null;
    // Its page fetched ahead as it is pointed at: what else that page needs
    ahead?: () => unknown;
}>();

// Fetched ahead, a page is only as old as the pause before the click
const AHEAD_FOR = '10s';

defineEmits<{ rename: []; move: []; remove: [] }>();

// Right-clicked, its menu opens there (ItemActions)
const actions = useTemplateRef<InstanceType<typeof ItemActions>>('actions');
</script>

<template>
    <div
        class="group bg-card relative transition-all"
        @contextmenu="actions?.openAt($event)"
        :class="[
            layout === 'grid'
                ? 'hover:border-primary/40 flex flex-col rounded-xl border hover:shadow-sm'
                : 'hover:bg-muted/50 flex items-center',
            { 'opacity-50': dragging },
        ]"
    >
        <!-- Where what is dragged will go -->
        <span
            v-if="dropSide"
            class="bg-primary pointer-events-none absolute z-10 rounded-full"
            :class="
                layout === 'grid'
                    ? [
                          'inset-y-2 w-1',
                          dropSide === 'before' ? '-left-2' : '-right-2',
                      ]
                    : [
                          'inset-x-2 h-0.5',
                          dropSide === 'before' ? '-top-px' : '-bottom-px',
                      ]
            "
            data-test="order-drop"
            aria-hidden="true"
        />
        <Link
            :href="href"
            :prefetch="!!ahead"
            :cache-for="AHEAD_FOR"
            class="flex min-w-0 flex-1"
            :class="
                layout === 'grid'
                    ? 'flex-col gap-3 p-4'
                    : 'items-center gap-3 py-2.5 pl-4'
            "
            @prefetching="ahead?.()"
        >
            <img
                v-if="picture"
                :src="picture"
                alt=""
                class="bg-muted shrink-0 rounded-lg object-contain"
                :class="layout === 'grid' ? 'aspect-[4/3] w-full' : 'size-8'"
                loading="lazy"
            />
            <div
                v-else
                class="bg-muted text-muted-foreground group-hover:bg-primary/10 group-hover:text-primary flex shrink-0 items-center justify-center rounded-lg transition-colors"
                :class="layout === 'grid' ? 'size-10' : 'size-8'"
            >
                <component
                    :is="icon"
                    :class="layout === 'grid' ? 'size-5' : 'size-4'"
                />
            </div>

            <span class="flex min-w-0 flex-1 flex-col gap-0.5">
                <span class="flex min-w-0 items-baseline gap-1.5">
                    <span
                        v-if="place"
                        class="text-muted-foreground shrink-0 text-sm tabular-nums"
                        data-test="order-place"
                        >{{ place }}.</span
                    >
                    <Highlight
                        :text="title || 'Untitled'"
                        :query="query"
                        class="truncate font-medium"
                        :class="{ 'text-muted-foreground': !title }"
                    />
                </span>
                <span
                    v-if="searching"
                    class="text-muted-foreground truncate text-xs"
                >
                    <Folder class="mr-1 inline size-3 align-[-2px]" />{{
                        path ?? rootLabel
                    }}
                </span>
                <Highlight
                    v-if="snippet"
                    :text="snippet"
                    :query="query"
                    class="text-muted-foreground line-clamp-2 text-sm"
                />
                <span
                    class="text-muted-foreground flex items-center gap-1.5 text-xs"
                    :class="{ 'mt-auto pt-1': layout === 'grid' }"
                >
                    <slot />
                    <span v-if="$slots.default" aria-hidden="true">·</span>
                    <Tip :text="timeLabel">
                        <time :datetime="time">
                            {{ formatRelativeTime(time) }}
                        </time>
                    </Tip>
                    <template v-if="by">
                        <span aria-hidden="true">·</span>
                        <span class="truncate" data-test="edited-by">{{
                            by
                        }}</span>
                    </template>
                </span>
            </span>
        </Link>

        <ItemActions
            ref="actions"
            :href="href"
            :class="layout === 'grid' ? 'absolute top-3 right-3' : 'mx-2'"
            label="Actions"
            @rename="$emit('rename')"
            @move="$emit('move')"
            @remove="$emit('remove')"
        >
            <template v-if="$slots.actions" #default>
                <slot name="actions" />
            </template>
        </ItemActions>
    </div>
</template>
