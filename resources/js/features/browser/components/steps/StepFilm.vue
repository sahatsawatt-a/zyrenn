<script setup lang="ts">
import Tip from '@/components/common/Tip.vue';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { lingers } from '../../steps';
import type { Step } from '../../steps';

// For a demo film: what one step's caption tells whoever watches, how long
// the film stays on it; for a slow site: how long the step may wait.

defineProps<{
    step: Step;
    readonly?: boolean;
    // How long a step waits for the site, as its suite says, and the most one may
    stepLimit?: number;
    stepMost?: number;
}>();
const emit = defineEmits<{ change: [] }>();

// How long a demo film stays on a step, and how long a step may wait, as
// choices: "Auto" (its caption's time, or the pace's) and "the suite's" are
// what is left out
const AUTO = 'auto';
const STAYS = [0, 1, 2, 3, 5, 8, 10, 15, 20, 30];
const GIVE_UPS = [5, 10, 15, 20, 30, 45, 60, 90, 120, 180, 300];

const seconds = (value: number) =>
    value === 0 ? 'No pause' : `${Number(value.toFixed(1))} s`;

/** The choices, with what is set now kept among them. */
const choices = (all: number[], now: number | string | null | undefined) =>
    [
        ...new Set([
            ...all,
            ...(now == null || now === '' ? [] : [Number(now)]),
        ]),
    ].sort((a, b) => a - b);

const autoStay = (step: Step) => {
    const at = lingers(step);

    return at === 0 ? 'no pause' : `${Math.round(at)} s`;
};

/** Done in a demo but cut from its film: kept as "1" once saved. */
const filmedOut = (step: Step) =>
    step.unfilmed === true || step.unfilmed === '1';

/** How long its caption is up for, all told. */
const shownFor = (step: Step) =>
    `${Math.round(step.wait == null ? lingers(step) : Number(step.wait))} s`;

// A caption box as tall as what is written in it, up to a point
const grow = (el: HTMLTextAreaElement) => {
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight + 2, 240)}px`;
};
// (and again when its width changes: on a narrower screen its words take more lines)
const watchers = new WeakMap<HTMLTextAreaElement, ResizeObserver>();
const vGrow = {
    mounted: (el: HTMLTextAreaElement) => {
        grow(el);
        el.addEventListener('input', () => grow(el));
        let width = el.clientWidth;
        const watcher = new ResizeObserver(() => {
            if (el.clientWidth !== width) {
                width = el.clientWidth;
                grow(el);
            }
        });
        watcher.observe(el);
        watchers.set(el, watcher);
    },
    updated: grow,
    unmounted: (el: HTMLTextAreaElement) => watchers.get(el)?.disconnect(),
};
</script>

<template>
    <div
        v-if="
            !readonly ||
            step.note ||
            step.wait != null ||
            step.timeout != null ||
            filmedOut(step)
        "
        class="space-y-2 sm:col-span-2"
    >
        <label class="block space-y-1">
            <span
                class="text-muted-foreground flex items-baseline justify-between gap-2 text-xs"
            >
                Caption in a demo film
                <span
                    v-if="step.note?.trim()"
                    class="tabular-nums"
                    data-test="step-note-says"
                    >{{ step.note.trim().length }}/600 · up about
                    {{ shownFor(step) }}</span
                >
            </span>
            <textarea
                v-model="step.note"
                v-grow
                :readonly="readonly"
                rows="2"
                maxlength="600"
                class="bg-background dark:bg-input/30 border-input block w-full resize-none rounded-md border px-3 py-2 text-sm leading-relaxed"
                placeholder="Optional: what to tell whoever watches this step"
                aria-label="Caption in a demo film"
                data-test="step-note"
                @input="emit('change')"
            />
        </label>
        <div class="grid grid-cols-2 gap-2 sm:max-w-md">
            <label class="space-y-1">
                <span class="text-muted-foreground block text-xs"
                    >Stays on screen</span
                >
                <Select
                    :model-value="
                        step.wait == null ? AUTO : String(Number(step.wait))
                    "
                    :disabled="readonly"
                    @update:model-value="
                        step.wait = $event === AUTO ? null : Number($event);
                        emit('change');
                    "
                >
                    <Tip
                        text="How long a demo film stays on this step once it is done"
                    >
                        <SelectTrigger
                            size="sm"
                            class="w-full"
                            aria-label="How long a demo film stays on this step"
                            data-test="step-wait"
                        >
                            <SelectValue />
                        </SelectTrigger>
                    </Tip>
                    <SelectContent>
                        <SelectItem :value="AUTO"
                            >Auto · {{ autoStay(step) }}</SelectItem
                        >
                        <SelectItem
                            v-for="one in choices(STAYS, step.wait)"
                            :key="one"
                            :value="String(one)"
                            >{{ seconds(one) }}</SelectItem
                        >
                    </SelectContent>
                </Select>
            </label>
            <!-- For a slow page or a long job: this step alone waits longer -->
            <label class="space-y-1">
                <span class="text-muted-foreground block text-xs"
                    >Gives up after</span
                >
                <Select
                    :model-value="
                        step.timeout == null ? AUTO : String(step.timeout)
                    "
                    :disabled="readonly"
                    @update:model-value="
                        step.timeout = $event === AUTO ? null : Number($event);
                        emit('change');
                    "
                >
                    <Tip
                        :text="`How long this step waits for the site before it fails, up to ${stepMost ?? 60} s`"
                    >
                        <SelectTrigger
                            size="sm"
                            class="w-full"
                            aria-label="How long this step waits for the site before it fails"
                            data-test="step-timeout"
                        >
                            <SelectValue />
                        </SelectTrigger>
                    </Tip>
                    <SelectContent>
                        <SelectItem :value="AUTO"
                            >Suite's {{ stepLimit ?? 10 }} s</SelectItem
                        >
                        <SelectItem
                            v-for="one in choices(
                                GIVE_UPS.filter((it) => it <= (stepMost ?? 60)),
                                step.timeout,
                            )"
                            :key="one"
                            :value="String(one)"
                            >{{ seconds(one) }}</SelectItem
                        >
                    </SelectContent>
                </Select>
            </label>
        </div>
        <!-- Setting up what the film shows (sample data put back, signed in
             again): done, but not in the film -->
        <label class="flex items-start gap-2 text-sm">
            <input
                type="checkbox"
                class="accent-primary mt-0.5 size-4"
                :checked="filmedOut(step)"
                :disabled="readonly"
                data-test="step-unfilmed"
                @change="
                    step.unfilmed = ($event.target as HTMLInputElement).checked
                        ? true
                        : null;
                    emit('change');
                "
            />
            <span>
                Leave out of a demo film
                <span class="text-muted-foreground block text-xs"
                    >Done, but cut from the film with no caption: for setting
                    up, such as putting sample data back</span
                >
            </span>
        </label>
    </div>
</template>
