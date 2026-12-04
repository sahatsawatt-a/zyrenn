<script setup lang="ts">
import { Check, ChevronRight, ExternalLink, LoaderCircle } from '@lucide/vue';
import { computed } from 'vue';
import type { Avoid, TravelMode, Weekday } from '@/lib/maps';
import { openedInApp } from '@/lib/amap';
import { useLegWays } from '@/features/maps/composables/useLegWays';
import {
    formatDistance,
    formatDuration,
    formatMoney,
    legMode,
} from '@/features/maps/lib/format';
import { trainHours } from '@/features/maps/lib/estimates';
import type { Due } from '@/features/maps/lib/gap';
import { gapOf, gapWords, timeAt } from '@/features/maps/lib/gap';
import type { LegOverride, LegRow } from '@/features/maps/lib/trip';
import { transitLinks } from '@/features/maps/lib/trip';
import type { Way } from '@/features/maps/lib/ways';
import { chooseWay, routedMode, waysOf } from '@/features/maps/lib/ways';

// The ways one could take for a leg, side by side: how long each takes, when
// it gets there, and how that sits with a time to be there. Pressed, a way is
// the one the day goes by.

const props = defineProps<{
    row: LegRow;
    /** How the day goes when nothing is chosen. */
    mode: TravelMode;
    currency: string;
    avoid?: Avoid[];
    /** The day's, whose rush hours a car drives in. */
    weekday: Weekday | null;
    /** A time to be at the end of it, if there is one. */
    due?: Due;
    editable: boolean;
}>();
const emit = defineEmits<{
    choose: [leg: LegOverride | null];
    metro: [];
}>();

const { found, waiting, missing } = useLegWays(
    props.row.from,
    props.row.to,
    props.avoid,
);

const ways = computed(() =>
    waysOf(props.row, props.mode, found, props.weekday, props.due),
);
const links = computed(() => transitLinks(props.row.from, props.row.to));

// Set off in time for a time, one is there then
const there = (way: Way) =>
    way.waits && props.due ? props.due.from : way.leaves + way.minutes;
const gap = (way: Way) =>
    props.due ? gapWords(gapOf(props.due, there(way), way.minutes)) : undefined;

const choose = (way: Way) =>
    emit(
        'choose',
        chooseWay(props.row.manual, way, routedMode(props.row, props.mode)),
    );

const tones = {
    wait: 'text-amber-700 dark:text-amber-300',
    ok: 'text-emerald-700 dark:text-emerald-300',
    late: 'text-destructive',
};
</script>

<template>
    <div
        class="bg-background mt-1 w-full overflow-hidden rounded-lg border text-xs"
        data-test="leg-ways-list"
    >
        <div
            role="radiogroup"
            :aria-label="`Ways from ${row.from.name} to ${row.to.name}`"
        >
            <button
                v-for="(way, index) in ways"
                :key="index"
                type="button"
                role="radio"
                :aria-checked="way.chosen"
                :disabled="!editable"
                class="grid w-full grid-cols-[1.25rem_1fr_auto_1rem] items-center gap-x-2 border-b px-2.5 py-2 text-left"
                :class="[
                    way.chosen
                        ? 'bg-primary/10'
                        : editable && 'hover:bg-muted/60',
                ]"
                :data-test="`way-${way.mode}`"
                @click="choose(way)"
            >
                <component
                    :is="legMode(way.mode).icon"
                    class="size-5"
                    :class="
                        way.chosen ? 'text-primary' : 'text-muted-foreground'
                    "
                />
                <span class="text-foreground text-sm whitespace-nowrap">
                    <span class="font-medium">{{
                        legMode(way.mode).label
                    }}</span>
                    {{ formatDuration(way.minutes * 60) }}
                </span>
                <span class="text-right text-xs whitespace-nowrap tabular-nums"
                    >{{ way.waits ? 'leave' : 'there' }}
                    <span class="text-foreground text-sm">{{
                        timeAt(way.waits ? way.leaves : there(way))
                    }}</span></span
                >
                <Check
                    class="text-primary size-4"
                    :class="{ invisible: !way.chosen }"
                />
                <span class="text-muted-foreground col-start-2">{{
                    [
                        way.quickest ? 'Quickest' : '',
                        way.cost ? formatMoney(currency, way.cost) : '',
                        way.km && way.km >= 0.1 ? formatDistance(way.km) : '',
                        way.ferry ? 'takes a ferry' : '',
                        way.metro ? `${way.metro.walk} min on foot` : '',
                        way.mode === 'metro'
                            ? trainHours(way.leaves, way.minutes)
                            : '',
                    ]
                        .filter(Boolean)
                        .join(' · ')
                }}</span>
                <span
                    v-if="way.waits"
                    class="text-right whitespace-nowrap tabular-nums"
                    :class="tones.ok"
                    >there {{ timeAt(there(way)) }}</span
                >
                <span
                    v-else-if="gap(way)"
                    class="text-right font-medium whitespace-nowrap"
                    :class="tones[gap(way)!.tone]"
                    >{{ gap(way)!.gap }}</span
                >
                <!-- Which metro: its lines, and where one gets out -->
                <span
                    v-if="way.metro"
                    class="text-muted-foreground col-span-3 col-start-2 mt-1 flex flex-wrap items-center gap-x-1 gap-y-0.5"
                    data-test="way-lines"
                >
                    <template v-for="(ride, at) in way.metro.rides" :key="at">
                        <ChevronRight v-if="at" class="size-3" />
                        <span
                            class="rounded px-1.5 font-semibold text-white"
                            :style="{ background: ride.colour }"
                            >{{ ride.badge }}</span
                        >
                    </template>
                    <span class="text-foreground"
                        >to {{ way.metro.out
                        }}{{
                            way.metro.exit ? `, exit ${way.metro.exit}` : ''
                        }}</span
                    >
                </span>
                <span
                    v-if="way.reckoned"
                    class="col-span-3 col-start-2 text-amber-700 dark:text-amber-300"
                    data-test="way-reckoned"
                    >We make it {{ formatDuration(way.reckoned * 60) }}</span
                >
                <!-- The chosen way's is with the leg, above -->
                <span
                    v-if="way.note && !way.chosen && (way.kept || !way.metro)"
                    class="text-muted-foreground col-span-3 col-start-2 line-clamp-2"
                    >{{ way.note }}</span
                >
            </button>
        </div>

        <p
            v-if="waiting.road || waiting.metro"
            class="text-muted-foreground flex items-center gap-2 border-b px-2.5 py-2"
        >
            <LoaderCircle class="size-3.5 animate-spin" />
            {{
                waiting.city
                    ? 'Getting this city’s metro map; the first time takes up to a minute…'
                    : 'Looking for other ways…'
            }}
        </p>
        <p
            v-for="why in [missing.road, missing.metro].filter(Boolean)"
            :key="why"
            class="text-muted-foreground border-b px-2.5 py-2"
        >
            {{ why }}
        </p>

        <div
            class="text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1 px-2.5 py-2"
        >
            <button
                v-if="!missing.metro"
                type="button"
                class="text-foreground underline underline-offset-2"
                data-test="transit-metro"
                @click="emit('metro')"
            >
                Metro step by step
            </button>
            <a
                :href="links.amap"
                target="_blank"
                rel="noopener"
                class="flex items-center gap-1 underline underline-offset-2"
                data-test="transit-amap"
                @click="openedInApp($event, links.amap)"
                >Amap <ExternalLink class="size-3"
            /></a>
            <a
                :href="links.google"
                target="_blank"
                rel="noopener"
                class="flex items-center gap-1 underline underline-offset-2"
                >Google Maps <ExternalLink class="size-3"
            /></a>
            <span class="w-full text-[11px]"
                >Estimates, with no live traffic or timetables. A taxi has 5 min
                to get one, and longer in weekday rush hours.</span
            >
        </div>
    </div>
</template>
