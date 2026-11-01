<script setup lang="ts">
import { Eye, Maximize } from '@lucide/vue';
import Tip from '@/components/common/Tip.vue';
import { Button } from '@/components/ui/button';
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from '@/components/ui/popover';
import { Switch } from '@/components/ui/switch';
import ColourPicker from '@/features/boards/inspector/ColourPicker.vue';
import { MODEL_COLOR } from '@/lib/models';
import type { DesignPlan } from '../composables/useDesign';

// Over a design's preview, on the right: the whole design's colour, whether
// its holes show, Preview on and off, and back to the first view.
defineProps<{ plan: DesignPlan; editable: boolean; previewing: boolean }>();
const holes = defineModel<boolean>('holes', { required: true });
const emit = defineEmits<{ preview: []; reset: [] }>();
</script>

<template>
    <div class="pointer-events-auto ml-auto flex shrink-0 items-center gap-1.5">
        <!-- The board's own colour picker, for the whole design -->
        <Tip v-if="editable && !previewing" text="Colour">
            <span class="inline-flex">
                <Popover>
                    <PopoverTrigger as-child>
                        <button
                            type="button"
                            class="bg-background/80 flex size-8 items-center justify-center rounded-md border backdrop-blur"
                            aria-label="Colour"
                            data-test="design-colour"
                        >
                            <span
                                class="size-4 rounded-full border"
                                :style="{
                                    background:
                                        plan.read.value.settings.color ||
                                        MODEL_COLOR,
                                }"
                            />
                        </button>
                    </PopoverTrigger>
                    <PopoverContent class="w-64 p-3" align="end">
                        <ColourPicker
                            :model-value="
                                plan.read.value.settings.color || MODEL_COLOR
                            "
                            label="Colour"
                            @update:model-value="
                                plan.paint(
                                    $event === 'transparent' ? null : $event,
                                )
                            "
                        />
                    </PopoverContent>
                </Popover>
            </span>
        </Tip>
        <label
            class="bg-background/80 flex h-8 items-center gap-2 rounded-md border px-2 text-xs backdrop-blur"
        >
            <Switch v-model="holes" data-test="design-holes" />
            Holes
        </label>
        <Tip
            :text="
                previewing
                    ? 'Back to changing it'
                    : 'Preview: look it over, with nothing to change by accident'
            "
        >
            <Button
                variant="outline"
                size="sm"
                class="h-8 gap-1.5 backdrop-blur"
                :class="
                    previewing
                        ? 'bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground border-transparent'
                        : 'bg-background/80'
                "
                :aria-pressed="previewing"
                data-test="design-preview-toggle"
                @click="emit('preview')"
            >
                <Eye class="size-4" />
                <span class="max-sm:hidden">{{
                    previewing ? 'Done' : 'Preview'
                }}</span>
            </Button>
        </Tip>
        <Tip text="Look at it from the start (or double-click)">
            <Button
                variant="outline"
                size="icon"
                class="bg-background/80 size-8 backdrop-blur"
                aria-label="Look at it from the start"
                @click="emit('reset')"
            >
                <Maximize class="size-4" />
            </Button>
        </Tip>
    </div>
</template>
