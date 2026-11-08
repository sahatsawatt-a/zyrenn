<script setup lang="ts">
import { computed } from 'vue';
import RangeField from '@/components/common/RangeField.vue';
import SegmentTabs from '@/components/common/SegmentTabs.vue';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { backgroundOf } from '@/lib/mediaEdit';
import type { Aspect, MediaEdit } from '@/lib/mediaEdit';

// The video editor's Frame tool: the shape it is made in, where that is cut
// from the video, and the size it is made at.

const edit = defineModel<MediaEdit>('edit', { required: true });

const ASPECT_TABS: { value: Aspect; label: string }[] = [
    { value: 'original', label: 'As it is' },
    { value: '16:9', label: '16:9' },
    { value: '9:16', label: '9:16' },
    { value: '1:1', label: '1:1' },
    { value: '4:5', label: '4:5' },
];
const SIZES = { 0: 'As it is', 1080: '1080p', 720: '720p', 480: '480p' };

// Fitted whole: films of another shape (a phone's beside a desktop's) are
// shown entire, on a background, rather than cut to fill the shape
const whole = computed({
    get: () => edit.value.frame.fit === 'contain',
    set: (on: boolean) => fitWhole(on),
});

function fitWhole(on: boolean) {
    edit.value.frame.fit = on ? 'contain' : 'cover';

    if (on && !edit.value.frame.background) {
        edit.value.frame.background = '#000000';
    }
}
</script>

<template>
    <div class="space-y-3 text-sm" data-test="video-frame">
        <SegmentTabs
            v-model="edit.frame.aspect"
            :options="ASPECT_TABS"
            label="Shape"
        />
        <label class="flex items-center gap-2 text-xs">
            <Switch v-model="whole" data-test="media-fit-whole" />
            Fit each film whole, on a background
        </label>
        <label
            v-if="edit.frame.fit === 'contain'"
            class="flex items-center gap-2 text-xs"
        >
            <span class="text-muted-foreground">Background</span>
            <input
                type="color"
                :value="backgroundOf(edit)"
                class="h-7 w-10 cursor-pointer rounded border"
                aria-label="Background colour"
                data-test="media-background"
                @input="
                    edit.frame.background = (
                        $event.target as HTMLInputElement
                    ).value
                "
            />
            <span class="text-muted-foreground"
                >Title cards are drawn on it too</span
            >
        </label>
        <template
            v-if="
                edit.frame.aspect !== 'original' && edit.frame.fit !== 'contain'
            "
        >
            <RangeField
                v-model="edit.frame.x"
                label="Across"
                :min="0"
                :max="1"
                :step="0.01"
                :format="
                    (v) => (v < 0.4 ? 'Left' : v > 0.6 ? 'Right' : 'Middle')
                "
            />
            <RangeField
                v-model="edit.frame.y"
                label="Up and down"
                :min="0"
                :max="1"
                :step="0.01"
                :format="
                    (v) => (v < 0.4 ? 'Top' : v > 0.6 ? 'Bottom' : 'Middle')
                "
            />
            <p class="text-muted-foreground text-xs">
                Where the cut is taken from the video.
            </p>
        </template>
        <div class="flex items-center gap-3">
            <span class="text-muted-foreground text-xs">Made at</span>
            <Select
                :model-value="String(edit.frame.size)"
                @update:model-value="
                    edit.frame.size = Number(
                        $event,
                    ) as MediaEdit['frame']['size']
                "
            >
                <SelectTrigger
                    size="sm"
                    class="w-32"
                    aria-label="Size"
                    data-test="video-size"
                >
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    <SelectItem
                        v-for="(label, size) in SIZES"
                        :key="size"
                        :value="String(size)"
                        >{{ label }}</SelectItem
                    >
                </SelectContent>
            </Select>
        </div>
    </div>
</template>
