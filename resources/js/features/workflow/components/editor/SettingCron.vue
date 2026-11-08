<script setup lang="ts">
import { watchDebounced } from '@vueuse/core';
import { computed, ref } from 'vue';
import { Label } from '@/components/ui/label';
import CronRow from '@/features/workflow/components/editor/CronRow.vue';
import PickOne from '@/features/workflow/components/editor/PickOne.vue';
import type { Setting } from '@/features/workflow/types';
import { plainPlan, toCron } from '@/lib/cronPlan';
import { cronSaid } from '@/routes/workflows';

// When it runs: a usual time, or one of one's own picked -- how often, which
// days, what time -- and written as its cron line, the line itself folded
// for experts and for what the choices can't say; read back in
// words ("Weekdays at 9:00") with its next three runs, in the trigger's own
// time zone, as the schedule will run it (Support/Workflow/CronSaid); a line
// that isn't one is said at once.

const props = defineProps<{
    setting: Setting;
    value: unknown;
    editable: boolean;
    // The trigger's own time zone; empty, the app's
    zone?: string;
    // Which workflow's step it is: a time once, on a date, that is past is
    // said to have run (late, if it was), or to be missed
    workflow?: string;
    step?: string;
}>();

const emit = defineEmits<{ set: [next: unknown] }>();

// Whether a line of one's own was chosen, before one is written
const ownCron = defineModel<boolean | undefined>('own');

const CRONS = [
    { value: '*/5 * * * *', label: 'Every 5 minutes' },
    { value: '*/15 * * * *', label: 'Every 15 minutes' },
    { value: '0 * * * *', label: 'Every hour' },
    { value: '0 9 * * *', label: 'Every day at 9:00' },
    { value: '0 9 * * 1-5', label: 'Weekdays at 9:00' },
    { value: '0 9 * * 1', label: 'Mondays at 9:00' },
    { value: '0 9 1 * *', label: 'The 1st of each month at 9:00' },
];
const OWN_CRON = '__own__';

const cronMode = computed(() =>
    ownCron.value || !CRONS.some((c) => c.value === props.value)
        ? OWN_CRON
        : String(props.value),
);

// ---- in words, with its next runs ----
const said = ref<{
    valid: boolean;
    said: string;
    next: string[];
    zone: string;
} | null>(null);
let asked = 0;

watchDebounced(
    () => [String(props.value ?? ''), props.zone ?? ''],
    async ([line, zone]) => {
        const mine = ++asked;
        const answer = await fetch(
            cronSaid({
                query: {
                    line,
                    ...(zone ? { zone } : {}),
                    ...(props.workflow && props.step
                        ? { workflow: props.workflow, step: props.step }
                        : {}),
                },
            }).url,
            { headers: { Accept: 'application/json' } },
        ).catch(() => null);

        if (mine === asked && answer?.ok) {
            said.value = await answer.json();
        }
    },
    { debounce: 300, immediate: true },
);

/** A run's time, in the schedule's zone: "Mon 10 Nov, 9:00". */
const when = (iso: string, zone: string) => {
    try {
        return new Date(iso).toLocaleString('en-GB', {
            weekday: 'short',
            day: 'numeric',
            month: 'short',
            hour: 'numeric',
            minute: '2-digit',
            timeZone: zone,
        });
    } catch {
        return iso;
    }
};

// ---- one's own: one time, or several (a line each), each picked in a CronRow ----
const lines = computed(() => {
    const all = String(props.value ?? '').split('\n');

    return all.length ? all : [''];
});
// Only where the schedule can run at several (the workflow's own; a
// service's schedule takes one line)
const several = computed(
    () => (props.setting as Setting & { several?: boolean }).several === true,
);

function setLine(at: number, line: string) {
    ownCron.value = true;
    emit(
        'set',
        lines.value.map((one, i) => (i === at ? line : one)).join('\n'),
    );
}

const addLine = () => {
    ownCron.value = true;
    emit('set', [...lines.value, toCron(plainPlan())].join('\n'));
};

const removeLine = (at: number) =>
    emit('set', lines.value.filter((_, i) => i !== at).join('\n'));

function pickCron(picked: string | null) {
    ownCron.value = picked === OWN_CRON;

    if (picked && picked !== OWN_CRON) {
        emit('set', picked);
    }
}
</script>

<template>
    <div class="grid grid-cols-1 gap-2">
        <Label :for="`setting-${setting.name}`">{{ setting.label }}</Label>
        <PickOne
            :id="`setting-${setting.name}`"
            :model-value="cronMode"
            :options="[...CRONS, { value: OWN_CRON, label: 'Something else…' }]"
            :disabled="!editable"
            @update:model-value="pickCron"
        />
        <!-- One's own: a time, or several, each picked -->
        <div
            v-if="cronMode === OWN_CRON"
            class="grid gap-2"
            data-test="cron-times"
        >
            <div
                v-for="(line, at) in lines"
                :key="at"
                class="grid gap-1.5"
                :class="lines.length > 1 ? 'rounded-md border p-2' : ''"
                data-test="cron-time-row"
            >
                <div
                    v-if="lines.length > 1"
                    class="text-muted-foreground flex items-center justify-between text-xs"
                >
                    <span>Time {{ at + 1 }}</span>
                    <button
                        v-if="editable"
                        type="button"
                        class="hover:text-destructive"
                        :aria-label="`Remove time ${at + 1}`"
                        data-test="cron-time-remove"
                        @click="removeLine(at)"
                    >
                        Remove
                    </button>
                </div>
                <CronRow
                    :line="line"
                    :editable="editable"
                    :once="several"
                    @set="setLine(at, $event)"
                />
            </div>
            <button
                v-if="several && editable && lines.length < 10"
                type="button"
                class="text-primary justify-self-start text-xs underline-offset-2 hover:underline"
                data-test="cron-time-add"
                @click="addLine"
            >
                + Add another time
            </button>
        </div>
        <!-- Read back: in words and its next runs, or what is wrong -->
        <div
            v-if="said"
            class="text-xs"
            :class="said.valid ? 'text-muted-foreground' : 'text-destructive'"
            data-test="cron-said"
        >
            <p>
                <span
                    :class="said.valid ? 'text-foreground font-medium' : ''"
                    data-test="cron-words"
                    >{{ said.said }}</span
                >
            </p>
            <p v-if="said.next.length" data-test="cron-next">
                Next:
                {{ said.next.map((at) => when(at, said!.zone)).join(' · ') }}
                <span class="opacity-70">({{ said.zone }})</span>
            </p>
        </div>
    </div>
</template>
