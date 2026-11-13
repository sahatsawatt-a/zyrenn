<script setup lang="ts">
import { Gauge } from '@lucide/vue';
import { computed, ref, watch } from 'vue';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type {
    LimitKind,
    RunLimitsSet,
    RunLimitsShown,
} from '@/features/workflow/types';

// A run's limits (RunLimits, #161): what the workflow sets for itself, each
// left empty for what every run is given. One above the most an admin allows
// is kept, and its runs get that most. Folded behind one button, which shows
// when any is set.

const props = defineProps<{
    shown: RunLimitsShown;
    editable: boolean;
    compact?: boolean;
}>();
const limits = defineModel<RunLimitsSet>({ required: true });

const FIELDS: { kind: LimitKind; label: string; unit: string; hint: string }[] =
    [
        {
            kind: 'steps',
            label: 'Steps a run may begin',
            unit: 'steps',
            hint: 'A loop that never ends stops here.',
        },
        {
            kind: 'minutes',
            label: 'Minutes a run may go on',
            unit: 'minutes',
            hint: 'From when it begins, waits included.',
        },
        {
            kind: 'kb',
            label: 'KB a step may give out',
            unit: 'KB',
            hint: 'What one step hands on to the next.',
        },
        {
            kind: 'depth',
            label: 'How deep runs it sets off may go',
            unit: 'deep',
            hint: 'Runs started by its runs, and theirs: 0 starts none.',
        },
        {
            kind: 'tokens',
            label: 'AI tokens a run may use',
            unit: 'tokens',
            hint: 'What its AI steps read and write, as their hosts tell it.',
        },
        {
            kind: 'at_once',
            label: 'Steps a run may run at once',
            unit: 'at once',
            hint: 'One more that is ready waits its turn.',
        },
    ];

const open = ref(false);
// As typed, kept only when whole numbers
const typed = ref<Record<LimitKind, string>>({
    steps: '',
    minutes: '',
    kb: '',
    depth: '',
    tokens: '',
    at_once: '',
});

watch(open, (isOpen) => {
    if (isOpen) {
        for (const { kind } of FIELDS) {
            const own = limits.value[kind];
            typed.value[kind] = own === undefined ? '' : String(own);
        }
    }
});

const said = (value: number | null | undefined, unit: string) =>
    value === null || value === undefined
        ? 'no limit'
        : `${value.toLocaleString()} ${unit}`;

const problemOf = (kind: LimitKind): string | null => {
    const text = typed.value[kind].trim();

    if (text === '') {
        return null;
    }

    if (!/^\d+$/.test(text) || Number(text) < props.shown.floor[kind]) {
        return `A whole number, ${props.shown.floor[kind]} or more.`;
    }

    return null;
};

// Above what an admin allows everyone: kept, but runs get the most
const overMost = (kind: LimitKind): number | null => {
    const most = props.shown.most[kind];
    const text = typed.value[kind].trim();

    return most !== null &&
        text !== '' &&
        !problemOf(kind) &&
        Number(text) > most
        ? most
        : null;
};

const change = (kind: LimitKind, text: string) => {
    typed.value[kind] = text;

    if (problemOf(kind)) {
        return;
    }

    const next: RunLimitsSet = { ...limits.value };

    if (text.trim() === '') {
        delete next[kind];
    } else {
        next[kind] = Number(text.trim());
    }

    limits.value = next;
};

const set = computed(() => Object.keys(limits.value).length);
</script>

<template>
    <Button
        :size="compact ? 'icon-sm' : 'sm'"
        variant="ghost"
        aria-label="Limits"
        data-test="workflow-limits"
        @click="open = true"
    >
        <Gauge />
        <template v-if="!compact">Limits</template>
        <span
            v-if="set"
            class="bg-muted text-muted-foreground rounded px-1 text-[10px] tabular-nums"
            >{{ set }}</span
        >
    </Button>

    <Dialog v-model:open="open">
        <DialogContent class="sm:max-w-lg">
            <DialogHeader>
                <DialogTitle>Limits on a run</DialogTitle>
                <DialogDescription>
                    A run that reaches one stops and says which. Left empty, a
                    run is given what every run is.
                </DialogDescription>
            </DialogHeader>

            <div class="grid gap-4">
                <div
                    v-for="field in FIELDS"
                    :key="field.kind"
                    class="grid gap-1.5"
                    :data-test="`workflow-limit-${field.kind}`"
                >
                    <Label :for="`limit-${field.kind}`">{{
                        field.label
                    }}</Label>
                    <Input
                        :id="`limit-${field.kind}`"
                        :model-value="typed[field.kind]"
                        inputmode="numeric"
                        :placeholder="
                            said(shown.default[field.kind], field.unit)
                        "
                        :disabled="!props.editable"
                        @update:model-value="change(field.kind, String($event))"
                    />
                    <p
                        v-if="problemOf(field.kind)"
                        class="text-destructive text-xs"
                    >
                        {{ problemOf(field.kind) }}
                    </p>
                    <p
                        v-else-if="overMost(field.kind) !== null"
                        class="text-xs text-amber-700 dark:text-amber-400"
                        data-test="workflow-limit-over"
                    >
                        Above the most allowed: runs get
                        {{ said(overMost(field.kind), field.unit) }}.
                    </p>
                    <p v-else class="text-muted-foreground text-xs">
                        {{ field.hint
                        }}<template v-if="shown.most[field.kind] !== null">
                            Up to
                            {{
                                said(shown.most[field.kind], field.unit)
                            }}.</template
                        >
                    </p>
                </div>
            </div>
        </DialogContent>
    </Dialog>
</template>
