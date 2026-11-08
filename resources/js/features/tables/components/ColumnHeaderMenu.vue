<script setup lang="ts">
import {
    ArrowDown,
    ArrowUp,
    ChevronDown,
    Copy,
    EyeOff,
    Pencil,
    Trash2,
} from '@lucide/vue';
import {
    DropdownMenuItem,
    DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import type { ColumnMeta } from '@/types';
import { ref } from 'vue';
import ItemMenu from '@/components/common/ItemMenu.vue';

// The class a header gives this lands on the button, not the menu around it
defineOptions({ inheritAttrs: false });

const props = defineProps<{
    column: ColumnMeta;
    // Whether any columns are frozen
    frozen?: number;
}>();

const emit = defineEmits<{
    (e: 'edit', column: ColumnMeta): void;
    (e: 'sort', column: string, direction: 'asc' | 'desc'): void;
    (e: 'hide', column: string): void;
    (e: 'duplicate', column: string): void;
    (e: 'delete', column: string): void;
    (e: 'freeze', column: string): void;
    (e: 'unfreeze'): void;
}>();

// Its header right-clicked, the same menu opens there (ItemMenu)
const menu = ref<InstanceType<typeof ItemMenu> | null>(null);
defineExpose({ openAt: (event: MouseEvent) => menu.value?.openAt(event) });
</script>

<template>
    <ItemMenu ref="menu" align="end" content-class="w-48">
        <template #trigger>
            <button
                type="button"
                class="hover:bg-muted hover:text-foreground data-[state=open]:bg-muted hidden shrink-0 rounded p-0.5 group-hover:block focus-visible:block data-[state=open]:block"
                title="Field options"
                data-test="column-menu"
                v-bind="$attrs"
            >
                <ChevronDown class="size-3.5" />
            </button>
        </template>
        <DropdownMenuItem @select="emit('edit', props.column)">
            <Pencil /> Edit field
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem @select="emit('sort', props.column.name, 'asc')">
            <ArrowUp /> Sort ascending
        </DropdownMenuItem>
        <DropdownMenuItem @select="emit('sort', props.column.name, 'desc')">
            <ArrowDown /> Sort descending
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
            :disabled="props.column.isPrimary"
            @select="emit('hide', props.column.name)"
        >
            <EyeOff /> Hide field
        </DropdownMenuItem>
        <!-- The columns up to this one stay put while the rest scroll -->
        <DropdownMenuItem
            data-test="column-freeze"
            @select="emit('freeze', props.column.name)"
        >
            Freeze up to this column
        </DropdownMenuItem>
        <DropdownMenuItem
            v-if="frozen"
            data-test="column-unfreeze"
            @select="emit('unfreeze')"
        >
            Unfreeze columns
        </DropdownMenuItem>
        <DropdownMenuItem @select="emit('duplicate', props.column.name)">
            <Copy /> Duplicate field
        </DropdownMenuItem>
        <template v-if="!props.column.isPrimary">
            <DropdownMenuSeparator />
            <DropdownMenuItem
                variant="destructive"
                @select="emit('delete', props.column.name)"
            >
                <Trash2 /> Delete field
            </DropdownMenuItem>
        </template>
    </ItemMenu>
</template>
