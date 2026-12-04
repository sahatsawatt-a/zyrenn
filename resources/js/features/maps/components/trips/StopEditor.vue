<script setup lang="ts">
import { Trash2 } from '@lucide/vue';
import { ref } from 'vue';
import NumberField from '@/components/common/NumberField.vue';
import { Button } from '@/components/ui/button';
import type { Weekday } from '@/lib/maps';
import { readHours } from '@/features/maps/lib/hours';
import type { TripStop } from '@/features/maps/lib/trip';

// A stop's own settings: how long to stay, what it costs, a note, and its
// opening hours on that day -- typed in where Google has none.

const props = defineProps<{
    stop: TripStop;
    currency: string;
    /** The trip's other currencies, which a stop's cost can be in. */
    currencies?: string[];
    /** The day's weekday, for hours typed in. */
    weekday: Weekday | null;
}>();
const emit = defineEmits<{ remove: []; done: [] }>();

const hours = ref(
    props.weekday ? (props.stop.hours?.[props.weekday] ?? '') : '',
);
const hoursError = ref('');

/** Hours for this weekday -- empty takes them away. */
const saveHours = () => {
    const text = hours.value.trim();

    if (!props.weekday) {
        return true;
    }

    if (text && !readHours(text)) {
        hoursError.value =
            'Try "9 AM–5 PM", "11 AM–2 PM, 5–10 PM", "Closed" or "Open 24 hours".';

        return false;
    }

    const kept = { ...props.stop.hours };

    if (text) {
        kept[props.weekday] = text;
    } else {
        delete kept[props.weekday];
    }

    props.stop.hours = Object.keys(kept).length ? kept : null;

    return true;
};

/** The time it is booked for; with none, it isn't until any either. */
const setBooked = (at?: string, until?: string) => {
    props.stop.at = at || undefined;
    props.stop.until = (at && until) || undefined;
};

const done = () => {
    if (saveHours()) {
        emit('done');
    }
};

const field =
    'h-8 w-full rounded-md border bg-background px-2 text-sm dark:bg-input/30';
</script>

<template>
    <form class="space-y-3" data-test="stop-form" @submit.prevent="done">
        <div class="truncate text-sm font-medium">{{ stop.name }}</div>
        <div class="grid grid-cols-2 gap-2">
            <div class="text-muted-foreground space-y-1 text-xs">
                <span class="block">Stay (min)</span>
                <NumberField
                    :model-value="stop.minutes"
                    label="Stay in minutes"
                    :min="0"
                    :step="15"
                    compact
                    class="w-full"
                    data-test="stop-minutes"
                    @update:model-value="stop.minutes = $event ?? 0"
                />
            </div>
            <div
                v-if="!stop.rest"
                class="text-muted-foreground space-y-1 text-xs"
            >
                <span class="flex items-center gap-1"
                    >Cost
                    <select
                        v-if="currencies?.length"
                        class="bg-background rounded border px-1 text-xs"
                        aria-label="Its currency"
                        data-test="stop-currency"
                        :value="stop.currency || currency"
                        @change="
                            stop.currency =
                                ($event.target as HTMLSelectElement).value ===
                                currency
                                    ? undefined
                                    : ($event.target as HTMLSelectElement).value
                        "
                    >
                        <option
                            v-for="one in [currency, ...currencies]"
                            :key="one"
                            :value="one"
                        >
                            {{ one }}
                        </option>
                    </select>
                    <template v-else>({{ currency }})</template></span
                >
                <NumberField
                    :model-value="stop.cost"
                    label="Cost"
                    :min="0"
                    :step="0.01"
                    compact
                    class="w-full"
                    data-test="stop-cost"
                    @update:model-value="stop.cost = $event ?? 0"
                />
            </div>
        </div>
        <label
            v-if="!stop.rest && weekday"
            class="text-muted-foreground block space-y-1 text-xs"
        >
            <span class="capitalize">{{ weekday }}</span> hours
            <input
                v-model="hours"
                :placeholder="
                    stop.hours === undefined
                        ? 'Not looked up -- e.g. 9 AM–5 PM'
                        : 'e.g. 9 AM–5 PM, or Closed'
                "
                :class="field"
                data-test="hours-input"
            />
            <span v-if="hoursError" class="text-destructive block">{{
                hoursError
            }}</span>
        </label>
        <fieldset
            v-if="!stop.rest"
            class="text-muted-foreground space-y-1 text-xs"
        >
            <legend>Booked for (the day waits for it)</legend>
            <div class="flex items-center gap-2">
                <input
                    type="time"
                    :value="stop.at ?? ''"
                    :class="field"
                    aria-label="Booked from"
                    data-test="stop-at"
                    @change="
                        setBooked(
                            ($event.target as HTMLInputElement).value,
                            stop.until,
                        )
                    "
                />
                to
                <input
                    type="time"
                    :value="stop.until ?? ''"
                    :disabled="!stop.at"
                    :class="field"
                    class="disabled:opacity-50"
                    aria-label="Booked until, if it can be come to for a while"
                    data-test="stop-until"
                    @change="
                        setBooked(
                            stop.at,
                            ($event.target as HTMLInputElement).value,
                        )
                    "
                />
            </div>
            <span v-if="stop.at && !stop.until" class="block"
                >Add an end if you can arrive any time until then.</span
            >
        </fieldset>
        <label
            v-if="!stop.rest"
            class="text-muted-foreground block space-y-1 text-xs"
        >
            Note
            <textarea
                v-model="stop.note"
                rows="2"
                class="bg-background dark:bg-input/30 w-full resize-none rounded-md border px-2 py-1.5 text-sm"
                placeholder="Tickets at gate 2, closes early on Sundays…"
            />
        </label>
        <div class="flex items-center gap-2">
            <Button size="sm" type="submit" data-test="stop-done">Done</Button>
            <button
                type="button"
                class="text-muted-foreground hover:text-destructive ml-auto flex items-center gap-1 text-xs"
                data-test="stop-remove"
                @click="emit('remove')"
            >
                <Trash2 class="size-3.5" /> Remove
            </button>
        </div>
    </form>
</template>
