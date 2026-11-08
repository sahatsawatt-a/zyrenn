<script setup lang="ts">
import { watchDebounced } from '@vueuse/core';
import { computed, ref } from 'vue';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import CronParts from '@/features/workflow/components/editor/CronParts.vue';
import PickOne from '@/features/workflow/components/editor/PickOne.vue';
import type { Setting } from '@/features/workflow/types';
import { fieldsFromCron } from '@/lib/cronFields';
import { DAYS, EVERY, fromCron, plainPlan, toCron } from '@/lib/cronPlan';
import type { CronPlan, Often } from '@/lib/cronPlan';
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

// ---- one of one's own, picked ----
const plan = computed(() => fromCron(String(props.value ?? '')));
// What the simple choices can't say, picked part by part (CronParts); a
// line not even that can say is shown as the line, open
const fields = computed(() => fieldsFromCron(String(props.value ?? '')));
const byParts = ref(false);
const partsShown = computed(
    () => fields.value !== null && (byParts.value || plan.value === null),
);
const pickable = computed(
    () =>
        plan.value !== null ||
        fields.value !== null ||
        String(props.value ?? '').trim() === '',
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
    ownCron.value = true;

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

// Picked here, it stays here -- even when it comes out as a usual one
function change(patch: Partial<CronPlan>) {
    ownCron.value = true;
    emit('set', toCron({ ...shown.value, ...patch }));
}

const toggleDay = (day: number) =>
    change({
        days: shown.value.days.includes(day)
            ? shown.value.days.filter((one) => one !== day)
            : [...shown.value.days, day],
    });

function setTime(text: string) {
    const [hour, minute] = text.split(':').map(Number);

    if (Number.isFinite(hour) && Number.isFinite(minute)) {
        change({ hour, minute });
    }
}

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
        <!-- One's own, picked: how often, which days, what time -->
        <div
            v-if="cronMode === OWN_CRON && pickable"
            class="grid gap-2 text-xs"
            data-test="cron-pick"
        >
            <select
                :value="partsShown ? PARTS_CHOICE : shown.often"
                class="border-input bg-background h-8 rounded-md border px-2"
                aria-label="How often"
                :disabled="!editable"
                data-test="cron-often"
                @change="pickOften(($event.target as HTMLSelectElement).value)"
            >
                <option
                    v-for="one in OFTEN"
                    :key="one.value"
                    :value="one.value"
                >
                    {{ one.label }}
                </option>
                <option :value="PARTS_CHOICE">
                    Pick each part (any schedule)
                </option>
            </select>

            <CronParts
                v-if="partsShown && fields"
                :fields="fields"
                :disabled="!editable"
                @set="
                    ownCron = true;
                    emit('set', $event);
                "
            />
            <template v-else>
                <label
                    v-if="shown.often === 'minutes'"
                    class="flex items-center gap-2"
                >
                    Every
                    <select
                        :value="shown.every"
                        class="border-input bg-background h-8 rounded-md border px-2"
                        aria-label="Every how many minutes"
                        :disabled="!editable"
                        data-test="cron-every"
                        @change="
                            change({
                                every: Number(
                                    ($event.target as HTMLSelectElement).value,
                                ),
                            })
                        "
                    >
                        <option v-for="n in EVERY" :key="n" :value="n">
                            {{ n }}
                        </option>
                    </select>
                    minutes
                </label>

                <label
                    v-if="shown.often === 'hourly'"
                    class="flex items-center gap-2"
                >
                    At
                    <select
                        :value="shown.minute"
                        class="border-input bg-background h-8 rounded-md border px-2"
                        aria-label="Minutes past the hour"
                        :disabled="!editable"
                        data-test="cron-minute"
                        @change="
                            change({
                                minute: Number(
                                    ($event.target as HTMLSelectElement).value,
                                ),
                            })
                        "
                    >
                        <option v-for="n in MINUTES" :key="n" :value="n">
                            :{{ two(n) }}
                        </option>
                    </select>
                    past each hour
                </label>

                <label
                    v-if="shown.often === 'monthly'"
                    class="flex items-center gap-2"
                >
                    On day
                    <select
                        :value="shown.date"
                        class="border-input bg-background h-8 rounded-md border px-2"
                        aria-label="Day of the month"
                        :disabled="!editable"
                        data-test="cron-date"
                        @change="
                            change({
                                date: Number(
                                    ($event.target as HTMLSelectElement).value,
                                ),
                            })
                        "
                    >
                        <option v-for="n in DATES" :key="n" :value="n">
                            {{ n }}
                        </option>
                    </select>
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
                    v-if="['daily', 'weekly', 'monthly'].includes(shown.often)"
                    class="flex items-center gap-2"
                >
                    At
                    <input
                        type="time"
                        step="300"
                        :value="`${two(shown.hour)}:${two(shown.minute)}`"
                        class="border-input bg-background h-8 rounded-md border px-2"
                        aria-label="At what time"
                        :disabled="!editable"
                        data-test="cron-time"
                        @change="
                            setTime(($event.target as HTMLInputElement).value)
                        "
                    />
                </label>
            </template>
        </div>

        <!-- The line itself: folded while the choices say it, open when they can't -->
        <details
            v-if="cronMode === OWN_CRON"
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
                :model-value="String(value ?? '')"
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
