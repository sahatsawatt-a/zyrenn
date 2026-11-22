<script setup lang="ts">
import { ArrowLeft, Plug } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import Tip from '@/components/common/Tip.vue';
import { iconOf, toneOf } from '@/features/workflow/steps';
import type { NodeType } from '@/features/workflow/types';

// The services the step palette shows, ticked in a list: the rest leave its
// groups and its searches, until a search asks for them. All, none, or those
// the owner has a connection for, in one go. The palette's search box narrows
// the list while it is open.

defineProps<{
    rows: {
        key: string;
        title: string;
        count: number;
        looks: NodeType;
        on: boolean;
        connected: boolean;
    }[];
    // Every service, before the search narrowed them
    total: number;
    shownCount: number;
    // Some service has a connection of the owner's
    anyConnected: boolean;
    asked: string;
    compact?: boolean;
}>();

const emit = defineEmits<{
    set: [key: string, on: boolean];
    pick: [which: 'all' | 'none' | 'connected'];
    back: [];
}>();
</script>

<template>
    <section data-service-chooser>
        <div class="mb-1 flex items-center gap-1">
            <Tip text="All the groups">
                <Button
                    size="icon-sm"
                    variant="ghost"
                    class="size-7"
                    aria-label="All the groups"
                    data-palette-back
                    @click="emit('back')"
                >
                    <ArrowLeft />
                </Button>
            </Tip>
            <h3 class="min-w-0 flex-1 truncate text-sm font-medium">
                Choose services
            </h3>
            <span
                class="text-muted-foreground text-xs tabular-nums"
                data-services-count
                >{{ shownCount }}/{{ total }}</span
            >
        </div>
        <p class="text-muted-foreground mb-2 px-1 text-xs">
            Only the ticked ones are listed. A search still finds the rest.
        </p>

        <div class="mb-2 flex flex-wrap gap-1 px-1">
            <Button
                size="sm"
                variant="outline"
                class="h-6 px-2 text-xs"
                data-services-pick="all"
                @click="emit('pick', 'all')"
                >All</Button
            >
            <Button
                size="sm"
                variant="outline"
                class="h-6 px-2 text-xs"
                data-services-pick="none"
                @click="emit('pick', 'none')"
                >None</Button
            >
            <Tip
                v-if="anyConnected"
                text="Only those you have a connection for"
            >
                <Button
                    size="sm"
                    variant="outline"
                    class="h-6 px-2 text-xs"
                    data-services-pick="connected"
                    @click="emit('pick', 'connected')"
                >
                    <Plug class="size-3" />
                    Connected
                </Button>
            </Tip>
        </div>

        <label
            v-for="one in rows"
            :key="one.key"
            class="hover:bg-muted/60 flex w-full cursor-pointer items-center gap-2 rounded-md px-1.5 transition-colors"
            :class="compact ? 'py-2' : 'py-1'"
            :data-service="one.key"
        >
            <Checkbox
                :model-value="one.on"
                :aria-label="one.title"
                @update:model-value="emit('set', one.key, $event === true)"
            />
            <span
                class="flex size-6 shrink-0 items-center justify-center rounded-md"
                :class="toneOf(one.looks).tile"
            >
                <component :is="iconOf(one.looks)" class="size-3.5" />
            </span>
            <span class="min-w-0 flex-1 truncate text-sm">{{ one.title }}</span>
            <Tip v-if="one.connected" text="You have a connection for it">
                <Plug
                    class="size-3 shrink-0 text-emerald-600 dark:text-emerald-400"
                    aria-label="Connected"
                />
            </Tip>
            <span class="text-muted-foreground text-xs tabular-nums">{{
                one.count
            }}</span>
        </label>
        <p v-if="!rows.length" class="text-muted-foreground px-1 text-sm">
            No service is called “{{ asked }}”.
        </p>
    </section>
</template>
