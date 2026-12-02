<script setup lang="ts">
import { Head, router } from '@inertiajs/vue3';
import { ref, watch } from 'vue';
import DesignEditor from '@/components/graphic/DesignEditor.vue';
import type { Brand, Graphic } from '@/lib/graphics';

// A graphic in the design editor, taking the whole page as the app's other
// editors do. Closing it goes back to the Media app's Graphics.

const props = defineProps<{
    graphic: Graphic;
    editable: boolean;
    back: string;
    project: { ref_id: string; name: string } | null;
    brand: Brand;
}>();

const open = ref(true);

watch(open, (now) => {
    if (!now) {
        router.visit(props.back);
    }
});
</script>

<template>
    <Head :title="graphic.name || 'Design'" />

    <!-- Under the app's header, and inside its margin above and below on a wide screen -->
    <div class="h-[calc(100dvh-4rem)] min-h-0 md:h-[calc(100dvh-5rem)]">
        <DesignEditor
            v-model:open="open"
            :graphic="graphic"
            :editable="editable"
            :project="project"
            :brand="brand"
        />
    </div>
</template>
