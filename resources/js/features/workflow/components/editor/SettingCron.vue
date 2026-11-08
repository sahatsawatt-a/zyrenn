<script setup lang="ts">
import { watchDebounced } from '@vueuse/core';
import { computed, ref } from 'vue';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import PickOne from '@/features/workflow/components/editor/PickOne.vue';
import type { Setting } from '@/features/workflow/types';
import { cronSaid } from '@/routes/workflows';

// When it runs: a usual time, or a cron line of one's own -- read back in
// words ("Weekdays at 9:00") with its next three runs, in the trigger's own
// time zone, as the schedule will run it (Support/Workflow/CronSaid); a line
// that isn't one is said at once.

const props = defineProps<{
    setting: Setting;
    value: unknown;
    editable: boolean;
    // The trigger's own time zone; empty, the app's
    zone?: string;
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
            cronSaid({ query: { line, ...(zone ? { zone } : {}) } }).url,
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
        <Input
            v-if="cronMode === OWN_CRON"
            :model-value="String(value ?? '')"
            class="font-mono text-xs"
            placeholder="0 9 * * 1-5"
            :disabled="!editable"
            aria-label="Cron line"
            @update:model-value="emit('set', String($event))"
        />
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
