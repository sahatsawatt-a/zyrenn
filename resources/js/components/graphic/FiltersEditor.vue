<script setup lang="ts">
import { Eye, EyeOff, Plus, Trash2 } from '@lucide/vue';
import RangeField from '@/components/common/RangeField.vue';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import ColourChip from '@/features/boards/inspector/ColourChip.vue';
import { FILTERS, MOST_FILTERS, newFilter } from '@/lib/graphic/filters';
import type { Filter, FilterKind } from '@/lib/graphic/filters';

// The filters on a picture, a paint layer or the photo itself, in the order
// they are drawn: added from a list, each with its own settings, hidden for
// a moment or taken off. They change nothing kept: the picture is drawn
// with them each time, so any can be changed later.

defineProps<{
    /** What they are on, said in the heading. */
    on: string;
}>();
const filters = defineModel<Filter[] | undefined>('filters');
const emit = defineEmits<{ settle: [] }>();

const infoOf = (kind: FilterKind) =>
    FILTERS.find((each) => each.kind === kind)!;

const set = (list: Filter[], settle = true) => {
    filters.value = list.length ? list : undefined;

    if (settle) {
        emit('settle');
    }
};

const add = (kind: FilterKind) =>
    set([...(filters.value ?? []), newFilter(kind)]);

const change = (id: string, patch: Partial<Filter>, settle = true) =>
    set(
        (filters.value ?? []).map((each) =>
            each.id === id ? { ...each, ...patch } : each,
        ),
        settle,
    );

const remove = (id: string) =>
    set((filters.value ?? []).filter((each) => each.id !== id));
</script>

<template>
    <section class="flex flex-col gap-2" data-test="filters">
        <div class="flex items-center justify-between">
            <h4 class="text-xs font-medium">Filters on {{ on }}</h4>
            <DropdownMenu>
                <DropdownMenuTrigger as-child>
                    <Button
                        variant="ghost"
                        size="sm"
                        class="h-7 px-2 text-xs"
                        :disabled="(filters?.length ?? 0) >= MOST_FILTERS"
                        data-test="filter-add"
                    >
                        <Plus class="size-3.5" /> Add
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                    <DropdownMenuItem
                        v-for="each in FILTERS"
                        :key="each.kind"
                        :data-test="`filter-add-${each.kind}`"
                        @select="add(each.kind)"
                    >
                        {{ each.label }}
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
        </div>

        <p v-if="!filters?.length" class="text-muted-foreground text-xs">
            Blur, sharpen, noise, pixelate, emboss, a vignette or a duotone,
            changed or taken off whenever you like.
        </p>

        <div
            v-for="filter in filters"
            :key="filter.id"
            class="grid gap-1.5 rounded-md border p-2"
            :class="filter.hidden && 'opacity-60'"
            :data-test="`filter-${filter.kind}`"
        >
            <div class="flex items-center gap-1">
                <span class="flex-1 text-xs font-medium">{{
                    infoOf(filter.kind).label
                }}</span>
                <Button
                    variant="ghost"
                    size="icon-sm"
                    :aria-label="filter.hidden ? 'Show it' : 'Hide it'"
                    data-test="filter-eye"
                    @click="change(filter.id, { hidden: !filter.hidden })"
                >
                    <EyeOff v-if="filter.hidden" class="size-3.5" />
                    <Eye v-else class="size-3.5" />
                </Button>
                <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Take it off"
                    data-test="filter-remove"
                    @click="remove(filter.id)"
                >
                    <Trash2 class="size-3.5" />
                </Button>
            </div>
            <label v-if="infoOf(filter.kind).amount" class="grid gap-1 text-xs">
                <span class="text-muted-foreground">{{
                    infoOf(filter.kind).amount!.label
                }}</span>
                <RangeField
                    :model-value="filter.amount"
                    :label="infoOf(filter.kind).amount!.label"
                    :min="infoOf(filter.kind).amount!.min"
                    :max="infoOf(filter.kind).amount!.max"
                    :unit="infoOf(filter.kind).amount!.unit"
                    data-test="filter-amount"
                    @update:model-value="
                        change(filter.id, { amount: $event }, false)
                    "
                    @change="emit('settle')"
                />
            </label>
            <label v-if="infoOf(filter.kind).size" class="grid gap-1 text-xs">
                <span class="text-muted-foreground">{{
                    infoOf(filter.kind).size!.label
                }}</span>
                <RangeField
                    :model-value="filter.size"
                    :label="infoOf(filter.kind).size!.label"
                    :min="infoOf(filter.kind).size!.min"
                    :max="infoOf(filter.kind).size!.max"
                    :unit="infoOf(filter.kind).size!.unit"
                    data-test="filter-size"
                    @update:model-value="
                        change(filter.id, { size: $event }, false)
                    "
                    @change="emit('settle')"
                />
            </label>
            <label v-if="infoOf(filter.kind).angle" class="grid gap-1 text-xs">
                <span class="text-muted-foreground">Which way</span>
                <RangeField
                    :model-value="filter.angle"
                    label="Which way"
                    :min="0"
                    :max="180"
                    unit="°"
                    @update:model-value="
                        change(filter.id, { angle: $event }, false)
                    "
                    @change="emit('settle')"
                />
            </label>
            <div
                v-if="infoOf(filter.kind).colours"
                class="flex items-center gap-2 text-xs"
            >
                <span class="text-muted-foreground">Dark</span>
                <ColourChip
                    :colour="filter.dark"
                    label="What the dark becomes"
                    side="left"
                    @pick="change(filter.id, { dark: $event })"
                />
                <span class="text-muted-foreground ml-2">Light</span>
                <ColourChip
                    :colour="filter.light"
                    label="What the light becomes"
                    side="left"
                    @pick="change(filter.id, { light: $event })"
                />
            </div>
        </div>
    </section>
</template>
