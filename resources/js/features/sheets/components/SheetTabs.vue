<script setup lang="ts">
import { ChevronDown, Pencil, Plus, Trash2 } from '@lucide/vue';
import Tip from '@/components/common/Tip.vue';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { SheetAbout } from '../lib/types';

// A spreadsheet's sheets as tabs under its grid, as Excel has them: the one
// shown picked out; where it may be changed, a sheet added, and the one
// shown renamed or deleted from its own small menu. Hidden sheets aren't
// listed.
defineProps<{
    sheets: SheetAbout[];
    index: number;
    editable: boolean;
}>();

const emit = defineEmits<{
    show: [index: number];
    add: [];
    rename: [index: number];
    remove: [index: number];
}>();
</script>

<template>
    <div
        class="bg-muted/40 flex shrink-0 items-stretch gap-0.5 overflow-x-auto border-t px-1 py-1"
        data-test="sheet-tabs"
    >
        <Tip v-if="editable" text="Add a sheet">
            <button
                type="button"
                class="hover:bg-accent text-muted-foreground flex shrink-0 items-center rounded px-2"
                aria-label="Add a sheet"
                data-test="sheet-add"
                @click="emit('add')"
            >
                <Plus class="size-4" />
            </button>
        </Tip>
        <template v-for="(sheet, n) in sheets" :key="`${n}:${sheet.name}`">
            <div
                v-if="!sheet.hidden"
                class="flex shrink-0 items-center rounded text-sm"
                :class="
                    n === index
                        ? 'bg-background text-foreground font-medium shadow-sm'
                        : 'text-muted-foreground hover:bg-accent'
                "
            >
                <button
                    type="button"
                    class="max-w-48 truncate px-3 py-1"
                    :data-test="`sheet-tab-${n}`"
                    :aria-current="n === index ? 'page' : undefined"
                    @click="emit('show', n)"
                >
                    {{ sheet.name }}
                </button>
                <DropdownMenu v-if="editable && n === index">
                    <DropdownMenuTrigger as-child>
                        <button
                            type="button"
                            class="hover:bg-accent -ml-2 rounded px-1 py-1"
                            :aria-label="`More for “${sheet.name}”`"
                            data-test="sheet-tab-menu"
                        >
                            <ChevronDown class="size-3.5" />
                        </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start">
                        <DropdownMenuItem
                            data-test="sheet-rename"
                            @select="emit('rename', n)"
                        >
                            <Pencil /> Rename
                        </DropdownMenuItem>
                        <DropdownMenuItem
                            v-if="sheets.length > 1"
                            data-test="sheet-delete"
                            @select="emit('remove', n)"
                        >
                            <Trash2 /> Delete
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
            </div>
        </template>
    </div>
</template>
