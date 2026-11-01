<script setup lang="ts">
import { computed } from 'vue';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import PickOne from '@/features/workflow/components/editor/PickOne.vue';
import type { Setting } from '@/features/workflow/types';

// When it runs: a usual time, or a cron line of one's own.

const props = defineProps<{
    setting: Setting;
    value: unknown;
    editable: boolean;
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
    </div>
</template>
