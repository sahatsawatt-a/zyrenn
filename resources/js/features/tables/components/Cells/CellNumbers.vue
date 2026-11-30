<script setup lang="ts">
import { toast } from 'vue-sonner';
import { refusal } from '@/features/tables/lib/limits';
import { Star } from '@lucide/vue';
import { nextTick, ref } from 'vue';
import {
    CELL_INPUT,
    fixedText,
    formatCurrency,
    useCellCell,
} from '@/features/tables/composables/useCellCell';
import type { ColumnMeta } from '@/types';

// Numbers of every kind. A plain number is typed straight in; money and a
// percentage show themselves dressed up, and turn back into a number to edit.
const props = defineProps<{
    column: ColumnMeta;
    modelValue?: number | string | null;
}>();

const emit = defineEmits<{
    (e: 'update:modelValue', value: number | null): void;
}>();

const cell = useCellCell();
const editing = ref(false);
const input = ref<HTMLInputElement | null>(null);

const hasValue = () =>
    props.modelValue !== null &&
    props.modelValue !== undefined &&
    props.modelValue !== '';

const startEdit = async () => {
    editing.value = true;
    await nextTick();
    input.value?.focus();
    input.value?.select();
};

/**
 * What was typed, as a number: thousands' commas, a currency sign or a
 * percent sign left out. Anything that is not a number puts the cell back
 * as it was.
 */
const save = (event: Event) => {
    const box = event.target as HTMLInputElement;
    const typed = box.value.replace(/[,\s%]/g, '').replace(/^[^\d.-]+/, '');
    const value = typed === '' ? null : Number(typed);

    if (value !== null && !Number.isFinite(value)) {
        box.value = String(props.modelValue ?? '');

        return;
    }

    // Outside the column's allowed values: said, and the cell keeps its own
    const refused = refusal(props.column, value);

    if (refused) {
        toast.error(refused);
        box.value = String(props.modelValue ?? '');

        return;
    }

    emit(
        'update:modelValue',
        value !== null && props.column.type === 'integer'
            ? Math.round(value)
            : value,
    );
    // Refused as another row's in a unique column: the box shows the cell's own again
    void nextTick(() => {
        box.value = String(props.modelValue ?? '');
    });
};

const rate = (star: number) =>
    emit('update:modelValue', Number(props.modelValue) === star ? null : star);

const percent = () => Math.min(100, Math.max(0, Number(props.modelValue) || 0));

// To the column's decimal places when it has them; otherwise as it was typed
const shown = () =>
    props.column.decimals != null && Number.isFinite(Number(props.modelValue))
        ? fixedText(Number(props.modelValue), props.column.decimals)
        : String(props.modelValue);
</script>

<template>
    <input
        v-if="
            column.type === 'integer' ||
            (column.type === 'numeric' && column.decimals == null)
        "
        type="text"
        :inputmode="column.type === 'integer' ? 'numeric' : 'decimal'"
        autocomplete="off"
        :value="modelValue ?? ''"
        :class="[CELL_INPUT, 'text-right tabular-nums']"
        @change="save"
    />

    <div
        v-else-if="column.type === 'rating'"
        class="flex h-full items-center gap-0.5 px-2"
        @mouseleave="cell.hoverRating.value = null"
    >
        <button
            v-for="star in column.maxRating || 5"
            :key="star"
            type="button"
            class="transition-transform hover:scale-110"
            :title="`${star} of ${column.maxRating || 5}`"
            @mouseenter="cell.hoverRating.value = star"
            @click="rate(star)"
        >
            <Star
                class="size-3.5"
                :class="
                    star <= (cell.hoverRating.value ?? Number(modelValue) ?? 0)
                        ? 'fill-amber-400 text-amber-400'
                        : 'text-muted-foreground/30'
                "
            />
        </button>
    </div>

    <!-- Money, percentages and numbers to so many places: shown dressed up until clicked -->
    <div v-else class="flex h-full w-full items-center">
        <div
            v-if="!editing"
            class="flex h-full w-full cursor-text items-center gap-2 px-2"
            :class="column.type === 'percent' ? '' : 'justify-end'"
            data-test="cell-number-shown"
            @click="startEdit"
        >
            <template v-if="column.type === 'percent'">
                <div
                    class="bg-muted h-1.5 max-w-16 flex-1 overflow-hidden rounded-full"
                >
                    <div
                        class="bg-primary h-full rounded-full"
                        :style="{ width: `${percent()}%` }"
                    />
                </div>
                <span v-if="hasValue()" class="text-sm tabular-nums">
                    {{ shown() }}%
                </span>
            </template>
            <span
                v-else-if="hasValue() && column.type === 'numeric'"
                class="text-sm tabular-nums"
            >
                {{ shown() }}
            </span>
            <span v-else-if="hasValue()" class="text-sm tabular-nums">
                {{
                    formatCurrency(
                        Number(modelValue),
                        column.currencySymbol || '$',
                        column.decimals,
                    )
                }}
            </span>
        </div>
        <template v-else>
            <span
                v-if="column.type === 'currency'"
                class="text-muted-foreground pl-2 text-sm"
            >
                {{ column.currencySymbol || '$' }}
            </span>
            <input
                ref="input"
                type="text"
                inputmode="decimal"
                autocomplete="off"
                :value="modelValue ?? ''"
                :class="[CELL_INPUT, 'text-right tabular-nums']"
                @change="save"
                @blur="editing = false"
                @keydown.enter="($event.target as HTMLInputElement).blur()"
            />
            <span
                v-if="column.type === 'percent'"
                class="text-muted-foreground pr-2 text-sm"
            >
                %
            </span>
        </template>
    </div>
</template>
