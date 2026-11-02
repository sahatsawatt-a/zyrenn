<script setup lang="ts">
import { Play, Save } from '@lucide/vue';
import { computed, onMounted, ref, watch } from 'vue';
import { toast } from 'vue-sonner';
import RangeField from '@/components/common/RangeField.vue';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
    Select,
    SelectContent,
    SelectGroup,
    SelectItem,
    SelectLabel,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { owned } from '@/lib/projects';
import { xsrfToken } from '@/lib/utils';
import {
    index as projectIndex,
    store as projectStore,
} from '@/routes/projects/song-patterns';
import { index, store } from '@/routes/song-patterns';
import type { ChordStyle } from '../lib/chords';
import { PRESETS } from '../lib/strums';
import type { Pattern, PatternKind } from '../lib/strums';

// How chords are played: held, on each beat, rising or strummed as a
// keyboard would -- or as a guitar or a bass, in a pattern: one of the
// presets, one saved here, or one written or tapped out on its grid; and
// how hard. A pattern made here is heard on the chord, and kept by name in
// "My patterns" (the person's own, or the project's).
const props = withDefaults(
    defineProps<{
        /** Guitar ways (strums, picks) or a bass's. */
        for?: 'chords' | 'bass';
        /** Plays a pattern's bar on the first chord, to hear it. */
        hear?: (pattern: Pattern) => void;
    }>(),
    { for: 'chords', hear: undefined },
);

/** A keyboard style, or a pattern. */
const chosen = defineModel<{
    style: ChordStyle | null;
    pattern: Pattern | null;
}>({
    required: true,
});

type Saved = Pattern & { ref_id: string };
const mine = ref<Saved[]>([]);

const load = async () => {
    const response = await fetch(owned(index, projectIndex).url(), {
        headers: { Accept: 'application/json' },
        credentials: 'same-origin',
    }).catch(() => null);
    mine.value = response?.ok ? (await response.json()).patterns : [];
};

onMounted(load);

// The choice as one value: "style:sustain", "strum:Ballad", "mine:<ref>"
const value = ref(props.for === 'bass' ? 'bass:Root' : 'style:sustain');
const kinds = computed<PatternKind[]>(() =>
    props.for === 'bass' ? ['bass'] : ['strum', 'pick', 'comp'],
);
const kindNames: Record<PatternKind, string> = {
    strum: 'Guitar strums',
    pick: 'Picking and fingerstyle',
    comp: 'Piano comping',
    bass: 'Bass lines',
};

const text = ref('');
const intensity = ref(0.6);
const options = ref<Partial<Pattern>>({});
const kind = ref<PatternKind>('strum');

const choose = (said: string) => {
    value.value = said;
    const [what, name] = [
        said.slice(0, said.indexOf(':')),
        said.slice(said.indexOf(':') + 1),
    ];

    if (what === 'style') {
        chosen.value = { style: name as ChordStyle, pattern: null };

        return;
    }

    const found =
        what === 'mine'
            ? mine.value.find((one) => one.ref_id === name)
            : PRESETS[what as PatternKind].find((one) => one.name === name);

    if (!found) {
        return;
    }

    kind.value = (
        what === 'mine' ? (found as Saved).kind : what
    ) as PatternKind;
    text.value = found.text;
    intensity.value = found.intensity ?? 0.6;
    options.value = {
        speed: found.speed,
        strings: found.strings,
        ring: found.ring,
    };
};

// Whatever is written or tapped is the pattern played
watch(
    [text, intensity, options, kind],
    () => {
        if (!value.value.startsWith('style:')) {
            chosen.value = {
                style: null,
                pattern: {
                    kind: kind.value,
                    text: text.value,
                    ...options.value,
                    intensity: intensity.value,
                },
            };
        }
    },
    { deep: true },
);

onMounted(() => choose(value.value));

// ---- the strum grid: a cell a step, tapped round D, U, x, rest ----
const cells = computed(() =>
    kind.value === 'strum' || kind.value === 'comp'
        ? [...text.value.replace(/\s|>/g, '')]
        : [],
);
// A comp is the chord or nothing, quiet or not; a strum goes down and up too
const COMP_CYCLE: Record<string, string> = { D: 'x', x: '-', '-': 'D' };
const STRUM_CYCLE: Record<string, string> = {
    D: 'U',
    U: 'x',
    x: '-',
    '-': 'D',
};
const cycle = computed(() =>
    kind.value === 'comp' ? COMP_CYCLE : STRUM_CYCLE,
);

const tap = (at: number) => {
    const next = [...cells.value];
    next[at] = cycle.value[next[at]] ?? 'D';
    text.value = next.join('');
};

const steps = (n: number) => {
    if (kind.value === 'pick') {
        const now = picks.value;
        text.value = Array.from({ length: n }, (_, i) => now[i] ?? '-').join(
            ' ',
        );

        return;
    }

    const now = cells.value;
    text.value = Array.from({ length: n }, (_, i) => now[i] ?? '-').join('');
};

// ---- the pick grid, as tab: a row a string (the thumb's, and a slap), a column a step ----
const ROWS = [
    { word: '1', label: '1 e' },
    { word: '2', label: '2 B' },
    { word: '3', label: '3 G' },
    { word: '4', label: '4 D' },
    { word: 'T2', label: 'T2' },
    { word: 'T', label: 'T' },
    { word: 'x', label: 'slap' },
];
const picks = computed(() =>
    kind.value === 'pick' ? text.value.trim().split(/\s+/).filter(Boolean) : [],
);
const words = (step: string) =>
    step === '-'
        ? []
        : step
              .replace(/^>/, '')
              .split('+')
              .map((word) => (word === 'T1' ? 'T' : word));
const picked = (at: number, word: string) =>
    words(picks.value[at] ?? '-').includes(word);

const pick = (at: number, word: string) => {
    const now = [...picks.value];
    let these = words(now[at] ?? '-');

    // A slap is alone on its step; strings are played together
    these = these.includes(word)
        ? these.filter((one) => one !== word)
        : word === 'x'
          ? ['x']
          : [...these.filter((one) => one !== 'x'), word];
    now[at] = these.length ? these.join('+') : '-';
    text.value = now.join(' ');
};

// ---- kept by name ----
const name = ref('');

const save = async () => {
    if (!name.value.trim() || !text.value.trim()) {
        toast.info('Name it, and write or tap it out, first.');

        return;
    }

    const response = await fetch(owned(store, projectStore).url(), {
        method: 'POST',
        headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            'X-XSRF-TOKEN': xsrfToken(),
        },
        credentials: 'same-origin',
        body: JSON.stringify({
            kind: kind.value,
            name: name.value.trim(),
            text: text.value,
            intensity: intensity.value,
            ...options.value,
        }),
    }).catch(() => null);

    if (!response?.ok) {
        toast.error('The pattern couldn’t be saved.');

        return;
    }

    const { pattern } = await response.json();
    await load();
    value.value = `mine:${pattern.ref_id}`;
    toast.success(`“${pattern.name}” is in My patterns.`);
};
</script>

<template>
    <div class="grid gap-2" data-test="music-pattern-picker">
        <Select
            :model-value="value"
            @update:model-value="choose(String($event))"
        >
            <SelectTrigger class="w-full" data-test="music-played">
                <SelectValue />
            </SelectTrigger>
            <SelectContent>
                <SelectGroup v-if="props.for === 'chords'">
                    <SelectLabel>As a keyboard plays them</SelectLabel>
                    <SelectItem value="style:sustain">Held</SelectItem>
                    <SelectItem value="style:block">On every beat</SelectItem>
                    <SelectItem value="style:arpeggio"
                        >Rising, note by note</SelectItem
                    >
                    <SelectItem value="style:strum"
                        >Strummed, down and up</SelectItem
                    >
                </SelectGroup>
                <SelectGroup v-else>
                    <SelectItem value="style:sustain"
                        >Held, on each beat</SelectItem
                    >
                </SelectGroup>
                <SelectGroup v-for="one in kinds" :key="one">
                    <SelectLabel>{{ kindNames[one] }}</SelectLabel>
                    <SelectItem
                        v-for="preset in PRESETS[one]"
                        :key="preset.name"
                        :value="`${one}:${preset.name}`"
                    >
                        {{ preset.name }}
                        <span
                            class="text-muted-foreground ml-1 font-mono text-[10px]"
                            >{{ preset.text }}</span
                        >
                    </SelectItem>
                </SelectGroup>
                <SelectGroup
                    v-if="mine.some((one) => kinds.includes(one.kind))"
                >
                    <SelectLabel>My patterns</SelectLabel>
                    <SelectItem
                        v-for="one in mine.filter((saved) =>
                            kinds.includes(saved.kind),
                        )"
                        :key="one.ref_id"
                        :value="`mine:${one.ref_id}`"
                    >
                        {{ one.name }}
                    </SelectItem>
                </SelectGroup>
            </SelectContent>
        </Select>

        <template v-if="!value.startsWith('style:')">
            <!-- A strum's or a comp's steps, tapped round -->
            <div v-if="kind === 'strum' || kind === 'comp'" class="grid gap-1">
                <div
                    class="flex flex-wrap gap-0.5"
                    data-test="music-strum-grid"
                >
                    <button
                        v-for="(cell, at) in cells"
                        :key="at"
                        type="button"
                        class="flex size-7 items-center justify-center rounded border font-mono text-xs font-semibold"
                        :class="{
                            'bg-primary text-primary-foreground': cell === 'D',
                            'bg-primary/40': cell === 'U',
                            'bg-muted-foreground/30': cell === 'x',
                            'border-l-foreground/40 border-l-2':
                                at % (cells.length / 4) === 0,
                        }"
                        :aria-label="`Step ${at + 1}: ${cell}`"
                        data-test="music-strum-cell"
                        @click="tap(at)"
                    >
                        {{ cell === '-' ? '' : cell }}
                    </button>
                </div>
                <div
                    class="text-muted-foreground flex items-center gap-2 text-xs"
                >
                    <span>Steps</span>
                    <button
                        type="button"
                        class="underline-offset-2 hover:underline"
                        @click="steps(8)"
                    >
                        8
                    </button>
                    <button
                        type="button"
                        class="underline-offset-2 hover:underline"
                        @click="steps(16)"
                    >
                        16
                    </button>
                    <span v-if="kind === 'comp'"
                        >· D the chord, x quiet and short</span
                    >
                    <span v-else>· D down, U up, x muted</span>
                </div>
            </div>
            <!-- A pick's steps as tab: tap a string on a step to play it -->
            <div v-if="kind === 'pick'" class="grid gap-1">
                <div class="overflow-x-auto" data-test="music-pick-grid">
                    <div
                        v-for="row in ROWS"
                        :key="row.word"
                        class="flex items-center gap-0.5"
                    >
                        <span
                            class="text-muted-foreground w-9 shrink-0 font-mono text-[10px]"
                            >{{ row.label }}</span
                        >
                        <button
                            v-for="(_, at) in picks"
                            :key="at"
                            type="button"
                            class="size-5 shrink-0 rounded-sm border"
                            :class="{
                                'bg-primary': picked(at, row.word),
                                'border-l-foreground/40 border-l-2':
                                    at % Math.max(1, picks.length / 4) === 0,
                            }"
                            :aria-label="`Step ${at + 1}, ${row.label}`"
                            :aria-pressed="picked(at, row.word)"
                            data-test="music-pick-cell"
                            @click="pick(at, row.word)"
                        />
                    </div>
                </div>
                <div
                    class="text-muted-foreground flex items-center gap-2 text-xs"
                >
                    <span>Steps</span>
                    <button
                        v-for="n in [6, 8, 16]"
                        :key="n"
                        type="button"
                        class="underline-offset-2 hover:underline"
                        @click="steps(n)"
                    >
                        {{ n }}
                    </button>
                    <span>· T the thumb's string, T2 the next</span>
                </div>
            </div>
            <div class="grid gap-1">
                <Label for="music-pattern-text">As text</Label>
                <Input
                    id="music-pattern-text"
                    v-model="text"
                    class="font-mono"
                    :placeholder="
                        kind === 'strum'
                            ? 'D-DU-UDU'
                            : kind === 'pick'
                              ? 'T1 3 T2 2'
                              : kind === 'comp'
                                ? 'D--D----'
                                : 'R - 5 >'
                    "
                    data-test="music-pattern-text"
                />
            </div>
            <div class="grid gap-1">
                <Label>How hard</Label>
                <RangeField
                    v-model="intensity"
                    label="How hard"
                    :min="0"
                    :max="1"
                    :step="0.05"
                    :format="
                        (v) =>
                            v < 0.35 ? 'Gentle' : v < 0.7 ? 'Medium' : 'Hard'
                    "
                    data-test="music-intensity"
                />
            </div>
            <div class="flex items-center gap-1.5">
                <Button
                    v-if="hear"
                    variant="outline"
                    size="sm"
                    data-test="music-pattern-hear"
                    @click="chosen.pattern && hear(chosen.pattern)"
                >
                    <Play /> Hear it
                </Button>
                <Input
                    v-model="name"
                    class="h-8 flex-1"
                    placeholder="Name it"
                    maxlength="60"
                    aria-label="Its name"
                />
                <Button
                    variant="outline"
                    size="sm"
                    data-test="music-pattern-save"
                    @click="save"
                >
                    <Save /> Save
                </Button>
            </div>
        </template>
    </div>
</template>
