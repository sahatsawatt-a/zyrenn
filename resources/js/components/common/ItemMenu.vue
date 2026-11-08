<script setup lang="ts">
import { ref } from 'vue';
import RightClickMenu from '@/components/common/RightClickMenu.vue';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

// A "…" menu whose items also open where its thing is right-clicked
// (RightClickMenu): written once, offered both ways. The thing calls openAt
// with its contextmenu event.
withDefaults(
    defineProps<{
        align?: 'start' | 'center' | 'end';
        contentClass?: string;
    }>(),
    { align: 'end', contentClass: undefined },
);

const menu = ref<InstanceType<typeof RightClickMenu> | null>(null);

defineExpose({ openAt: (event: MouseEvent) => menu.value?.openAt(event) });
</script>

<template>
    <DropdownMenu>
        <DropdownMenuTrigger as-child>
            <slot name="trigger" />
        </DropdownMenuTrigger>
        <DropdownMenuContent :align="align" :class="contentClass">
            <slot />
        </DropdownMenuContent>
    </DropdownMenu>
    <RightClickMenu ref="menu">
        <slot />
    </RightClickMenu>
</template>
