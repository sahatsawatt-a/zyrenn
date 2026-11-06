<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import type { Studio } from '../../engine/studio';
import { LOUDNESS_TARGETS, loudnessOf, targetOf } from '../../lib/loudness';
import type { Loudness } from '../../lib/loudness';
import type { SongContent } from '../../lib/song';

// How loud the song is as it plays, as services measure it, against where it is
// aimed. It counts from each press of Play, while it plays. The sound check says
// the same of the whole song, without having to listen to it.

const props = defineProps<{
    content: SongContent;
    editable: boolean;
    studio: Studio;
    playing: boolean;
}>();

const blocks: number[] = [];
let peak = 0;
const shown = ref<Loudness | null>(null);
let timer = 0;

const reset = () => {
    blocks.length = 0;
    peak = 0;
    shown.value = null;
};

onMounted(() => {
    void props.studio.startLoudness((energy, top) => {
        if (props.playing) {
            blocks.push(energy);
            peak = Math.max(peak, top);
        }
    });
    timer = window.setInterval(() => {
        if (props.playing && blocks.length) {
            shown.value = loudnessOf(blocks, peak);
        }
    }, 300);
});

onBeforeUnmount(() => {
    window.clearInterval(timer);
    props.studio.stopLoudness();
});

// Counted from the start of each play
watch(
    () => props.playing,
    (now) => {
        if (now) {
            reset();
        }
    },
);

const target = computed({
    get: () => targetOf(props.content.mastering?.target).key,
    set: (key: string) => {
        (props.content.mastering ??= {}).target = key;
    },
});
const aim = computed(() => targetOf(props.content.mastering?.target));

const said = (value: number | undefined, unit: string) =>
    value === undefined || !Number.isFinite(value)
        ? '–'
        : `${value.toFixed(1)} ${unit}`;

const over = computed(() => {
    const integrated = shown.value?.integrated;

    return integrated === undefined || !Number.isFinite(integrated)
        ? null
        : integrated - aim.value.lufs;
});

const rows = computed(() => [
    {
        test: 'm',
        label: 'Momentary',
        text: said(shown.value?.momentary, 'LUFS'),
    },
    {
        test: 's',
        label: 'Short-term',
        text: said(shown.value?.shortTerm, 'LUFS'),
    },
    {
        test: 'i',
        label: 'Integrated',
        text: said(shown.value?.integrated, 'LUFS'),
    },
    { test: 'lra', label: 'Range', text: said(shown.value?.range, 'LU') },
    {
        test: 'tp',
        label: 'True peak',
        text: said(shown.value?.truePeak, 'dBTP'),
    },
]);
</script>

<template>
    <section class="grid gap-2" data-test="music-loudness">
        <div class="flex items-center justify-between">
            <Label>Loudness</Label>
            <Button
                variant="ghost"
                size="sm"
                data-test="music-loudness-reset"
                @click="reset"
            >
                Reset
            </Button>
        </div>
        <dl class="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 text-sm">
            <template v-for="row in rows" :key="row.test">
                <dt class="text-muted-foreground">{{ row.label }}</dt>
                <dd
                    class="text-right font-mono tabular-nums"
                    :data-test="`music-loudness-${row.test}`"
                >
                    {{ row.text }}
                </dd>
            </template>
        </dl>
        <div class="grid gap-1">
            <Label>Aim for</Label>
            <Select v-model="target" :disabled="!editable">
                <SelectTrigger class="w-full" data-test="music-loudness-target">
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    <SelectItem
                        v-for="one in LOUDNESS_TARGETS"
                        :key="one.key"
                        :value="one.key"
                    >
                        {{ one.label }} ({{ one.lufs }} LUFS)
                    </SelectItem>
                </SelectContent>
            </Select>
        </div>
        <p
            v-if="over !== null"
            class="text-muted-foreground text-xs"
            data-test="music-loudness-against"
        >
            {{ Math.abs(over).toFixed(1) }} LU {{ over > 0 ? 'over' : 'under' }}
            {{ aim.label }}'s {{ aim.lufs }} LUFS.
        </p>
    </section>
</template>
