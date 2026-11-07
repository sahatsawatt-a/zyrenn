<script setup lang="ts">
import { SlidersHorizontal } from '@lucide/vue';
import { computed } from 'vue';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from '@/components/ui/popover';
import { hiddenOn, sectionsOn, withShown } from '../sections';
import type { DashboardKind, Hidden, SectionKey } from '../sections';

// Which parts of the dashboard show, kept in this browser: one choice for
// one's own dashboard, one for every project's. Out of the way at the foot
// of the page until wanted.

const props = defineProps<{ kind: DashboardKind }>();
const kept = defineModel<Hidden>({ required: true });

const sections = computed(() => sectionsOn(props.kind));
const hidden = computed(() => hiddenOn(kept.value, props.kind));

const set = (key: SectionKey, shown: boolean) => {
    kept.value = withShown(kept.value, props.kind, key, shown);
};

const showAll = () => {
    kept.value = { ...kept.value, [props.kind]: [] };
};
</script>

<template>
    <Popover>
        <PopoverTrigger as-child>
            <Button
                variant="ghost"
                size="sm"
                class="text-muted-foreground h-7 px-2 text-xs"
                data-test="dashboard-sections"
            >
                <SlidersHorizontal class="size-3.5" />
                Choose what shows
                <span v-if="hidden.length" class="tabular-nums"
                    >· {{ hidden.length }} hidden</span
                >
            </Button>
        </PopoverTrigger>
        <PopoverContent align="end" class="w-64 p-2">
            <p class="text-muted-foreground px-2 pt-1 pb-2 text-xs">
                {{
                    kind === 'project'
                        ? 'On every project’s dashboard, in this browser'
                        : 'On your dashboard, in this browser'
                }}
            </p>
            <label
                v-for="section in sections"
                :key="section.key"
                class="hover:bg-muted flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-sm"
            >
                <Checkbox
                    :model-value="!hidden.includes(section.key)"
                    :data-test="`dashboard-section-${section.key}`"
                    @update:model-value="set(section.key, $event === true)"
                />
                {{ section.label }}
            </label>
            <Button
                v-if="hidden.length"
                variant="ghost"
                size="sm"
                class="mt-1 w-full"
                data-test="dashboard-sections-all"
                @click="showAll"
            >
                Show all
            </Button>
        </PopoverContent>
    </Popover>
</template>
