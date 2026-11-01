<script setup lang="ts" generic="T extends { ref_id: string }">
import { LoaderCircle, Search } from '@lucide/vue';
import { useDebounceFn } from '@vueuse/core';
import { ref, watch } from 'vue';
import type { Component, Ref } from 'vue';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';

// A dialog listing what matches the name typed, to pick one of: asked for
// afresh each time it opens, and a moment after each keystroke. A Drive file
// to send (DriveFileDialog) and the same person's other chat (SameAsDialog)
// are chosen in it; each row is the slot's to draw.

defineOptions({ inheritAttrs: false });

const open = defineModel<boolean>('open', { required: true });

const props = defineProps<{
    title: string;
    /** What matches the name typed ('' for everything). */
    find: (query: string) => Promise<T[]>;
    /** Said when it could not be asked for. */
    failed: string;
    /** Said, under the icon, when nothing matches -- or nothing is there yet. */
    empty: { icon: Component; noMatch: string; none: string };
    /** The list's height, a Tailwind class. */
    height: string;
    searchTest?: string;
}>();

defineSlots<{
    description(): unknown;
    default(props: { item: T }): unknown;
}>();

const found = ref([]) as Ref<T[]>;
const loading = ref(false);
const loadFailed = ref(false);
const query = ref('');

async function load() {
    loading.value = true;
    loadFailed.value = false;

    try {
        found.value = await props.find(query.value.trim());
    } catch {
        loadFailed.value = true;
    } finally {
        loading.value = false;
    }
}

const later = useDebounceFn(load, 250);
watch(query, () => void later());

// Fresh each time it opens
watch(open, (isOpen) => {
    if (isOpen) {
        query.value = '';
        found.value = [];
        void load();
    }
});
</script>

<template>
    <Dialog v-model:open="open">
        <DialogContent class="sm:max-w-lg" v-bind="$attrs">
            <DialogHeader>
                <DialogTitle>{{ title }}</DialogTitle>
                <DialogDescription
                    ><slot name="description"
                /></DialogDescription>
            </DialogHeader>

            <div class="relative">
                <Search
                    class="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
                />
                <Input
                    v-model="query"
                    placeholder="Search by name"
                    class="pl-9"
                    :data-test="searchTest"
                />
            </div>

            <div :class="height" class="overflow-y-auto">
                <div
                    v-if="loading && !found.length"
                    class="flex h-full items-center justify-center"
                >
                    <LoaderCircle
                        class="text-muted-foreground size-6 animate-spin"
                    />
                </div>
                <p
                    v-else-if="loadFailed"
                    class="text-destructive flex h-full items-center justify-center text-sm"
                    role="alert"
                >
                    {{ failed }}
                </p>
                <div
                    v-else-if="!found.length"
                    class="text-muted-foreground flex h-full flex-col items-center justify-center gap-2 text-sm"
                >
                    <component :is="empty.icon" class="size-8" />
                    {{ query ? empty.noMatch : empty.none }}
                </div>
                <ul v-else class="grid gap-1">
                    <li v-for="item in found" :key="item.ref_id">
                        <slot :item="item" />
                    </li>
                </ul>
            </div>
        </DialogContent>
    </Dialog>
</template>
