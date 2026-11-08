<script setup lang="ts">
import { computed, ref } from 'vue';
import DateTimeField from '@/components/common/DateTimeField.vue';
import { Input } from '@/components/ui/input';
import CronParts from '@/features/workflow/components/editor/CronParts.vue';
import PickOne from '@/features/workflow/components/editor/PickOne.vue';
import { fieldsFromCron } from '@/lib/cronFields';
import { DAYS, EVERY, fromCron, plainPlan, toCron } from '@/lib/cronPlan';
import type { CronPlan, Often } from '@/lib/cronPlan';

// One time a schedule runs at, picked: how often, which days, what time --
// or each part on its own (CronParts) -- written as its cron line, which is
// folded for experts and for what the choices can't say. A schedule has one
// of these, or several (SettingCron).

const props = defineProps<{
    line: string;
    editable: boolean;
    // Whether "Once, on a date" may be picked (a workflow's own schedule;
    // a service's reads cron alone)
    once?: boolean;
}>();
const emit = defineEmits<{ set: [line: string] }>();

// ---- one of one's own, picked ----
const plan = computed(() => fromCron(props.line));
// What the simple choices can't say, picked part by part (CronParts); a
// line not even that can say is shown as the line, open
const fields = computed(() => fieldsFromCron(props.line));
const byParts = ref(false);
const partsShown = computed(
    () => fields.value !== null && (byParts.value || plan.value === null),
);
const pickable = computed(
    () =>
        plan.value !== null ||
        fields.value !== null ||
        props.line.trim() === '',
);
const lineOpen = ref(false);
const shown = computed<CronPlan>(() => plan.value ?? plainPlan());

const OFTEN: { value: Often; label: string }[] = [
    { value: 'minutes', label: 'Every few minutes' },
    { value: 'hourly', label: 'Every hour' },
    { value: 'daily', label: 'Every day' },
    { value: 'weekly', label: 'On some days of the week' },
    { value: 'monthly', label: 'Once a month' },
];
const PARTS_CHOICE = 'parts';

function pickOften(picked: string) {
    if (picked === PARTS_CHOICE) {
        byParts.value = true;

        // Nothing yet: a line to start the parts from
        if (fields.value === null) {
            emit('set', toCron(plainPlan()));
        }

        return;
    }

    byParts.value = false;
    change({ often: picked as Often });
}
const MINUTES = Array.from({ length: 12 }, (_, i) => i * 5);
const DATES = Array.from({ length: 28 }, (_, i) => i + 1);
// Monday first, as a week is read
const WEEK = [1, 2, 3, 4, 5, 6, 0];
const two = (n: number) => String(n).padStart(2, '0');

function change(patch: Partial<CronPlan>) {
    emit('set', toCron({ ...shown.value, ...patch }));
}

const toggleDay = (day: number) =>
    change({
        days: shown.value.days.includes(day)
            ? shown.value.days.filter((one) => one !== day)
            : [...shown.value.days, day],
    });

// A time's hour and minute, each a dropdown of its own
const HOURS = Array.from({ length: 24 }, (_, h) => ({
    value: String(h),
    label: `${h}`,
}));
const EVERY_MINUTE = Array.from({ length: 60 }, (_, m) => ({
    value: String(m),
    label: `:${two(m)}`,
}));
</script>

<template>
    <div class="grid gap-2">
        <!-- One's own, picked: how often, which days, what time -->
        <div v-if="pickable" class="grid gap-2 text-xs" data-test="cron-pick">
            <PickOne
                :model-value="partsShown ? PARTS_CHOICE : shown.often"
                :options="[
                    ...OFTEN,
                    ...(once || shown.often === 'once'
                        ? [{ value: 'once', label: 'Once, on a date' }]
                        : []),
                    {
                        value: PARTS_CHOICE,
                        label: 'Pick each part (any schedule)',
                    },
                ]"
                label="How often"
                test="cron-often"
                :disabled="!editable"
                @update:model-value="(picked) => picked && pickOften(picked)"
            />

            <CronParts
                v-if="partsShown && fields"
                :fields="fields"
                :disabled="!editable"
                @set="emit('set', $event)"
            />
            <template v-else>
                <label
                    v-if="shown.often === 'minutes'"
                    class="flex items-center gap-2"
                >
                    Every
                    <PickOne
                        :model-value="String(shown.every)"
                        :options="
                            EVERY.map((n) => ({
                                value: String(n),
                                label: String(n),
                            }))
                        "
                        label="Every how many minutes"
                        test="cron-every"
                        inline
                        :disabled="!editable"
                        @update:model-value="
                            (picked) =>
                                picked && change({ every: Number(picked) })
                        "
                    />
                    minutes
                </label>

                <label
                    v-if="shown.often === 'hourly'"
                    class="flex items-center gap-2"
                >
                    At
                    <PickOne
                        :model-value="String(shown.minute)"
                        :options="
                            MINUTES.map((n) => ({
                                value: String(n),
                                label: `:${two(n)}`,
                            }))
                        "
                        label="Minutes past the hour"
                        test="cron-minute"
                        inline
                        :disabled="!editable"
                        @update:model-value="
                            (picked) =>
                                picked && change({ minute: Number(picked) })
                        "
                    />
                    past each hour
                </label>

                <label
                    v-if="shown.often === 'monthly'"
                    class="flex items-center gap-2"
                >
                    On day
                    <PickOne
                        :model-value="String(shown.date)"
                        :options="
                            DATES.map((n) => ({
                                value: String(n),
                                label: String(n),
                            }))
                        "
                        label="Day of the month"
                        test="cron-date"
                        inline
                        :disabled="!editable"
                        @update:model-value="
                            (picked) =>
                                picked && change({ date: Number(picked) })
                        "
                    />
                    of each month
                </label>

                <!-- Which days: a week's, or only some for minutes and hours -->
                <div
                    v-if="['minutes', 'hourly', 'weekly'].includes(shown.often)"
                    class="flex flex-wrap items-center gap-1"
                    role="group"
                    :aria-label="shown.often === 'weekly' ? 'On' : 'Only on'"
                >
                    <span class="text-muted-foreground mr-1">{{
                        shown.often === 'weekly' ? 'On' : 'Only on'
                    }}</span>
                    <button
                        v-for="day in WEEK"
                        :key="day"
                        type="button"
                        class="rounded border px-1.5 py-0.5"
                        :class="
                            shown.days.includes(day) ||
                            (shown.often === 'weekly' &&
                                !shown.days.length &&
                                day === 1)
                                ? 'bg-primary text-primary-foreground border-transparent'
                                : 'hover:bg-muted'
                        "
                        :aria-pressed="shown.days.includes(day)"
                        :disabled="!editable"
                        :data-day="day"
                        data-test="cron-day"
                        @click="toggleDay(day)"
                    >
                        {{ DAYS[day] }}
                    </button>
                </div>

                <label
                    v-if="shown.often === 'once'"
                    class="flex items-center gap-2"
                >
                    On
                    <DateTimeField
                        :model-value="shown.on"
                        label="On what date"
                        :disabled="!editable"
                        compact
                        data-test="cron-on"
                        @update:model-value="(on) => on && change({ on })"
                    />
                </label>

                <label
                    v-if="
                        ['daily', 'weekly', 'monthly', 'once'].includes(
                            shown.often,
                        )
                    "
                    class="flex items-center gap-2"
                >
                    At
                    <!-- The hour and the minute, each picked: any minute of any hour -->
                    <PickOne
                        :model-value="String(shown.hour)"
                        :options="HOURS"
                        label="At what hour"
                        test="cron-hour"
                        inline
                        :disabled="!editable"
                        @update:model-value="
                            (picked) =>
                                picked && change({ hour: Number(picked) })
                        "
                    />
                    <PickOne
                        :model-value="String(shown.minute)"
                        :options="EVERY_MINUTE"
                        label="At what minute"
                        test="cron-at-minute"
                        inline
                        :disabled="!editable"
                        @update:model-value="
                            (picked) =>
                                picked && change({ minute: Number(picked) })
                        "
                    />
                </label>
            </template>
        </div>

        <!-- The line itself: folded while the choices say it, open when they can't -->
        <details
            :open="lineOpen || !pickable"
            class="text-xs"
            data-test="cron-line"
            @toggle="lineOpen = ($event.target as HTMLDetailsElement).open"
        >
            <summary
                class="text-muted-foreground hover:text-foreground cursor-pointer select-none"
            >
                As a cron line
            </summary>
            <Input
                :model-value="line"
                class="mt-1 font-mono text-xs"
                placeholder="0 9 * * 1-5"
                :disabled="!editable"
                aria-label="Cron line"
                @update:model-value="emit('set', String($event))"
            />
            <p v-if="!pickable" class="text-muted-foreground mt-1">
                This line says more than the choices can, so it is kept as a
                line.
                <button
                    v-if="editable"
                    type="button"
                    class="text-primary underline-offset-2 hover:underline"
                    data-test="cron-pick-instead"
                    @click="emit('set', toCron(plainPlan()))"
                >
                    Pick one instead
                </button>
            </p>
        </details>
    </div>
</template>
