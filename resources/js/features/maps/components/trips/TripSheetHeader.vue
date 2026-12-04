<script setup lang="ts">
import { AlertTriangle, Plus, Settings2 } from '@lucide/vue';
import { useNow } from '@vueuse/core';
import { computed, nextTick, ref, watch } from 'vue';
import BottomSheet from '@/components/common/BottomSheet.vue';
import { Dialog } from '@/components/ui/dialog';
import type { TripPlan } from '@/features/maps/composables/useTripPlan';
import { formatMoney } from '@/features/maps/lib/format';
import { timeAt } from '@/features/maps/lib/gap';
import { nowIn, nowWords } from '@/features/maps/lib/now';
import { addDays, dateOn } from '@/features/maps/lib/trip';
import { routedMode } from '@/features/maps/lib/ways';

// The top of a trip's sheet on a phone, there at every height: the day and
// what is next in it, and the days as tiles. What belongs to the whole trip
// -- its name, flights, hotels, settings -- is behind one button.

const props = defineProps<{ plan: TripPlan; editable: boolean }>();

const details = ref(false);
const now = useNow({ interval: 30_000 });
const today = computed(() => dateOn(now.value));

const days = computed(() =>
    props.plan.trip.days.map((day, index) => {
        const date = addDays(props.plan.trip.startDate, index);
        const at = new Date(`${date}T00:00:00`);

        return {
            id: day.id,
            index,
            date,
            weekday: at.toLocaleDateString(undefined, { weekday: 'short' }),
            number: at.getDate(),
            long: at.toLocaleDateString(undefined, {
                weekday: 'long',
                day: 'numeric',
                month: 'short',
            }),
            planned: day.stops.some((stop) => !stop.rest),
        };
    }),
);
const chosen = computed(() =>
    days.value.find((day) => day.id === props.plan.selectedDayId.value),
);
const isToday = computed(() => chosen.value?.date === today.value);

/** On the day itself, what is next; before it, the day in brief. */
const line = computed(() => {
    const { plan } = props;

    if (!chosen.value) {
        const cost =
            plan.trip.days.reduce(
                (sum, day) => sum + plan.timelineOf(day.id).cost,
                0,
            ) +
            plan.trip.stays.reduce(
                (sum, stay) => sum + (Number(stay.cost) || 0),
                0,
            );

        return {
            what: `${days.value.length} ${days.value.length === 1 ? 'day' : 'days'}`,
            how: cost ? formatMoney(plan.trip.currency, cost) : '',
        };
    }

    const day = plan.dayOf(chosen.value.id)!;
    const timeline = plan.timelineOf(day.id);

    if (isToday.value) {
        const next = nowIn(
            timeline.rows,
            now.value.getHours() * 60 + now.value.getMinutes(),
        );

        if (next) {
            return nowWords(
                next,
                (leg) => leg.manual?.mode ?? routedMode(leg, day.mode),
            );
        }
    }

    const places = day.stops.filter((stop) => !stop.rest).length;
    const first = timeline.rows.find((row) => row.kind === 'leg');

    return {
        what: places
            ? `${places} ${places === 1 ? 'place' : 'places'}`
            : timeline.lands
              ? `Lands ${timeline.lands}`
              : 'Nothing planned yet',
        how: [
            first && first.takes !== null && !timeline.lands
                ? `leave ${timeAt(first.leaves)}`
                : '',
            timeline.rows.length ? `ends ${timeline.ends}` : '',
        ]
            .filter(Boolean)
            .join(' · '),
    };
});

const wrong = computed(() =>
    ['error', 'conflict'].includes(props.plan.status.value),
);

// The day chosen, here or on the map, is brought into the row
const strip = ref<HTMLElement | null>(null);
watch(
    () => props.plan.selectedDayId.value,
    async () => {
        await nextTick();
        const tile = strip.value?.querySelector<HTMLElement>(
            '[aria-pressed="true"]',
        );

        if (tile && strip.value) {
            strip.value.scrollTo({
                left:
                    tile.offsetLeft -
                    (strip.value.clientWidth - tile.offsetWidth) / 2,
                behavior: 'smooth',
            });
        }
    },
    { immediate: true, flush: 'post' },
);

const TILE =
    'flex h-13 min-w-11 shrink-0 flex-col items-center justify-center rounded-xl px-1.5 text-[11px] leading-tight';
</script>

<template>
    <div data-test="trip-sheet-header">
        <div class="flex items-start gap-2">
            <div class="min-w-0 flex-1" data-test="sheet-day">
                <h2 class="flex items-center gap-2 text-base font-semibold">
                    <span class="truncate">{{
                        chosen ? chosen.long : plan.title.value || 'All days'
                    }}</span>
                    <span
                        v-if="isToday"
                        class="bg-primary text-primary-foreground shrink-0 rounded-full px-2 py-0.5 text-[11px]"
                        >Today</span
                    >
                </h2>
                <p class="text-sm" data-test="sheet-line">
                    <span
                        :class="
                            isToday
                                ? 'block truncate font-medium'
                                : 'text-muted-foreground'
                        "
                        >{{ line.what }}</span
                    ><span
                        v-if="line.how"
                        class="text-muted-foreground"
                        :class="isToday && 'block truncate'"
                        >{{ isToday ? line.how : ` · ${line.how}` }}</span
                    >
                </p>
            </div>
            <button
                type="button"
                class="flex h-10 shrink-0 items-center gap-1.5 rounded-full border px-3 text-sm"
                :class="
                    wrong
                        ? 'border-destructive text-destructive'
                        : 'active:bg-accent'
                "
                data-test="trip-details"
                @click="details = true"
            >
                <AlertTriangle v-if="wrong" class="size-4" />
                <Settings2 v-else class="size-4" />
                {{ wrong ? 'Not saved' : 'Trip' }}
            </button>
        </div>

        <!-- (it scrolls, so it says for itself that only sideways is its own:
        pulled up or down, it is the sheet) -->
        <div
            ref="strip"
            class="relative -mx-4 mt-2 flex touch-pan-x [scrollbar-width:none] gap-1 overflow-x-auto px-4"
            data-test="days"
        >
            <button
                type="button"
                :class="[
                    TILE,
                    plan.selectedDayId.value === null
                        ? 'bg-accent text-foreground font-semibold'
                        : 'text-muted-foreground',
                ]"
                :aria-pressed="plan.selectedDayId.value === null"
                data-test="day-all"
                @click="plan.selectedDayId.value = null"
            >
                All
            </button>
            <button
                v-for="day in days"
                :key="day.id"
                type="button"
                :class="[
                    TILE,
                    plan.selectedDayId.value === day.id
                        ? 'text-white'
                        : 'text-muted-foreground',
                    day.date === today &&
                        plan.selectedDayId.value !== day.id &&
                        'ring-primary ring-1 ring-inset',
                ]"
                :style="
                    plan.selectedDayId.value === day.id
                        ? { background: plan.colorOf(day.id) }
                        : undefined
                "
                :aria-pressed="plan.selectedDayId.value === day.id"
                :aria-label="`Day ${day.index + 1}, ${day.long}`"
                :data-test="`day-${day.index + 1}`"
                @click="plan.selectedDayId.value = day.id"
            >
                {{ day.weekday }}
                <span
                    class="text-base font-semibold"
                    :class="
                        plan.selectedDayId.value !== day.id && 'text-foreground'
                    "
                    >{{ day.number }}</span
                >
                <!-- Whether there is anything on it yet -->
                <span
                    class="mt-0.5 size-1.5 rounded-full"
                    :style="{
                        background: !day.planned
                            ? 'transparent'
                            : plan.selectedDayId.value === day.id
                              ? 'white'
                              : plan.colorOf(day.id),
                    }"
                />
            </button>
            <button
                v-if="editable"
                type="button"
                :class="[TILE, 'text-muted-foreground']"
                aria-label="Add a day"
                data-test="add-day"
                @click="plan.addDay()"
            >
                <Plus class="size-4" />
            </button>
        </div>

        <Dialog v-model:open="details">
            <BottomSheet
                title="The whole trip"
                description="Its name, flights, hotels and settings"
                data-test="trip-details-sheet"
            >
                <slot name="details" />
            </BottomSheet>
        </Dialog>
    </div>
</template>
