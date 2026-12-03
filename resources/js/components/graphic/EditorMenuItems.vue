<script setup lang="ts">
import { ChevronRight } from '@lucide/vue';
import {
    MenubarItem,
    MenubarPortal,
    MenubarSeparator,
    MenubarSub,
    MenubarSubContent,
    MenubarSubTrigger,
} from 'reka-ui';
import type { EditorMenuItem } from './menus';

// What is in one of an editor's menus, and in the menus inside it.

defineProps<{ items: EditorMenuItem[] }>();

const ROW =
    'focus:bg-accent focus:text-accent-foreground data-[state=open]:bg-accent flex cursor-default items-center gap-6 rounded-sm px-2 py-1.5 text-[13px] outline-hidden select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-45';
</script>

<template>
    <template v-for="(item, n) in items" :key="n">
        <MenubarSeparator
            v-if="item === '-'"
            class="bg-border -mx-1 my-1 h-px"
        />
        <MenubarSub v-else-if="item.items">
            <MenubarSubTrigger :class="ROW" :disabled="item.off">
                {{ item.label }}
                <ChevronRight class="text-muted-foreground ml-auto size-3.5" />
            </MenubarSubTrigger>
            <MenubarPortal>
                <MenubarSubContent
                    :side-offset="4"
                    class="bg-popover text-popover-foreground z-50 max-h-[70dvh] min-w-44 overflow-y-auto rounded-md border p-1 shadow-lg"
                >
                    <EditorMenuItems :items="item.items" />
                </MenubarSubContent>
            </MenubarPortal>
        </MenubarSub>
        <MenubarItem
            v-else
            :class="ROW"
            :disabled="item.off"
            :data-test="item.test"
            @select="item.run?.()"
        >
            {{ item.label }}
            <span
                v-if="item.keys"
                class="text-muted-foreground ml-auto text-xs"
                >{{ item.keys }}</span
            >
        </MenubarItem>
    </template>
</template>
