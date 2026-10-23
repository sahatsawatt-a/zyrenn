<script setup lang="ts">
import { Box, LoaderCircle, Search } from '@lucide/vue';
import { useDebounceFn } from '@vueuse/core';
import { ref, watch } from 'vue';
import { toast } from 'vue-sonner';
import Tip from '@/components/common/Tip.vue';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import type { DesignChoice } from '../lib/designs';
import { listDesigns } from '../lib/designs';

// One of the space's designs to show somewhere -- a note -- or to use whole
// in another, chosen from its pictures, newest first, found by its title.
const props = defineProps<{
    heading?: string;
    about?: string;
    /** A design not to offer: the one it would go in. */
    leaveOut?: string;
}>();
const open = defineModel<boolean>('open', { required: true });
const emit = defineEmits<{ pick: [design: DesignChoice] }>();

const designs = ref<DesignChoice[]>([]);
const loading = ref(false);
const query = ref('');

const load = async () => {
    loading.value = true;

    try {
        designs.value = (await listDesigns(query.value.trim())).filter(
            (design) => design.ref_id !== props.leaveOut,
        );
    } catch (error) {
        toast.error((error as Error).message);
    } finally {
        loading.value = false;
    }
};

const later = useDebounceFn(load, 250);
watch(query, () => void later());
watch(open, (now) => now && void load(), { immediate: true });

const choose = (design: DesignChoice) => {
    emit('pick', design);
    open.value = false;
};
</script>

<template>
    <Dialog v-model:open="open">
        <DialogContent class="sm:max-w-xl" data-test="design-picker">
            <DialogHeader>
                <DialogTitle>{{ heading ?? 'Show a design' }}</DialogTitle>
                <DialogDescription>
                    {{
                        about ??
                        'It is built here as it is now: change the design and this changes too.'
                    }}
                </DialogDescription>
            </DialogHeader>
            <div class="relative">
                <Search
                    class="text-muted-foreground absolute top-1/2 left-2.5 size-4 -translate-y-1/2"
                />
                <Input
                    v-model="query"
                    class="pl-8"
                    placeholder="Search your designs"
                />
            </div>
            <div
                class="grid max-h-[50vh] grid-cols-2 gap-2 overflow-auto sm:grid-cols-3"
            >
                <Tip
                    v-for="design in designs"
                    :key="design.ref_id"
                    :text="design.title"
                >
                    <button
                        type="button"
                        class="bg-muted hover:ring-primary flex flex-col overflow-hidden rounded-md text-left ring-2 ring-transparent"
                        :aria-label="design.title"
                        @click="choose(design)"
                    >
                        <img
                            v-if="design.preview"
                            :src="design.preview"
                            alt=""
                            class="aspect-[4/3] w-full object-contain"
                        />
                        <span
                            v-else
                            class="text-muted-foreground flex aspect-[4/3] items-center justify-center"
                        >
                            <Box class="size-7" />
                        </span>
                        <span class="truncate px-2 py-1 text-xs">{{
                            design.title || 'Untitled design'
                        }}</span>
                    </button>
                </Tip>
            </div>
            <p
                v-if="loading && !designs.length"
                class="text-muted-foreground flex items-center gap-2 text-sm"
            >
                <LoaderCircle class="size-4 animate-spin" /> Looking…
            </p>
            <p
                v-else-if="!designs.length"
                class="text-muted-foreground text-sm"
            >
                {{
                    query
                        ? 'No design matches.'
                        : 'No designs yet: make one in Designs.'
                }}
            </p>
        </DialogContent>
    </Dialog>
</template>
