<script setup lang="ts">
import {
    MenubarContent,
    MenubarMenu,
    MenubarPortal,
    MenubarRoot,
    MenubarTrigger,
} from 'reka-ui';
import EditorMenuItems from './EditorMenuItems.vue';
import type { EditorMenu } from './menus';

// An editor's menus along its top, as other editors have them: one open,
// the next opens as the pointer comes to it.

defineProps<{ menus: EditorMenu[] }>();
</script>

<template>
    <MenubarRoot class="flex items-center" aria-label="Menus">
        <MenubarMenu
            v-for="menu in menus"
            :key="menu.label"
            :value="menu.label"
        >
            <MenubarTrigger
                class="hover:bg-accent data-[state=open]:bg-accent focus-visible:ring-ring rounded px-2 py-1 text-[13px] outline-hidden select-none focus-visible:ring-2"
                :data-test="`menu-${menu.label.toLowerCase()}`"
            >
                {{ menu.label }}
            </MenubarTrigger>
            <MenubarPortal>
                <MenubarContent
                    align="start"
                    :side-offset="4"
                    class="bg-popover text-popover-foreground z-50 min-w-60 rounded-md border p-1 shadow-lg"
                >
                    <EditorMenuItems :items="menu.items" />
                </MenubarContent>
            </MenubarPortal>
        </MenubarMenu>
    </MenubarRoot>
</template>
