<script setup lang="ts">
import {
    Brush,
    Eye,
    EyeOff,
    Image as ImageIcon,
    Lock,
    LockOpen,
    Shapes,
    SlidersHorizontal,
    Type,
} from '@lucide/vue';
import { ref } from 'vue';
import Tip from '@/components/common/Tip.vue';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { Layer, Layers } from '@/lib/graphic/layers';
import { useLayerItems } from './useLayerItems';

// The layers over a photo, top first as other editors list them: chosen,
// shown or hidden, locked, renamed. The photo itself is the last row,
// developed by its own tools.

const props = withDefaults(
    defineProps<{
        size: Layers['size'];
        /** What the picture under the layers is called: the photo, a page's background. */
        baseName?: string;
        /** It can be developed by the photo editor's tools. */
        developable?: boolean;
    }>(),
    { baseName: 'Photo', developable: true },
);
const items = defineModel<Layer[]>('items', { required: true });
const chosen = defineModel<string | null>('chosen', { default: null });
const emit = defineEmits<{
    /** A change has come to rest, for undo. */
    settle: [];
    /** A row clicked, the photo's own (none) too, even one already chosen. */
    choose: [id: string | null];
    /** To the tools that develop the photo itself. */
    develop: [];
}>();

const { listed, change } = useLayerItems({
    items,
    chosen,
    size: () => props.size,
    settle: () => emit('settle'),
});

const choose = (id: string | null) => {
    chosen.value = id;
    emit('choose', id);
};

const renaming = ref<string | null>(null);
const rename = (id: string, name: string) => {
    renaming.value = null;
    change(id, { name: name.trim() || 'Layer' });
};

const iconOf = (each: Layer) =>
    each.kind === 'text'
        ? Type
        : each.kind === 'shape'
          ? Shapes
          : each.kind === 'paint'
            ? Brush
            : ImageIcon;
</script>

<template>
    <ul class="divide-y rounded-md border" data-test="layer-list">
        <li
            v-for="each in listed"
            :key="each.id"
            class="flex items-center gap-1.5 px-1.5 py-1"
            :class="chosen === each.id && 'bg-primary/10'"
            :data-test="`layer-${each.id}`"
            :data-layer-name="each.name"
        >
            <Tip :text="each.hidden ? 'Show it' : 'Hide it'">
                <button
                    type="button"
                    class="text-muted-foreground hover:text-foreground rounded p-1"
                    :aria-label="
                        each.hidden ? `Show ${each.name}` : `Hide ${each.name}`
                    "
                    data-test="layer-eye"
                    @click="change(each.id, { hidden: !each.hidden })"
                >
                    <EyeOff v-if="each.hidden" class="size-3.5" />
                    <Eye v-else class="size-3.5" />
                </button>
            </Tip>
            <component
                :is="iconOf(each)"
                class="text-muted-foreground size-3.5 shrink-0"
            />
            <Input
                v-if="renaming === each.id"
                :model-value="each.name"
                class="h-7 flex-1 text-xs"
                autofocus
                data-test="layer-name"
                @keydown.enter="
                    rename(each.id, ($event.target as HTMLInputElement).value)
                "
                @blur="
                    rename(each.id, ($event.target as HTMLInputElement).value)
                "
            />
            <button
                v-else
                type="button"
                class="min-w-0 flex-1 truncate py-1 text-left text-xs"
                :class="each.hidden && 'text-muted-foreground'"
                :title="`${each.name} (double-click to rename)`"
                data-test="layer-choose"
                @click="choose(each.id)"
                @dblclick="renaming = each.id"
            >
                {{ each.name || 'Layer' }}
            </button>
            <Tip
                :text="
                    each.locked
                        ? 'Locked: not moved on the photo'
                        : 'Lock it in place'
                "
            >
                <button
                    type="button"
                    class="hover:text-foreground rounded p-1"
                    :class="
                        each.locked
                            ? 'text-foreground'
                            : 'text-muted-foreground'
                    "
                    :aria-label="
                        each.locked
                            ? `Unlock ${each.name}`
                            : `Lock ${each.name}`
                    "
                    data-test="layer-lock"
                    @click="change(each.id, { locked: !each.locked })"
                >
                    <Lock v-if="each.locked" class="size-3.5" />
                    <LockOpen v-else class="size-3.5" />
                </button>
            </Tip>
        </li>
        <li
            class="flex items-center gap-1.5 px-1.5 py-1"
            :class="chosen === null && 'bg-primary/10'"
        >
            <span class="w-[1.375rem]" />
            <ImageIcon class="text-muted-foreground size-3.5" />
            <!-- Chosen, what is done to part of it is done to the photo itself -->
            <button
                type="button"
                class="min-w-0 flex-1 truncate py-1 text-left text-xs"
                data-test="layer-photo"
                @click="choose(null)"
            >
                {{ baseName }}
            </button>
            <Button
                v-if="developable"
                variant="ghost"
                size="sm"
                class="h-7 text-xs"
                data-test="layer-develop"
                @click="emit('develop')"
            >
                <SlidersHorizontal class="size-3.5" /> Develop
            </Button>
        </li>
    </ul>
</template>
