<script setup lang="ts">
import { Bot, Search } from '@lucide/vue';
import { computed, ref } from 'vue';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { GROUPS, LIBRARY, findParts } from '../system/library';
import type { LibraryPart, Size } from '../system/library';

// The system's parts to put in a design (#150): by group, found by a word.
// A part sized by the user is placed at a size picked; a part that moves
// comes as its kit, ready for the Robot view.
const open = defineModel<boolean>('open', { required: true });
const emit = defineEmits<{ pick: [part: LibraryPart, size?: Size] }>();

const query = ref('');
const group = ref<string | null>(null);

const found = computed(() =>
    findParts(query.value).filter(
        (part) => !group.value || part.group === group.value,
    ),
);
const groups = computed(() =>
    GROUPS.map((name) => ({
        name,
        count: LIBRARY.filter((part) => part.group === name).length,
    })).filter((each) => each.count),
);
const shown = computed(() =>
    GROUPS.map((name) => ({
        name,
        parts: found.value.filter((part) => part.group === name),
    })).filter((each) => each.parts.length),
);

const choose = (part: LibraryPart, size?: Size) => {
    emit('pick', part, size ?? part.sizes[0]);
    open.value = false;
};
</script>

<template>
    <Dialog v-model:open="open">
        <DialogContent
            class="flex max-h-[90svh] flex-col sm:max-w-2xl"
            data-test="parts-library"
        >
            <DialogHeader>
                <DialogTitle>Parts</DialogTitle>
                <DialogDescription>
                    Real parts at their real sizes. Nuts and bolts at the size
                    you pick; a servo or a motor comes with what it turns and a
                    joint, ready for Robot.
                </DialogDescription>
            </DialogHeader>
            <div class="relative">
                <Search
                    class="text-muted-foreground absolute top-1/2 left-2.5 size-4 -translate-y-1/2"
                />
                <Input
                    v-model="query"
                    class="pl-8"
                    placeholder="Search parts: servo, M3, bearing…"
                    aria-label="Search parts"
                    data-test="parts-library-search"
                />
            </div>
            <div class="flex flex-wrap gap-1" role="group" aria-label="Groups">
                <button
                    type="button"
                    class="rounded-full border px-2.5 py-1 text-xs"
                    :class="
                        group === null
                            ? 'bg-primary text-primary-foreground border-transparent'
                            : ''
                    "
                    :aria-pressed="group === null"
                    @click="group = null"
                >
                    All
                </button>
                <button
                    v-for="each in groups"
                    :key="each.name"
                    type="button"
                    class="rounded-full border px-2.5 py-1 text-xs"
                    :class="
                        group === each.name
                            ? 'bg-primary text-primary-foreground border-transparent'
                            : ''
                    "
                    :aria-pressed="group === each.name"
                    @click="group = group === each.name ? null : each.name"
                >
                    {{ each.name }}
                </button>
            </div>
            <div class="-mx-1 min-h-0 flex-1 space-y-4 overflow-y-auto px-1">
                <section
                    v-for="section in shown"
                    :key="section.name"
                    class="space-y-1.5"
                >
                    <h3 class="text-muted-foreground text-xs font-medium">
                        {{ section.name }}
                    </h3>
                    <ul class="divide-y rounded-md border">
                        <li
                            v-for="part in section.parts"
                            :key="part.ref"
                            class="space-y-1.5 p-2"
                            :data-test="`parts-library-${part.name}`"
                        >
                            <button
                                type="button"
                                class="hover:text-primary flex w-full items-start gap-2 text-left"
                                :aria-label="`Add ${part.title}`"
                                @click="choose(part)"
                            >
                                <span class="min-w-0 flex-1">
                                    <span class="block text-sm font-medium">{{
                                        part.title
                                    }}</span>
                                    <span
                                        class="text-muted-foreground line-clamp-2 block text-xs"
                                        >{{ part.use || part.about }}</span
                                    >
                                </span>
                                <span
                                    v-if="part.kit"
                                    class="bg-muted text-muted-foreground flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px]"
                                >
                                    <Bot class="size-3" /> Robot-ready
                                </span>
                            </button>
                            <div
                                v-if="part.sizes.length > 1"
                                class="flex flex-wrap gap-1"
                            >
                                <button
                                    v-for="size in part.sizes"
                                    :key="size.label"
                                    type="button"
                                    class="hover:bg-accent min-h-8 rounded border px-2 text-xs tabular-nums"
                                    :aria-label="`Add ${part.title}, ${size.label}`"
                                    @click="choose(part, size)"
                                >
                                    {{ size.label }}
                                </button>
                            </div>
                        </li>
                    </ul>
                </section>
                <p v-if="!shown.length" class="text-muted-foreground text-sm">
                    No part matches.
                </p>
            </div>
        </DialogContent>
    </Dialog>
</template>
