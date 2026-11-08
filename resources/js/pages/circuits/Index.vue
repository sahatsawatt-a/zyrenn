<script setup lang="ts">
import { Head, Link, router } from '@inertiajs/vue3';
import { useLocalStorage } from '@vueuse/core';
import {
    CircuitBoard,
    Cpu,
    FileCode,
    Grid3x3,
    LoaderCircle,
    Plus,
    SquareDashed,
} from '@lucide/vue';
import { computed, ref, watch } from 'vue';
import type { Component } from 'vue';
import CodeEditor from '@/components/common/CodeEditor.vue';
import EmptyState from '@/components/common/EmptyState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { useSpaceChanges } from '@/composables/useSpaceChanges';
import BoardGlimpse from '@/features/dashboard/components/BoardGlimpse.vue';
import type { Preview } from '@/features/dashboard/preview';
import { circuitExamples } from '@/features/boards/circuit/examples';
import { buildCircuit } from '@/features/circuits/buildCircuit';
import { textOnBreadboard } from '@/features/circuits/fromDiagram';
import { canChange, owned } from '@/lib/projects';
import { formatRelativeTime } from '@/lib/utils';
import { show, store } from '@/routes/circuits';
import { store as projectStore } from '@/routes/projects/circuits';

// The circuits, newest first, and a new one: breadboards wired and run, each
// a board drawn as it looks (#105).
type Circuit = {
    ref_id: string;
    title: string;
    parts: number;
    updated_at: string;
    edited_by: string | null;
};

// A diagram is built here, from its text (features/circuits/fromDiagram);
// the others are the server's to lay out
type Start = 'uno' | 'breadboard' | 'empty' | 'diagram';

const props = defineProps<{
    circuits: Circuit[];
    // A glimpse of each, by "board:ref_id"
    previews: Record<string, Preview>;
}>();

// A circuit made, renamed or deleted elsewhere shows here too: they are boards
useSpaceChanges(['boards'], ['circuits', 'previews']);

const editable = canChange();

// The card's drawing area
const WIDTH = 280;
const HEIGHT = 140;

// Empty first: a breadboard or a board only when it is wanted
const STARTS: { key: Start; title: string; about: string; icon: Component }[] =
    [
        {
            key: 'empty',
            title: 'Empty',
            about: 'Nothing yet: add parts yourself, a breadboard or a board if they need one.',
            icon: SquareDashed,
        },
        {
            key: 'uno',
            title: 'Breadboard and Uno',
            about: 'An Arduino Uno beside a half breadboard.',
            icon: Cpu,
        },
        {
            key: 'breadboard',
            title: 'Breadboard',
            about: 'A half breadboard alone.',
            icon: Grid3x3,
        },
        {
            key: 'diagram',
            title: 'From a diagram',
            about: 'A circuit written as text, built and wired for you.',
            icon: FileCode,
        },
    ];

// The diagram's text, as a note's circuit block has it, and what is wrong
// with it as it is typed
const diagram = ref(circuitExamples[0].source);
// An example to start from, put in place of what is written
const examplePicks = ref(0);
const startFrom = (id: string) => {
    const chosen = circuitExamples.find((each) => each.id === id);
    examplePicks.value++;

    if (chosen) {
        diagram.value = chosen.source;
    }
};
const unbuilt = computed(() =>
    fresh.value.start === 'diagram' && diagram.value.trim()
        ? (textOnBreadboard(diagram.value).error ?? null)
        : null,
);

// Opened from New on the dashboard: asks straight away
const starting = ref(new URLSearchParams(window.location.search).has('new'));
const making = ref(false);
// What it starts with: empty, unless this browser chose otherwise last time
const lastStart = useLocalStorage<Start>('circuits.start', 'empty');
const fresh = ref<{ title: string; start: Start }>({
    title: '',
    start: lastStart.value,
});
watch(
    () => fresh.value.start,
    (start) => (lastStart.value = start),
);

const make = () => {
    making.value = true;

    if (fresh.value.start === 'diagram') {
        buildCircuit(
            textOnBreadboard(diagram.value),
            fresh.value.title.trim() || 'Untitled circuit',
            () => (making.value = false),
        );

        return;
    }

    router.post(owned(store, projectStore).url(), fresh.value, {
        onFinish: () => (making.value = false),
    });
};
</script>

<template>
    <Head title="Circuits" />

    <div class="mx-auto flex w-full max-w-6xl flex-col gap-6 p-4 md:p-6">
        <PageHeader
            :icon="CircuitBoard"
            title="Circuits"
            description="Breadboards wired and run: parts, jumpers, an Arduino and its sketch."
        >
            <Button
                v-if="editable"
                data-test="circuit-new"
                @click="starting = true"
            >
                <Plus />
                New circuit
            </Button>
        </PageHeader>

        <div
            v-if="circuits.length"
            class="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-3"
            data-test="circuits"
        >
            <Link
                v-for="circuit in circuits"
                :key="circuit.ref_id"
                :href="show(circuit.ref_id)"
                class="bg-card hover:border-primary/40 flex min-w-0 flex-col overflow-hidden rounded-xl border transition-colors"
                data-test="circuit-card"
            >
                <div
                    class="bg-muted text-muted-foreground h-[140px] shrink-0 overflow-hidden"
                    aria-hidden="true"
                >
                    <BoardGlimpse
                        :preview="previews[`board:${circuit.ref_id}`]"
                        :width="WIDTH"
                        :height="HEIGHT"
                    />
                </div>
                <div class="grid gap-0.5 px-3 py-2.5">
                    <p class="truncate text-sm font-medium">
                        {{ circuit.title || 'Untitled circuit' }}
                    </p>
                    <p class="text-muted-foreground truncate text-xs">
                        {{ circuit.parts }}
                        {{ circuit.parts === 1 ? 'part' : 'parts' }} ·
                        {{ formatRelativeTime(circuit.updated_at) }}
                        <template v-if="circuit.edited_by">
                            · {{ circuit.edited_by }}</template
                        >
                    </p>
                </div>
            </Link>
        </div>

        <EmptyState v-else :icon="CircuitBoard" title="No circuits yet">
            <p class="text-muted-foreground text-sm">
                Put parts on a breadboard, wire them with jumpers, and run it:
                an Arduino with its sketch, LEDs that light, readings that
                change.
            </p>
        </EmptyState>
    </div>

    <Dialog v-model:open="starting">
        <DialogContent class="sm:max-w-md" data-test="circuit-new-dialog">
            <DialogHeader>
                <DialogTitle>A new circuit</DialogTitle>
                <DialogDescription>
                    What it starts with: add or take away parts any time.
                </DialogDescription>
            </DialogHeader>
            <form class="grid gap-4" @submit.prevent="make">
                <Input
                    v-model="fresh.title"
                    placeholder="Untitled circuit"
                    aria-label="Title"
                    name="title"
                />
                <div
                    class="grid gap-2 sm:grid-cols-2"
                    role="radiogroup"
                    aria-label="Starts with"
                >
                    <button
                        v-for="start in STARTS"
                        :key="start.key"
                        type="button"
                        role="radio"
                        :aria-checked="fresh.start === start.key"
                        :data-start="start.key"
                        class="hover:border-primary/40 flex items-center gap-3 rounded-lg border p-3 text-left text-sm transition-colors sm:grid sm:justify-items-center sm:gap-1 sm:text-center"
                        :class="
                            fresh.start === start.key
                                ? 'border-primary bg-primary/5 text-primary'
                                : ''
                        "
                        @click="fresh.start = start.key"
                    >
                        <component :is="start.icon" class="size-5 shrink-0" />
                        <span class="grid gap-0.5">
                            <span class="font-medium">{{ start.title }}</span>
                            <span class="text-muted-foreground text-[11px]">{{
                                start.about
                            }}</span>
                        </span>
                    </button>
                </div>
                <template v-if="fresh.start === 'diagram'">
                    <!-- An action, not a value: back to its prompt after each -->
                    <Select
                        :key="examplePicks"
                        @update:model-value="
                            (picked) => startFrom(String(picked))
                        "
                    >
                        <SelectTrigger
                            class="h-8 w-full text-xs"
                            aria-label="Start from an example"
                            data-test="circuit-new-example"
                        >
                            <SelectValue placeholder="Start from an example…" />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem
                                v-for="each in circuitExamples"
                                :key="each.id"
                                :value="each.id"
                                class="text-xs"
                                >{{ each.label }}</SelectItem
                            >
                        </SelectContent>
                    </Select>
                    <CodeEditor
                        v-model="diagram"
                        language="circuit"
                        label="The circuit, as text"
                        :height="160"
                        data-test="circuit-new-diagram"
                    />
                    <p
                        class="text-muted-foreground -mt-2 text-[11px]"
                        :class="{ 'text-destructive': unbuilt }"
                        data-test="circuit-new-diagram-note"
                    >
                        {{
                            unbuilt ??
                            'Written as a note’s circuit block is: parts, then the wires between them.'
                        }}
                    </p>
                </template>
                <DialogFooter>
                    <Button
                        type="submit"
                        :disabled="making || !!unbuilt"
                        data-test="circuit-new-make"
                    >
                        <LoaderCircle
                            v-if="making"
                            class="size-4 animate-spin"
                        />
                        Start wiring
                    </Button>
                </DialogFooter>
            </form>
        </DialogContent>
    </Dialog>
</template>
