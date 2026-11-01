<script setup lang="ts">
import {
    ArrowDown,
    ArrowUp,
    ChevronDown,
    Copy,
    EllipsisVertical,
    Frame,
    MessageSquareText,
    Plus,
    Trash2,
} from '@lucide/vue';
import { computed, ref } from 'vue';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
    Select,
    SelectContent,
    SelectGroup,
    SelectItem,
    SelectLabel,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import DriveFileDialog from '@/features/chat/components/DriveFileDialog.vue';
import type { DriveFile } from '@/lib/drive';
import { KIND_ICONS, KIND_TONE } from './icons';
import StepFields from './components/steps/StepFields.vue';
import StepFilm from './components/steps/StepFilm.vue';
import PickDialog from './PickDialog.vue';
import PointerFields from './PointerFields.vue';
import { say } from './say';
import { DEVICE_KINDS, GROUPS, KINDS, SETTINGS } from './steps';
import type { Step, StepGroup, StepKind } from './steps';
import type { Look, Thing } from './types';
import Tip from '@/components/common/Tip.vue';

// One check's steps, one under another, each said in a line -- what it does,
// in words -- and opened to change it: what it does, and what it needs (the
// page, the thing it is about, what to type, the key, the file). Changed in
// place. What a step is about can be picked from the page the steps before it
// lead to, rather than guessed at. Any step can carry a note: what a demo
// video tells whoever watches it -- and how long the video stays on it.

const props = defineProps<{
    steps: Step[];
    readonly?: boolean;
    // The page the first `upto` steps lead to, and what is on it
    look?: (upto: number) => Promise<Look>;
    // How long a step waits for the site, as its suite says, and the most one may
    stepLimit?: number;
    stepMost?: number;
    // Done on an Android device: only the steps a device does
    device?: boolean;
}>();
const emit = defineEmits<{ change: [] }>();

// The kinds, as the menus offer them: what is done, then what is expected --
// on a device, what it does (its own first)
const GROUPED = computed(() =>
    (Object.keys(GROUPS) as StepGroup[])
        .map((group) => ({
            group,
            label:
                props.device && group === 'do'
                    ? 'Do on the screen'
                    : GROUPS[group],
            kinds: (Object.keys(KINDS) as StepKind[]).filter(
                (kind) =>
                    KINDS[kind].group === group &&
                    (props.device
                        ? DEVICE_KINDS.includes(kind)
                        : KINDS[kind].group !== 'device'),
            ),
        }))
        .filter((one) => one.kinds.length > 0),
);

// Those being changed: open, the rest said in a line. A step not yet
// written in full starts open.
const opened = ref<Set<Step>>(
    new Set(props.steps.filter((step) => unwritten(step))),
);

function unwritten(step: Step) {
    // Scrolling to nothing in particular goes a screen down; a move may go
    // by points or pixels alone
    if (step.do === 'scroll' || step.do === 'move') {
        return false;
    }

    // A paste with no target goes wherever the caret is
    if (step.do === 'paste') {
        return !step.text?.trim();
    }

    return KINDS[step.do].fields.some((field) =>
        field === 'url'
            ? !/^(https?:\/\/[^/\s]+|data:text\/html)/i.test(step.url ?? '')
            : field === 'key'
              ? false
              : !String(step[field] ?? '').trim(),
    );
}

function toggle(step: Step) {
    const next = new Set(opened.value);

    if (next.has(step)) {
        next.delete(step);
    } else {
        next.add(step);
    }

    opened.value = next;
}

function setKind(step: Step, kind: StepKind) {
    step.do = kind;

    if (kind === 'press') {
        step.key ??= 'Enter';
    }

    if (kind === 'set' && !SETTINGS[step.target ?? '']) {
        step.target = 'airplane';
        step.text = 'on';
    }

    emit('change');
}

function add(kind: StepKind) {
    const step: Step =
        kind === 'press'
            ? { do: 'press', key: 'Enter' }
            : kind === 'set'
              ? { do: 'set', target: 'airplane', text: 'on' }
              : { do: kind };
    props.steps.push(step);
    opened.value = new Set([...opened.value, step]);
    emit('change');
}

function move(at: number, by: -1 | 1) {
    const [step] = props.steps.splice(at, 1);
    props.steps.splice(at + by, 0, step);
    emit('change');
}

function copy(at: number) {
    const step = { ...props.steps[at] };
    props.steps.splice(at + 1, 0, step);
    emit('change');
}

function remove(at: number) {
    props.steps.splice(at, 1);
    emit('change');
}

// ------------------------------------------------------------ Picking from the page
const picking = ref<number | null>(null);
const pickOpen = ref(false);
const looked = ref<Look | null>(null);
const looking = ref(false);
const lookProblem = ref<string | null>(null);

async function startPicking(at: number) {
    picking.value = at;
    pickOpen.value = true;
    looked.value = null;
    lookProblem.value = null;
    looking.value = true;

    try {
        looked.value = await props.look!(at);
    } catch (problem) {
        lookProblem.value = (problem as Error).message;
    } finally {
        looking.value = false;
    }
}

function picked(thing: Thing) {
    if (picking.value !== null) {
        const step = props.steps[picking.value];
        step.target = thing.name;

        // What has no words of its own is found by where it was picked from
        for (const [field, value] of [
            ['selector', thing.selector],
            ['frame', thing.frame],
            ['nth', thing.nth && thing.nth > 1 ? thing.nth : undefined],
        ] as const) {
            if (value) {
                (step as Record<string, unknown>)[field] = value;
            } else {
                delete step[field];
            }
        }

        emit('change');
    }
}

// A page to pick from needs a page opened first; a device's screen is there already
const canPick = (at: number) =>
    !props.readonly &&
    !!props.look &&
    (props.device || (at > 0 && props.steps[0].do === 'open'));

// ------------------------------------------------------------ A file from the Drive
const filing = ref<Step | null>(null);
const fileOpen = ref(false);

function chooseFile(step: Step) {
    filing.value = step;
    fileOpen.value = true;
}

function filed(file: DriveFile) {
    if (filing.value) {
        filing.value.file = file.ref_id;
        filing.value.text = file.name;
        emit('change');
    }
}
</script>

<template>
    <ol class="divide-y rounded-lg border" data-test="check-steps">
        <li
            v-for="(step, at) in steps"
            :key="at"
            class="group/step"
            data-test="check-step"
        >
            <!-- The step in a line -->
            <div class="flex items-center gap-2 px-2 py-1.5">
                <span
                    class="text-muted-foreground w-5 shrink-0 text-center text-[11px] tabular-nums"
                    >{{ at + 1 }}</span
                >
                <span
                    class="flex size-6 shrink-0 items-center justify-center rounded-md"
                    :class="KIND_TONE[step.do]"
                >
                    <component :is="KIND_ICONS[step.do]" class="size-3.5" />
                </span>
                <button
                    type="button"
                    class="min-w-0 flex-1 truncate py-1 text-left text-sm"
                    :class="{
                        'text-muted-foreground italic': unwritten(step),
                    }"
                    :aria-expanded="opened.has(step)"
                    data-test="step-line"
                    @click="toggle(step)"
                >
                    {{
                        unwritten(step) ? `${KINDS[step.do].label}…` : say(step)
                    }}
                </button>
                <MessageSquareText
                    v-if="step.note"
                    class="text-muted-foreground size-3.5 shrink-0"
                    :title="`Says in a demo video: ${step.note}`"
                    data-test="step-has-note"
                />
                <Tip v-if="step.frame" text="Inside a frame of the page">
                    <span
                        class="text-muted-foreground hidden items-center gap-1 text-[11px] sm:inline-flex"
                    >
                        <Frame class="size-3" /> in a frame
                    </span>
                </Tip>
                <Tip
                    v-else-if="step.selector"
                    text="Picked on the page: found by where it is there"
                >
                    <span
                        class="text-muted-foreground hidden text-[11px] sm:inline"
                        >picked</span
                    >
                </Tip>
                <ChevronDown
                    class="text-muted-foreground hidden size-4 shrink-0 transition-transform sm:block"
                    :class="{ 'rotate-180': opened.has(step) }"
                    @click="toggle(step)"
                />
                <Tip v-if="!readonly" text="More for this step">
                    <span class="inline-flex">
                        <DropdownMenu>
                            <DropdownMenuTrigger as-child>
                                <Button
                                    variant="ghost"
                                    size="icon-sm"
                                    class="shrink-0"
                                    aria-label="More for this step"
                                    data-test="step-menu"
                                >
                                    <EllipsisVertical />
                                </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                                <DropdownMenuItem
                                    :disabled="at === 0"
                                    @select="move(at, -1)"
                                    ><ArrowUp /> Move up</DropdownMenuItem
                                >
                                <DropdownMenuItem
                                    :disabled="at === steps.length - 1"
                                    @select="move(at, 1)"
                                    ><ArrowDown /> Move down</DropdownMenuItem
                                >
                                <DropdownMenuItem @select="copy(at)"
                                    ><Copy /> Do it twice</DropdownMenuItem
                                >
                                <DropdownMenuSeparator />
                                <DropdownMenuItem
                                    variant="destructive"
                                    :disabled="steps.length === 1"
                                    @select="remove(at)"
                                    ><Trash2 /> Remove</DropdownMenuItem
                                >
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </span>
                </Tip>
            </div>

            <!-- The step, to change -->
            <div
                v-if="opened.has(step)"
                class="bg-muted/30 grid gap-2 border-t px-3 py-2.5 sm:grid-cols-[11rem_1fr] sm:pl-[3.75rem]"
            >
                <Select
                    :model-value="step.do"
                    :disabled="readonly"
                    @update:model-value="setKind(step, $event as StepKind)"
                >
                    <SelectTrigger
                        class="w-full"
                        size="sm"
                        aria-label="What the step does"
                        data-test="step-kind"
                    >
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectGroup v-for="one in GROUPED" :key="one.group">
                            <SelectLabel>{{ one.label }}</SelectLabel>
                            <SelectItem
                                v-for="kind in one.kinds"
                                :key="kind"
                                :value="kind"
                                >{{ KINDS[kind].label }}</SelectItem
                            >
                        </SelectGroup>
                    </SelectContent>
                </Select>

                <StepFields
                    :step="step"
                    :readonly="readonly"
                    :device="device"
                    :can-pick="canPick(at)"
                    @change="emit('change')"
                    @pick="startPicking(at)"
                    @file="chooseFile(step)"
                />

                <PointerFields
                    v-if="['down', 'move', 'drag'].includes(step.do)"
                    :step="step"
                    :readonly="readonly"
                    @change="emit('change')"
                />

                <StepFilm
                    :step="step"
                    :readonly="readonly"
                    :step-limit="stepLimit"
                    :step-most="stepMost"
                    @change="emit('change')"
                />
            </div>
        </li>
    </ol>

    <DropdownMenu v-if="!readonly">
        <DropdownMenuTrigger as-child>
            <Button
                variant="outline"
                size="sm"
                class="mt-2"
                data-test="check-add-step"
            >
                <Plus /> Add a step
            </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" class="w-56">
            <template v-for="(one, index) in GROUPED" :key="one.group">
                <DropdownMenuSeparator v-if="index" />
                <DropdownMenuLabel class="text-muted-foreground text-xs">{{
                    one.label
                }}</DropdownMenuLabel>
                <DropdownMenuItem
                    v-for="kind in one.kinds"
                    :key="kind"
                    :data-test="`add-${kind}`"
                    @select="add(kind)"
                >
                    <component :is="KIND_ICONS[kind]" />
                    {{ KINDS[kind].label }}
                </DropdownMenuItem>
            </template>
        </DropdownMenuContent>
    </DropdownMenu>

    <PickDialog
        v-if="picking !== null"
        v-model:open="pickOpen"
        :at="picking"
        :kind="steps[picking].do"
        :look="looked"
        :loading="looking"
        :problem="lookProblem"
        @pick="picked"
    />
    <DriveFileDialog
        v-model:open="fileOpen"
        kind="any"
        :title="
            filing?.do === 'install'
                ? 'The app to install'
                : 'A file to add to the page'
        "
        :description="
            filing?.do === 'install'
                ? 'An .apk from the Drive, newest first. Each run installs it on the device.'
                : 'From the Drive, newest first. Each run adds it as a customer would.'
        "
        @pick="filed"
    />
</template>
