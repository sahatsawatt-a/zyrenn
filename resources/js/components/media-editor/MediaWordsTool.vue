<script setup lang="ts">
import { Type, X } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { total } from '@/lib/mediaEdit';
import type { MediaEdit, Words } from '@/lib/mediaEdit';

// The video editor's Words tool: captions and titles, each with when it
// shows, where and how it looks; new ones start at the playhead.

const props = defineProps<{ time: number }>();
const edit = defineModel<MediaEdit>('edit', { required: true });
const chosenWords = defineModel<number | null>('chosenWords', {
    required: true,
});

function addWords() {
    const length = total(edit.value.pieces);
    const from =
        Math.round(Math.min(props.time, Math.max(0, length - 0.5)) * 10) / 10;
    const words: Words = {
        text: '',
        from,
        to: Math.round(Math.min(length, from + 3) * 10) / 10,
        place: 'bottom',
        style: 'caption',
    };
    edit.value.texts.push(words);
    chosenWords.value = edit.value.texts.length - 1;
}

const PLACES = {
    top: 'At the top',
    middle: 'In the middle',
    bottom: 'At the bottom',
};
const STYLES = { caption: 'Caption', title: 'Title' };
</script>

<template>
    <div class="space-y-2 text-sm" data-test="video-words">
        <Button
            size="sm"
            variant="outline"
            class="w-full"
            data-test="video-add-words"
            @click="addWords"
        >
            <Type /> Words at the playhead
        </Button>
        <div
            v-for="(words, n) in edit.texts"
            :key="n"
            class="space-y-2 rounded-md border p-2"
            :class="n === chosenWords && 'border-primary'"
            @focusin="chosenWords = n"
        >
            <div class="flex gap-1">
                <Input
                    v-model="words.text"
                    placeholder="What it says"
                    class="h-8 min-w-0"
                    data-test="video-words-text"
                />
                <Button
                    size="icon-sm"
                    variant="ghost"
                    class="h-8 shrink-0"
                    aria-label="Take these words out"
                    @click="
                        edit.texts.splice(n, 1);
                        chosenWords = null;
                    "
                >
                    <X />
                </Button>
            </div>
            <div class="grid grid-cols-2 gap-1.5">
                <Input
                    v-model.number="words.from"
                    type="number"
                    step="0.1"
                    min="0"
                    aria-label="Shows from (s)"
                    class="h-8"
                />
                <Input
                    v-model.number="words.to"
                    type="number"
                    step="0.1"
                    min="0"
                    aria-label="Until (s)"
                    class="h-8"
                />
                <Select v-model="words.place">
                    <SelectTrigger size="sm" aria-label="Where">
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem
                            v-for="(label, place) in PLACES"
                            :key="place"
                            :value="place"
                            >{{ label }}</SelectItem
                        >
                    </SelectContent>
                </Select>
                <Select v-model="words.style">
                    <SelectTrigger size="sm" aria-label="Look">
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem
                            v-for="(label, style) in STYLES"
                            :key="style"
                            :value="style"
                            >{{ label }}</SelectItem
                        >
                    </SelectContent>
                </Select>
            </div>
        </div>
        <p v-if="!edit.texts.length" class="text-muted-foreground text-xs">
            A caption or a title, shown for a few seconds from where the
            playhead is. Thai is fine.
        </p>
    </div>
</template>
