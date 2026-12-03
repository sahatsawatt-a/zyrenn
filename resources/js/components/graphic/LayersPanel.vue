<script setup lang="ts">
import { ref } from 'vue';
import type { Filter } from '@/lib/graphic/filters';
import type { Layer, Layers } from '@/lib/graphic/layers';
import LayerAdd from './LayerAdd.vue';
import LayerSettings from './LayerSettings.vue';
import LayerStack from './LayerStack.vue';

// The layers over a photo in one column: adding one, the list, and the
// chosen one's settings.

withDefaults(
    defineProps<{
        /** The size layers are placed in: the developed photo's. */
        size: Layers['size'];
        baseName?: string;
        developable?: boolean;
    }>(),
    { baseName: 'Photo', developable: true },
);
const items = defineModel<Layer[]>('items', { required: true });
const chosen = defineModel<string | null>('chosen', { default: null });
const photoFilters = defineModel<Filter[] | undefined>('photoFilters');
const emit = defineEmits<{ settle: []; develop: [] }>();

const adding = ref<InstanceType<typeof LayerAdd>>();
defineExpose({ upload: (file: File) => adding.value?.upload(file) });
</script>

<template>
    <div class="flex flex-col gap-4" data-test="layers-panel">
        <section>
            <LayerAdd
                ref="adding"
                v-model:items="items"
                v-model:chosen="chosen"
                :size="size"
                @settle="emit('settle')"
            />
        </section>
        <section>
            <h3 class="mb-1.5 text-xs font-medium">Layers</h3>
            <LayerStack
                v-model:items="items"
                v-model:chosen="chosen"
                :size="size"
                :base-name="baseName"
                :developable="developable"
                @settle="emit('settle')"
                @develop="emit('develop')"
            />
        </section>
        <LayerSettings
            v-model:items="items"
            v-model:chosen="chosen"
            v-model:photo-filters="photoFilters"
            :size="size"
            :base-name="baseName"
            @settle="emit('settle')"
        />
    </div>
</template>
