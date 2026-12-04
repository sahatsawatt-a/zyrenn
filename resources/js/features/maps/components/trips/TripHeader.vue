<script setup lang="ts">
import {
    AlertTriangle,
    BedDouble,
    CalendarPlus,
    Check,
    CloudOff,
    CopyPlus,
    LoaderCircle,
    Plane,
    Route,
    Settings2,
} from '@lucide/vue';
import { router } from '@inertiajs/vue3';
import { computed, reactive, ref } from 'vue';
import { toast } from 'vue-sonner';
import DateTimeField from '@/components/common/DateTimeField.vue';
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from '@/components/ui/popover';
import { tripCalendar } from '@/features/maps/lib/calendar';
import { tripToGpx } from '@/features/maps/lib/gpx';
import type { Avoid } from '@/lib/maps';
import { formatMoney } from '@/features/maps/lib/format';
import FlightsDialog from './FlightsDialog.vue';
import HotelsDialog from './HotelsDialog.vue';
import type { TripPlan } from '@/features/maps/composables/useTripPlan';
import { addDays, shortDate, timeIn } from '@/features/maps/lib/trip';
import { copy as copyTrip } from '@/routes/trips';

// The top of the trip panel: what it's called, when, what it costs, whether
// it's saved -- and the flights, hotels and settings, each a click away.

const props = defineProps<{
    plan: TripPlan;
    near: () => { lat: number; lng: number };
    editable: boolean;
    /** The trip's ref_id: what keeps its calendar events apart from another trip's. */
    tripRef?: string;
}>();

const flights = ref(false);

// A copy beside it, as it is now: what is changing is saved first, then the
// copy opens as a page of its own -- its plan, not this one's
async function makeCopy() {
    if (!props.tripRef) {
        return;
    }

    await props.plan.flush();

    if (props.plan.status.value === 'error') {
        toast.error(
            'Couldn’t save the latest changes, so the copy would be out of date.',
        );

        return;
    }

    router.post(copyTrip.url(props.tripRef), {}, { preserveState: false });
}
const hotels = ref(false);

const dates = computed(() => {
    const { startDate, days } = props.plan.trip;
    const last = addDays(startDate, days.length - 1);
    const year = new Date(`${startDate}T00:00:00`).getFullYear();

    return days.length > 1
        ? `${shortDate(startDate)} – ${shortDate(last)} ${year}`
        : `${shortDate(startDate)} ${year}`;
});

// Every day's stops and fares, and every hotel once -- as TripDocument::totals counts it
const cost = computed(
    () =>
        props.plan.trip.days.reduce(
            (sum, day) => sum + props.plan.timelineOf(day.id).cost,
            0,
        ) +
        props.plan.trip.stays.reduce(
            (sum, stay) => sum + (Number(stay.cost) || 0),
            0,
        ),
);

// What the whole trip may cost, and how far past it the costs are
const budget = computed(() => Number(props.plan.trip.budget) || 0);
const over = computed(() =>
    budget.value ? Math.max(0, cost.value - budget.value) : 0,
);

// Empty, nothing or less: no budget at all
// The budget's and the currencies' folds: open from the start when the trip
// has one, then as the person leaves them. Bound straight to whether it has
// one, a fold opened to type the first budget snapped shut again on the
// page's next redraw -- with routes coming in, often at once (#196)
const folds = reactive({
    budget: Boolean(props.plan.trip.budget),
    rates: (props.plan.trip.rates ?? []).length > 0,
});
const folded = (which: 'budget' | 'rates', event: Event) => {
    folds[which] = (event.target as HTMLDetailsElement).open;
};

const setBudget = (event: Event) => {
    const value = Number((event.target as HTMLInputElement).value);

    props.plan.trip.budget = value > 0 ? value : null;
};

const flightLabel = computed(() => {
    const { arrival, departure } = props.plan.trip;
    const parts = [
        arrival.airport && arrival.at
            ? `in ${shortDate(arrival.at)} ${timeIn(arrival.at)}`
            : '',
        departure.airport && departure.at
            ? `out ${shortDate(departure.at)} ${timeIn(departure.at)}`
            : '',
    ].filter(Boolean);

    return parts.join(' · ') || 'Add flights';
});

// The whole trip for a calendar app: each stop at its worked-out time, the
// flights and the hotel nights, as one .ics file
const toCalendar = () => {
    const { plan } = props;
    const title = plan.title.value || 'Trip';
    const days = plan.trip.days.map((day) => ({
        date: plan.endsOf(day).date,
        rows: plan.timelineOf(day.id).rows,
    }));
    save(
        tripCalendar(title, plan.trip, days, undefined, props.tripRef),
        'text/calendar',
        'ics',
    );
};

// A file of the trip, named after it
const save = (text: string, type: string, extension: string) => {
    const title = props.plan.title.value || 'Trip';
    const link = document.createElement('a');

    link.href = URL.createObjectURL(new Blob([text], { type }));
    link.download = `${title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'trip'}.${extension}`;
    link.click();
    // Let go of the file once the browser has taken it
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
};

// The whole trip for a GPS or navigation app: each stop as a waypoint of its
// day, the hotels and airports, and each day's routed way as a track
const toGpx = () => {
    const { plan } = props;
    const { trip } = plan;
    const extra = [
        ...[trip.arrival.airport, trip.departure.airport].flatMap((one) =>
            one
                ? [
                      {
                          name: one.name,
                          lat: one.lat,
                          lng: one.lng,
                          type: 'Airport',
                      },
                  ]
                : [],
        ),
        ...trip.stays.map((stay) => ({
            name: stay.place.name,
            lat: stay.place.lat,
            lng: stay.place.lng,
            type: 'Hotel',
        })),
    ];
    const days = trip.days.map((day, i) => ({
        name: `Day ${i + 1}`,
        date: plan.endsOf(day).date,
        stops: day.stops
            .filter((stop) => !stop.rest)
            .map((stop) => ({
                name: stop.name,
                lat: stop.lat,
                lng: stop.lng,
                note: stop.note,
                address: stop.address,
            })),
        // The ride in from the airport, the day's way, the ride out
        lines: [`${day.id}:in`, day.id, `${day.id}:out`].flatMap((key) => {
            const line = plan.routes[key]?.route?.line;

            return line?.length ? [line] : [];
        }),
    }));

    save(
        tripToGpx(plan.title.value || 'Trip', days, extra),
        'application/gpx+xml',
        'gpx',
    );
};

// What the trip's routes keep off, kept with the trip
const AVOIDS: { id: Avoid; label: string }[] = [
    { id: 'tolls', label: 'Tolls' },
    { id: 'highways', label: 'Motorways' },
    { id: 'ferries', label: 'Ferries' },
];
const toggleAvoid = (one: Avoid) => {
    const now = props.plan.trip.avoid ?? [];

    props.plan.trip.avoid = now.includes(one)
        ? now.filter((each) => each !== one)
        : [...now, one];
};

const field =
    'h-9 w-full rounded-md border bg-background px-2 text-sm dark:bg-input/30 dark:[color-scheme:dark]';
</script>

<template>
    <div class="space-y-2" data-test="trip-header">
        <div class="flex items-center gap-2">
            <input
                v-model="plan.title.value"
                :readonly="!editable"
                class="hover:bg-accent/60 focus:bg-accent -mx-1 min-w-0 flex-1 rounded px-1 text-lg font-semibold outline-none"
                aria-label="Trip name"
                data-test="trip-title"
            />
            <span
                class="flex shrink-0 items-center gap-1 text-xs"
                :class="
                    plan.status.value === 'error' ||
                    plan.status.value === 'conflict'
                        ? 'text-destructive'
                        : 'text-muted-foreground'
                "
                data-test="save-status"
                :data-status="plan.status.value"
            >
                <template v-if="!editable">View only</template>
                <template v-else-if="plan.status.value === 'saving'"
                    ><LoaderCircle class="size-3 animate-spin" />
                    Saving</template
                >
                <template v-else-if="plan.status.value === 'unsaved'"
                    >Unsaved</template
                >
                <template v-else-if="plan.status.value === 'saved'"
                    ><Check class="size-3" /> Saved</template
                >
                <template v-else-if="plan.status.value === 'conflict'"
                    ><AlertTriangle class="size-3" /> Changed
                    elsewhere</template
                >
                <button
                    v-else
                    type="button"
                    class="flex items-center gap-1 hover:underline"
                    @click="plan.retry()"
                >
                    <CloudOff class="size-3" /> Not saved -- retry
                </button>
            </span>
        </div>
        <div
            class="text-muted-foreground flex items-center justify-between text-xs"
        >
            <span
                >{{ dates }} · {{ plan.trip.days.length }}
                {{ plan.trip.days.length === 1 ? 'day' : 'days' }}</span
            >
            <span class="text-foreground font-medium" data-test="trip-cost"
                >{{
                    cost
                        ? formatMoney(plan.trip.currency, cost)
                        : 'No costs yet'
                }}<span
                    v-if="budget"
                    class="text-muted-foreground font-normal"
                    data-test="trip-budget"
                >
                    of {{ formatMoney(plan.trip.currency, budget) }}</span
                ></span
            >
        </div>
        <!-- Against its budget, when it has one: red once past it -->
        <div v-if="budget" class="flex items-center gap-2 text-xs">
            <div
                class="bg-muted h-1 flex-1 overflow-hidden rounded-full"
                role="meter"
                aria-label="Spent of the budget"
                :aria-valuenow="Math.round(cost)"
                aria-valuemin="0"
                :aria-valuemax="budget"
                data-test="trip-budget-bar"
            >
                <div
                    class="h-full rounded-full"
                    :class="over > 0 ? 'bg-destructive' : 'bg-primary'"
                    :style="{
                        width: `${Math.min(100, (cost / budget) * 100)}%`,
                    }"
                />
            </div>
            <span
                v-if="over > 0"
                class="text-destructive shrink-0"
                data-test="trip-over"
                >{{ formatMoney(plan.trip.currency, over) }} over</span
            >
            <span
                v-else
                class="text-muted-foreground shrink-0"
                data-test="trip-left"
                >{{ formatMoney(plan.trip.currency, budget - cost) }} left</span
            >
        </div>

        <div class="flex flex-wrap gap-1.5">
            <button
                type="button"
                class="hover:bg-accent flex min-w-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs max-md:min-h-11 max-md:w-full max-md:rounded-lg max-md:px-3 max-md:text-left max-md:text-sm"
                data-test="open-flights"
                @click="flights = true"
            >
                <Plane class="size-3.5 shrink-0 text-sky-600" />
                <span class="truncate">{{ flightLabel }}</span>
            </button>
            <button
                type="button"
                class="hover:bg-accent flex min-w-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs max-md:min-h-11 max-md:w-full max-md:rounded-lg max-md:px-3 max-md:text-left max-md:text-sm"
                data-test="open-hotels"
                @click="hotels = true"
            >
                <BedDouble class="size-3.5 shrink-0" />
                <span class="truncate max-md:whitespace-normal">
                    {{
                        plan.trip.stays.length
                            ? plan.trip.stays
                                  .map((stay) => stay.place.name)
                                  .join(', ')
                            : 'Add a hotel'
                    }}
                </span>
            </button>
            <Popover>
                <PopoverTrigger as-child>
                    <button
                        type="button"
                        class="hover:bg-accent flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs max-md:min-h-11 max-md:w-full max-md:rounded-lg max-md:px-3 max-md:text-sm"
                        data-test="open-settings"
                    >
                        <Settings2 class="size-3.5" />
                        <span class="md:hidden"
                            >Dates, money, routes and files</span
                        >
                        <span class="max-md:hidden">Trip</span>
                    </button>
                </PopoverTrigger>
                <PopoverContent align="start" class="w-64 space-y-3">
                    <fieldset :disabled="!editable" class="space-y-3">
                        <div
                            class="text-muted-foreground block space-y-1 text-xs"
                        >
                            <span class="block">First day</span>
                            <DateTimeField
                                v-model="plan.trip.startDate"
                                label="First day"
                                :disabled="!editable"
                                compact
                                data-test="start-date"
                            />
                            <span class="block"
                                >Hotels and flights move with it.</span
                            >
                        </div>
                        <label
                            class="text-muted-foreground block space-y-1 text-xs"
                        >
                            Currency
                            <input
                                v-model="plan.trip.currency"
                                maxlength="8"
                                :class="field"
                                placeholder="¥, $, €, THB…"
                            />
                        </label>
                        <!-- Folded until wanted: what the whole trip may cost -->
                        <details
                            class="text-muted-foreground text-xs"
                            data-test="trip-budget-fold"
                            :open="folds.budget"
                            @toggle="folded('budget', $event)"
                        >
                            <summary class="cursor-pointer">Budget</summary>
                            <input
                                :value="plan.trip.budget ?? ''"
                                type="number"
                                min="0"
                                step="any"
                                inputmode="decimal"
                                :class="field"
                                class="mt-1"
                                placeholder="None"
                                aria-label="Budget for the whole trip"
                                data-test="trip-budget-input"
                                @change="setBudget"
                            />
                            <span class="mt-1 block"
                                >For the whole trip, in its currency. Empty for
                                none.</span
                            >
                        </details>
                        <!-- Folded until wanted: costs in other currencies -->
                        <details
                            class="text-muted-foreground text-xs"
                            data-test="trip-rates"
                            :open="folds.rates"
                            @toggle="folded('rates', $event)"
                        >
                            <summary class="cursor-pointer">
                                Other currencies
                            </summary>
                            <div
                                v-for="(one, at) in plan.trip.rates ?? []"
                                :key="at"
                                class="mt-1 flex items-center gap-1"
                            >
                                1
                                <input
                                    v-model="one.currency"
                                    maxlength="8"
                                    placeholder="฿"
                                    class="bg-background h-7 w-12 rounded-md border px-1.5"
                                    :data-test="`trip-rate-currency-${at}`"
                                />
                                =
                                <input
                                    v-model.number="one.rate"
                                    type="number"
                                    min="0"
                                    step="any"
                                    class="bg-background h-7 w-20 rounded-md border px-1.5"
                                    :data-test="`trip-rate-${at}`"
                                />
                                {{ plan.trip.currency }}
                                <button
                                    type="button"
                                    class="hover:text-destructive ml-auto"
                                    :aria-label="`Take ${one.currency || 'this currency'} away`"
                                    @click="
                                        plan.trip.rates = (
                                            plan.trip.rates ?? []
                                        ).filter((_, index) => index !== at)
                                    "
                                >
                                    ×
                                </button>
                            </div>
                            <button
                                type="button"
                                class="hover:text-foreground mt-1"
                                data-test="trip-rate-add"
                                @click="
                                    plan.trip.rates = [
                                        ...(plan.trip.rates ?? []),
                                        { currency: '', rate: 1 },
                                    ]
                                "
                            >
                                + A currency, at what one is in
                                {{ plan.trip.currency || 'the trip’s' }}
                            </button>
                            <span class="block"
                                >A stop's cost can then be in it; totals are in
                                the trip's own.</span
                            >
                        </details>
                        <div class="text-muted-foreground space-y-1 text-xs">
                            <span class="block">Routes keep off</span>
                            <div class="flex flex-wrap gap-1.5">
                                <button
                                    v-for="one in AVOIDS"
                                    :key="one.id"
                                    type="button"
                                    class="rounded-full border px-2.5 py-0.5"
                                    :class="
                                        (plan.trip.avoid ?? []).includes(one.id)
                                            ? 'bg-primary text-primary-foreground border-transparent'
                                            : 'hover:bg-accent'
                                    "
                                    :aria-pressed="
                                        (plan.trip.avoid ?? []).includes(one.id)
                                    "
                                    :data-test="`trip-avoid-${one.id}`"
                                    @click="toggleAvoid(one.id)"
                                >
                                    {{ one.label }}
                                </button>
                            </div>
                            <span class="block"
                                >Tolls and motorways by car; ferries any
                                way.</span
                            >
                        </div>
                    </fieldset>
                    <button
                        type="button"
                        class="hover:bg-accent flex w-full items-center gap-2 rounded-md border px-2 py-1.5 text-xs"
                        data-test="trip-calendar"
                        @click="toCalendar"
                    >
                        <CalendarPlus class="size-3.5" />
                        Add to a calendar (.ics)
                    </button>
                    <button
                        type="button"
                        class="hover:bg-accent flex w-full items-center gap-2 rounded-md border px-2 py-1.5 text-xs"
                        data-test="trip-gpx"
                        @click="toGpx"
                    >
                        <Route class="size-3.5" />
                        For a GPS or maps app (.gpx)
                    </button>
                    <button
                        v-if="editable && tripRef"
                        type="button"
                        class="hover:bg-accent flex w-full items-center gap-2 rounded-md border px-2 py-1.5 text-xs"
                        data-test="trip-make-copy"
                        @click="makeCopy"
                    >
                        <CopyPlus class="size-3.5" />
                        Make a copy
                    </button>
                </PopoverContent>
            </Popover>
            <!-- What the page showing the trip adds to this row -->
            <slot name="more" />
        </div>

        <FlightsDialog
            v-model:open="flights"
            :plan="plan"
            :near="near"
            :editable="editable"
        />
        <HotelsDialog
            v-model:open="hotels"
            :plan="plan"
            :near="near"
            :editable="editable"
        />
    </div>
</template>
