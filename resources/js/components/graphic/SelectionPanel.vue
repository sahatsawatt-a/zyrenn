<script setup lang="ts">
import {
    Copy,
    EyeOff,
    PaintBucket,
    Scissors,
    SquareDashed,
    Undo2,
} from '@lucide/vue';
import { ref } from 'vue';
import RangeField from '@/components/common/RangeField.vue';
import Tip from '@/components/common/Tip.vue';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import ColourChip from '@/features/boards/inspector/ColourChip.vue';
import { COMBINES } from '@/lib/graphic/selection';
import type { useSelection } from './useSelection';

// What is chosen of the photo and what to do with it, above the layers: how
// a new shape is put with what was chosen, how alike the magic wand and a
// colour take pixels to be, choosing all, none or the rest, growing,
// shrinking and softening it -- and, once something is chosen, copying or
// cutting it to a layer of its own, hiding it, keeping only it, or filling
// it. Done to the chosen layer, or to the photo when none is chosen.

const props = defineProps<{
    selection: ReturnType<typeof useSelection>;
    /** The photo itself has part of it hidden. */
    photoMasked: boolean;
    /**
     * Only how the tool in hand works, side by side in the bar over the
     * picture; or only what is done with what is chosen. Both when left out.
     */
    part?: 'tool' | 'actions';
}>();

// Its own refs, to read and set here as the editor's
const { tool, how, tolerance, touching, has, busy, target } = props.selection;

const by = ref(8);
const colour = ref('#7c3aed');
const pixels = () => Math.max(1, Math.min(500, Number(by.value) || 1));
</script>

<template>
    <section
        class="flex"
        :class="part === 'tool' ? 'items-center gap-4' : 'flex-col gap-3'"
        :data-test="part === 'tool' ? 'selection-bar' : 'selection-panel'"
    >
        <template v-if="part !== 'tool'">
            <div class="flex items-center justify-between">
                <h3 class="text-xs font-medium">Selection</h3>
                <span
                    class="text-muted-foreground max-w-40 truncate text-xs"
                    data-test="selection-target"
                >
                    On:
                    {{ target?.name ?? 'the photo' }}
                </span>
            </div>
        </template>
        <template v-if="part !== 'actions'">
            <div
                v-if="tool"
                class="bg-muted grid shrink-0 grid-cols-4 gap-0.5 rounded-md p-0.5"
                role="radiogroup"
                aria-label="A new shape"
            >
                <button
                    v-for="each in COMBINES"
                    :key="each.id"
                    type="button"
                    role="radio"
                    class="rounded px-1 py-1 text-[11px]"
                    :class="
                        how === each.id
                            ? 'bg-background font-medium shadow-sm'
                            : 'text-muted-foreground hover:text-foreground'
                    "
                    :aria-checked="how === each.id"
                    :data-test="`selection-how-${each.id}`"
                    @click="how = each.id"
                >
                    {{ each.label }}
                </button>
            </div>
            <p
                v-if="tool"
                class="text-muted-foreground shrink-0 text-xs"
                :class="part !== 'tool' && '-mt-1'"
            >
                Hold Shift to add, Alt to take away.
            </p>

            <template v-if="tool === 'wand' || tool === 'colour'">
                <label
                    :class="
                        part === 'tool'
                            ? 'flex shrink-0 items-center gap-2 text-xs whitespace-nowrap'
                            : 'grid gap-1 text-xs'
                    "
                >
                    <span class="text-muted-foreground">How alike</span>
                    <RangeField
                        v-model="tolerance"
                        :class="part === 'tool' ? 'w-36' : ''"
                        label="Tolerance"
                        :min="0"
                        :max="255"
                        data-test="selection-tolerance"
                    />
                </label>
                <label
                    v-if="tool === 'wand'"
                    class="flex shrink-0 items-center gap-1.5 text-xs"
                >
                    <input
                        v-model="touching"
                        type="checkbox"
                        data-test="selection-touching"
                    />
                    Only what touches where you click
                </label>
            </template>
        </template>
        <template v-if="part !== 'tool'">
            <div class="grid grid-cols-3 gap-1">
                <Button
                    variant="outline"
                    size="sm"
                    class="text-xs"
                    data-test="selection-all"
                    @click="props.selection.all()"
                    >All</Button
                >
                <Button
                    variant="outline"
                    size="sm"
                    class="text-xs"
                    :disabled="!has"
                    data-test="selection-none"
                    @click="props.selection.none()"
                    >None</Button
                >
                <Button
                    variant="outline"
                    size="sm"
                    class="text-xs"
                    data-test="selection-invert"
                    @click="props.selection.flip()"
                    >The rest</Button
                >
            </div>

            <template v-if="has">
                <div class="flex items-center gap-1">
                    <Input
                        v-model="by"
                        type="number"
                        min="1"
                        max="500"
                        class="h-8 w-16 text-xs"
                        aria-label="By how many pixels"
                        data-test="selection-by"
                    />
                    <span class="text-muted-foreground text-xs">px</span>
                    <Button
                        variant="ghost"
                        size="sm"
                        class="h-8 px-2 text-xs"
                        data-test="selection-grow"
                        @click="props.selection.grow(pixels())"
                        >Grow</Button
                    >
                    <Button
                        variant="ghost"
                        size="sm"
                        class="h-8 px-2 text-xs"
                        data-test="selection-shrink"
                        @click="props.selection.grow(-pixels())"
                        >Shrink</Button
                    >
                    <Button
                        variant="ghost"
                        size="sm"
                        class="h-8 px-2 text-xs"
                        data-test="selection-feather"
                        @click="props.selection.feather(pixels())"
                        >Soften</Button
                    >
                </div>

                <div class="grid grid-cols-2 gap-1">
                    <Tip text="A layer of its own, of what is chosen (Ctrl+J)">
                        <Button
                            variant="outline"
                            size="sm"
                            class="text-xs"
                            :disabled="busy"
                            data-test="selection-copy"
                            @click="props.selection.copyOut(false)"
                        >
                            <Copy class="size-3.5" /> Copy to a layer
                        </Button>
                    </Tip>
                    <Tip text="Moved to a layer of its own (Ctrl+Shift+J)">
                        <Button
                            variant="outline"
                            size="sm"
                            class="text-xs"
                            :disabled="busy"
                            data-test="selection-cut"
                            @click="props.selection.copyOut(true)"
                        >
                            <Scissors class="size-3.5" /> Cut to a layer
                        </Button>
                    </Tip>
                    <Tip text="Hidden by a mask, there to show again (Delete)">
                        <Button
                            variant="outline"
                            size="sm"
                            class="text-xs"
                            :disabled="busy"
                            data-test="selection-hide"
                            @click="props.selection.hide()"
                        >
                            <EyeOff class="size-3.5" /> Hide it
                        </Button>
                    </Tip>
                    <Tip text="Everything else hidden by a mask">
                        <Button
                            variant="outline"
                            size="sm"
                            class="text-xs"
                            :disabled="busy"
                            data-test="selection-keep"
                            @click="props.selection.keepOnly()"
                        >
                            <SquareDashed class="size-3.5" /> Keep only it
                        </Button>
                    </Tip>
                </div>
                <div class="flex items-center gap-1">
                    <ColourChip
                        :colour="colour"
                        label="The colour to fill with"
                        side="left"
                        @pick="colour = $event"
                    />
                    <Button
                        variant="outline"
                        size="sm"
                        class="flex-1 text-xs"
                        :disabled="busy"
                        data-test="selection-fill"
                        @click="props.selection.fill(colour)"
                    >
                        <PaintBucket class="size-3.5" /> Fill it, as a layer
                    </Button>
                </div>
            </template>

            <Button
                v-if="target ? !!target.mask : photoMasked"
                variant="ghost"
                size="sm"
                class="justify-start text-xs"
                data-test="selection-unmask"
                @click="props.selection.unmask()"
            >
                <Undo2 class="size-3.5" /> Take its mask off: show all of it
            </Button>
        </template>
    </section>
</template>
