<script setup lang="ts">
import { Copy, ListOrdered, Plus, Trash2 } from '@lucide/vue';
import { computed, ref, watch } from 'vue';
import { toast } from 'vue-sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from '@/components/ui/popover';
import { Switch } from '@/components/ui/switch';
import type { StudioPlan } from '../composables/useStudio';
import { copyBars, tidySections } from '../lib/edits';
import type { SongContent } from '../lib/song';

// The song's parts: its sections, named from a bar ("Intro", "Verse",
// "Chorus") -- shown on the rulers, tapped there to play from -- and bars
// copied to another place: a verse's backing made once and used again.
// The bars that go round, picked on a ruler, are what is copied, if any.
const props = defineProps<{
    content: SongContent;
    studio: StudioPlan;
    /** The track picked: copy only that one, if asked. */
    track: string | null;
}>();

const open = ref(false);
const startBar = computed(
    () => Math.floor(props.studio.startAt.value / props.content.beats) + 1,
);

const addSection = () => {
    const names = ['Intro', 'Verse', 'Chorus', 'Bridge', 'Outro'];
    const name =
        names.find(
            (one) => !props.content.sections.some((s) => s.name === one),
        ) ?? 'Part';
    props.content.sections = tidySections(
        [...props.content.sections, { bar: startBar.value, name }],
        props.content.bars,
    );
};

const removeSection = (at: number) => props.content.sections.splice(at, 1);

const tidy = () =>
    (props.content.sections = tidySections(
        props.content.sections,
        props.content.bars,
    ));

// ---- copying bars ----
const from = ref(1);
const to = ref(4);
const target = ref(5);
const times = ref(1);
const onlyThis = ref(false);

// The bars that go round, when some are picked, are what is copied
watch(open, (now) => {
    const loop = props.studio.loop.value;

    if (now && loop) {
        from.value = loop[0] / props.content.beats + 1;
        to.value = loop[1] / props.content.beats;
        target.value = to.value + 1;
    }
});

const copy = () => {
    const a = Math.max(1, Math.round(from.value));
    const b = Math.max(a, Math.round(to.value));
    const into = Math.max(1, Math.round(target.value));
    const n = Math.max(1, Math.min(64, Math.round(times.value)));

    copyBars(
        props.content,
        a,
        b,
        into,
        n,
        onlyThis.value && props.track ? [props.track] : undefined,
    );
    toast.success(
        `Bars ${a}–${b} copied to bar ${into}${n > 1 ? `, ${n} times` : ''}. Ctrl+Z takes it back.`,
    );
};
</script>

<template>
    <Popover v-model:open="open">
        <PopoverTrigger as-child>
            <Button
                variant="ghost"
                size="sm"
                aria-label="Parts"
                data-test="music-parts"
            >
                <ListOrdered />
                <span class="max-sm:sr-only">Parts</span>
            </Button>
        </PopoverTrigger>
        <PopoverContent align="start" class="grid w-80 gap-4 text-sm">
            <!-- Sections -->
            <div class="grid gap-2">
                <p class="font-medium">Sections</p>
                <p
                    v-if="!content.sections.length"
                    class="text-muted-foreground text-xs"
                >
                    Name the song's parts -- verse, chorus -- and tap a name on
                    the ruler to play from it.
                </p>
                <div
                    v-for="(section, at) in content.sections"
                    :key="at"
                    class="flex items-center gap-2"
                    data-test="music-section"
                >
                    <Input
                        v-model="section.name"
                        class="h-8 flex-1"
                        maxlength="40"
                        aria-label="Section name"
                        @blur="tidy"
                    />
                    <span class="text-muted-foreground text-xs">bar</span>
                    <Input
                        v-model.number="section.bar"
                        type="number"
                        class="h-8 w-16"
                        :min="1"
                        :max="content.bars"
                        aria-label="From bar"
                        @blur="tidy"
                    />
                    <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Remove the section"
                        @click="removeSection(at)"
                    >
                        <Trash2 />
                    </Button>
                </div>
                <Button
                    variant="outline"
                    size="sm"
                    data-test="music-section-add"
                    @click="addSection"
                >
                    <Plus /> A section from bar {{ startBar }}
                </Button>
            </div>

            <!-- Copying bars -->
            <div class="grid gap-2 border-t pt-3">
                <p class="font-medium">Copy bars</p>
                <div class="flex flex-wrap items-center gap-1.5">
                    <Input
                        v-model.number="from"
                        type="number"
                        class="h-8 w-14"
                        :min="1"
                        aria-label="From bar"
                        data-test="music-copy-from"
                    />
                    <span>to</span>
                    <Input
                        v-model.number="to"
                        type="number"
                        class="h-8 w-14"
                        :min="1"
                        aria-label="To bar"
                        data-test="music-copy-to"
                    />
                    <span>onto bar</span>
                    <Input
                        v-model.number="target"
                        type="number"
                        class="h-8 w-14"
                        :min="1"
                        aria-label="Onto bar"
                        data-test="music-copy-target"
                    />
                </div>
                <div class="flex items-center gap-1.5">
                    <Label for="music-copy-times">Times over</Label>
                    <Input
                        id="music-copy-times"
                        v-model.number="times"
                        type="number"
                        class="h-8 w-14"
                        :min="1"
                        :max="64"
                    />
                </div>
                <label
                    v-if="track"
                    class="flex items-center justify-between gap-2"
                >
                    <span>Only the track picked</span>
                    <Switch v-model="onlyThis" />
                </label>
                <p class="text-muted-foreground text-xs">
                    What is in the bars copied onto is replaced; the song grows
                    if it needs to.
                </p>
                <Button size="sm" data-test="music-copy-go" @click="copy">
                    <Copy /> Copy
                </Button>
            </div>
        </PopoverContent>
    </Popover>
</template>
