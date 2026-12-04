<script setup lang="ts">
import {
    BedDouble,
    Bookmark,
    ChevronDown,
    Coffee,
    GripVertical,
    Hourglass,
    MapPin,
    Pencil,
    Plane,
    Trash2,
} from '@lucide/vue';
import { computed, ref } from 'vue';
import RightClickMenu from '@/components/common/RightClickMenu.vue';
import {
    DropdownMenuItem,
    DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from '@/components/ui/popover';
import type { Candidate } from '@/lib/maps';
import {
    formatDistance,
    formatDuration,
    formatMoney,
    legMode,
} from '@/features/maps/lib/format';
import { trainHours } from '@/features/maps/lib/estimates';
import type { Due } from '@/features/maps/lib/gap';
import { timeAt } from '@/features/maps/lib/gap';
import { chooseWay, routedMode } from '@/features/maps/lib/ways';
import LegEditor from './LegEditor.vue';
import LegWays from './LegWays.vue';
import MetroLegDialog from './MetroLegDialog.vue';
import StopEditor from './StopEditor.vue';
import TimeGap from './TimeGap.vue';
import type { TripPlan } from '@/features/maps/composables/useTripPlan';
import type { LegOverride, LegRow, StopRow } from '@/features/maps/lib/trip';

// One day, in time: out of the hotel or in from the airport, each leg and how
// long it takes, each stop with when you arrive and move on, and where the
// night is spent. Stops are dragged into order -- or onto another day's tab.

const props = defineProps<{
    plan: TripPlan;
    dayId: string;
    editable: boolean;
    /** Being dragged, shared with the day tabs so a stop can move day. */
    dragging: { dayId: string; index: number } | null;
}>();
const emit = defineEmits<{
    focus: [place: Candidate];
    'update:dragging': [value: { dayId: string; index: number } | null];
    drop: [dayId: string, index: number];
}>();

const day = computed(() => props.plan.dayOf(props.dayId)!);
const timeline = computed(() => props.plan.timelineOf(props.dayId));
const color = computed(() => props.plan.colorOf(props.dayId));
const route = computed(() => props.plan.routes[props.dayId]);
const currency = computed(() => props.plan.trip.currency);

const openLeg = ref<string | null>(null);
// The leg whose ways are being compared
const openWays = ref<string | null>(null);
const openStop = ref<string | null>(null);

/** Where a leg's editor starts: what was typed, or the routed minutes by Metro. */
const legDraft = (row: LegRow): LegOverride =>
    row.manual ?? {
        mode: 'metro',
        minutes: row.leg ? Math.max(1, Math.round(row.leg.seconds / 60)) : 15,
        cost: 0,
        note: '',
    };

/** Whether this leg is the one shown alone on the map. */
const focusedHere = (key: string) =>
    props.plan.focusedLeg.value?.dayId === props.dayId &&
    props.plan.focusedLeg.value?.key === key;

const focusLeg = (key: string) => {
    props.plan.focusedLeg.value = focusedHere(key)
        ? null
        : { dayId: props.dayId, key };
};

// The leg whose metro route is being shown, if any
const metroLeg = ref<LegRow | null>(null);

const saveLeg = (key: string, leg: LegOverride | null) => {
    props.plan.setLeg(props.dayId, key, leg);
    openLeg.value = null;
};

/** What a stop's line under its name says about its hours that day. */
const hoursLine = (row: StopRow) => {
    // Late for a booking is said with the booking (TimeGap)
    if (row.problem && row.gap?.state !== 'late') {
        return row.problem[0].toUpperCase() + row.problem.slice(1);
    }

    if (!row.open) {
        return row.stop.hours === undefined ? '' : 'No opening hours found';
    }

    // Google's own words may already say it: "Open 24 hours"
    return /^open/i.test(row.open) ? row.open : `Open ${row.open}`;
};

/** How a leg goes: the way chosen, or the day's own. */
const modeOf = (row: LegRow) =>
    row.manual?.mode ?? routedMode(row, day.value.mode);

/** The time to be at where the leg in this row goes, if there is one. */
const dueAfter = (index: number): Due | undefined => {
    const next = timeline.value.rows[index + 1];

    return next?.kind === 'stop' || next?.kind === 'point'
        ? next.gap
        : undefined;
};

/** The leg goes by a way given, the others kept to go back to. */
const useLeg = (row: LegRow, way: LegOverride, now = row.manual) =>
    saveLeg(
        row.key,
        chooseWay(now, way, routedMode(row, day.value.mode)) ?? way,
    );

/** ...typed in over the one it goes by: reworded, that isn't another. */
const typeLeg = (row: LegRow, typed: LegOverride) =>
    useLeg(
        row,
        typed,
        row.manual?.mode === typed.mode
            ? { ...typed, others: row.manual.others }
            : row.manual,
    );

const drop = (index: number) => emit('drop', props.dayId, index);

// A stop right-clicked: shown on the map, or taken off the day
type Stop = { id: string; rest?: unknown } & Candidate;
const menu = ref<InstanceType<typeof RightClickMenu> | null>(null);
const menuFor = ref<Stop | null>(null);

function rightClicked(event: MouseEvent, stop: Stop) {
    menuFor.value = stop;
    menu.value?.openAt(event);
}
</script>

<template>
    <ol class="px-4 py-2 text-sm" data-test="timeline">
        <template v-for="(row, index) in timeline.rows" :key="index">
            <!-- An airport or a hotel -->
            <li
                v-if="row.kind === 'point'"
                class="flex items-start gap-3 py-2"
                :data-test="row.icon === 'plane' ? 'airport-row' : 'hotel-row'"
            >
                <span
                    class="text-muted-foreground w-11 shrink-0 pt-1 text-xs tabular-nums"
                    >{{ row.time }}</span
                >
                <span
                    class="flex size-7 shrink-0 items-center justify-center rounded-md text-white"
                    :class="
                        row.icon === 'plane' ? 'bg-sky-600' : 'bg-slate-700'
                    "
                >
                    <Plane v-if="row.icon === 'plane'" class="size-4" />
                    <BedDouble v-else class="size-4" />
                </span>
                <span class="min-w-0 flex-1">
                    <button
                        type="button"
                        class="block max-w-full truncate text-left font-medium hover:underline"
                        @click="emit('focus', row.place)"
                    >
                        {{ row.label }}
                    </button>
                    <span
                        v-if="row.note"
                        class="block text-xs"
                        :class="
                            row.problem
                                ? 'text-destructive'
                                : 'text-muted-foreground'
                        "
                        data-test="stay-note"
                        >{{ row.note }}</span
                    >
                    <TimeGap v-if="row.gap" :gap="row.gap" />
                </span>
            </li>

            <!-- The way from one place to the next -->
            <li
                v-else-if="row.kind === 'leg'"
                class="text-muted-foreground flex items-stretch gap-3 text-xs"
                data-test="leg"
            >
                <span class="w-11 shrink-0" />
                <span class="flex w-7 shrink-0 justify-center">
                    <span
                        class="w-0.5 rounded-full"
                        :style="{
                            background: color,
                            opacity: row.transfer ? 0.45 : 0.8,
                        }"
                    />
                </span>
                <div class="group min-w-0 flex-1 py-1.5">
                    <div class="flex items-start gap-1">
                        <!-- Pressed: this leg alone on the map; pressed again, the whole day -->
                        <button
                            type="button"
                            class="hover:text-foreground min-w-0 flex-1 rounded text-left"
                            :class="{
                                'bg-accent text-foreground -mx-1 px-1':
                                    focusedHere(row.key),
                            }"
                            :aria-pressed="focusedHere(row.key)"
                            :aria-label="`Show the way from ${row.from.name} to ${row.to.name} alone on the map`"
                            data-test="leg-focus"
                            @click="focusLeg(row.key)"
                        >
                            <template v-if="row.takes !== null">
                                <span
                                    class="text-foreground flex flex-wrap items-center gap-x-1.5 text-sm"
                                    data-test="leg-way"
                                >
                                    <component
                                        :is="legMode(modeOf(row)).icon"
                                        class="size-4"
                                    />
                                    <span class="font-medium">{{
                                        legMode(modeOf(row)).label
                                    }}</span>
                                    {{ formatDuration(row.takes * 60) }}
                                    <span
                                        class="text-muted-foreground text-xs"
                                        >{{
                                            row.manual
                                                ? row.manual.cost
                                                    ? formatMoney(
                                                          currency,
                                                          row.manual.cost,
                                                      )
                                                    : ''
                                                : formatDistance(row.leg!.km)
                                        }}</span
                                    >
                                </span>
                                <span class="block" data-test="leg-times">
                                    leave
                                    <span
                                        class="text-foreground tabular-nums"
                                        >{{ timeAt(row.leaves) }}</span
                                    >
                                    → there
                                    <span
                                        class="text-foreground tabular-nums"
                                        >{{
                                            timeAt(row.leaves + row.takes)
                                        }}</span
                                    >
                                </span>
                            </template>
                            <template v-else>{{
                                // Not asked for yet is on its way too: the router is asked a moment after the day changes
                                !route || route.loading
                                    ? 'Working out the way…'
                                    : '–'
                            }}</template>
                        </button>

                        <button
                            type="button"
                            class="hover:bg-accent text-foreground flex shrink-0 items-center gap-1 rounded-md border px-2 py-1"
                            :class="openWays === row.key && 'bg-accent'"
                            :aria-expanded="openWays === row.key"
                            :aria-label="`Compare ways from ${row.from.name} to ${row.to.name}`"
                            data-test="leg-ways"
                            @click="
                                openWays = openWays === row.key ? null : row.key
                            "
                        >
                            Ways
                            <ChevronDown
                                class="size-3.5 transition-transform"
                                :class="openWays === row.key && 'rotate-180'"
                            />
                        </button>
                        <Popover
                            v-if="editable"
                            :open="openLeg === row.key"
                            @update:open="openLeg = $event ? row.key : null"
                        >
                            <PopoverTrigger as-child>
                                <button
                                    type="button"
                                    class="hover:bg-accent shrink-0 rounded p-1.5"
                                    :aria-label="
                                        row.manual
                                            ? 'Change this leg'
                                            : 'Enter this leg yourself'
                                    "
                                    data-test="leg-edit"
                                >
                                    <Pencil class="size-3.5" />
                                </button>
                            </PopoverTrigger>
                            <PopoverContent align="end" class="w-72">
                                <LegEditor
                                    :initial="legDraft(row)"
                                    :currency="currency"
                                    :typed="!!row.manual"
                                    @save="typeLeg(row, $event)"
                                    @clear="saveLeg(row.key, null)"
                                    @cancel="openLeg = null"
                                />
                            </PopoverContent>
                        </Popover>
                    </div>
                    <p
                        v-if="row.takes !== null && row.manual?.note"
                        class="line-clamp-3"
                        data-test="leg-note-shown"
                    >
                        {{ row.manual.note }}
                    </p>
                    <p
                        v-if="
                            row.takes !== null &&
                            modeOf(row) === 'metro' &&
                            trainHours(row.leaves, row.takes)
                        "
                        class="text-amber-700 dark:text-amber-300"
                        data-test="leg-trains"
                    >
                        {{ trainHours(row.leaves, row.takes) }}: few run this
                        early or late
                    </p>
                    <p
                        v-if="!row.manual && row.leg?.ferry"
                        class="text-amber-700 dark:text-amber-300"
                        data-test="leg-ferry"
                    >
                        Takes a ferry: allow time to wait for one
                    </p>
                    <LegWays
                        v-if="openWays === row.key"
                        :row="row"
                        :mode="day.mode"
                        :currency="currency"
                        :avoid="plan.trip.avoid"
                        :weekday="timeline.weekday"
                        :due="dueAfter(index)"
                        :editable="editable"
                        @choose="plan.setLeg(dayId, row.key, $event)"
                        @metro="metroLeg = row"
                    />
                </div>
            </li>

            <!-- Nothing planned until it is time to go -->
            <li
                v-else-if="row.kind === 'free'"
                class="flex items-start gap-3 py-1.5"
                data-test="free-row"
            >
                <span class="w-11 shrink-0 pt-2 text-xs tabular-nums">
                    {{ row.time }}
                    <span class="text-muted-foreground block">{{
                        row.until
                    }}</span>
                </span>
                <span
                    class="mt-1.5 flex size-7 shrink-0 items-center justify-center rounded-full border border-dashed border-emerald-500 text-emerald-700 dark:text-emerald-300"
                >
                    <Hourglass class="size-3.5" />
                </span>
                <span
                    class="min-w-0 flex-1 rounded-lg border border-dashed border-emerald-500/60 bg-emerald-500/10 px-2.5 py-1.5"
                >
                    <span
                        class="block font-semibold text-emerald-700 dark:text-emerald-300"
                        >{{ formatDuration(row.minutes * 60) }} free</span
                    >
                    <span class="text-muted-foreground block text-xs"
                        >then go to {{ row.next }}</span
                    >
                </span>
            </li>

            <!-- The rest after the flight, set with the arrival -->
            <li
                v-else-if="row.kind === 'arrival-rest'"
                class="flex items-center gap-3 py-2"
                data-test="rest-row"
            >
                <span class="w-11 shrink-0 text-xs tabular-nums">
                    {{ row.time }}
                    <span class="text-muted-foreground block">{{
                        row.until
                    }}</span>
                </span>
                <span
                    class="flex size-7 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300"
                >
                    <Coffee class="size-4" />
                </span>
                <span class="text-sm">Rest after the flight</span>
            </li>

            <!-- A sight, or a rest in the day -->
            <li
                v-else
                class="group flex items-start gap-3 rounded-lg py-2 transition-colors"
                :class="[
                    dragging?.dayId === dayId &&
                        dragging.index === row.index &&
                        'opacity-40',
                    editable && 'hover:bg-accent/50',
                ]"
                :draggable="editable"
                :data-test="row.stop.rest ? 'rest-row' : 'stop'"
                @contextmenu="rightClicked($event, row.stop)"
                @dragstart="
                    emit('update:dragging', { dayId, index: row.index })
                "
                @dragend="emit('update:dragging', null)"
                @dragover.prevent
                @drop="drop(row.index)"
            >
                <span class="w-11 shrink-0 pt-0.5 text-xs tabular-nums">
                    {{ row.arrive }}
                    <span class="text-muted-foreground block">{{
                        row.leave
                    }}</span>
                </span>
                <span
                    v-if="row.stop.rest"
                    class="flex size-7 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300"
                >
                    <Coffee class="size-4" />
                </span>
                <span
                    v-else
                    class="flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white shadow-sm"
                    :style="{ background: color }"
                    >{{ row.number }}</span
                >
                <span class="min-w-0 flex-1">
                    <span class="flex items-center gap-1">
                        <button
                            type="button"
                            class="min-w-0 truncate text-left font-medium hover:underline"
                            @click="
                                row.stop.rest !== 'here' &&
                                emit('focus', row.stop)
                            "
                        >
                            {{ row.stop.name }}
                        </button>
                        <Bookmark
                            v-if="row.stop.placeRef && !row.stop.rest"
                            class="text-muted-foreground size-3 shrink-0"
                            aria-label="A saved place: it follows the place on the map"
                            data-test="stop-saved"
                        />
                    </span>
                    <TimeGap v-if="row.gap" :gap="row.gap" />
                    <span
                        v-if="!row.stop.rest && hoursLine(row)"
                        class="block text-xs"
                        :class="
                            row.problem
                                ? 'text-destructive'
                                : 'text-muted-foreground'
                        "
                        data-test="stop-hours"
                        >{{ hoursLine(row) }}</span
                    >
                    <Popover
                        :open="openStop === row.stop.id"
                        @update:open="
                            openStop = $event && editable ? row.stop.id : null
                        "
                    >
                        <PopoverTrigger as-child>
                            <button
                                type="button"
                                class="text-muted-foreground mt-0.5 flex items-center gap-1 text-xs"
                                :class="editable && 'hover:text-foreground'"
                                data-test="stop-edit"
                            >
                                {{ row.stop.minutes }} min{{
                                    !row.stop.rest && row.stop.cost
                                        ? ` · ${formatMoney(row.stop.currency || currency, row.stop.cost)}`
                                        : ''
                                }}
                                <Pencil
                                    v-if="editable"
                                    class="size-3 opacity-0 group-hover:opacity-100"
                                />
                            </button>
                        </PopoverTrigger>
                        <PopoverContent align="start" class="w-72">
                            <StopEditor
                                :stop="row.stop"
                                :currency="currency"
                                :currencies="
                                    (plan.trip.rates ?? []).map(
                                        (one) => one.currency,
                                    )
                                "
                                :weekday="timeline.weekday"
                                @done="openStop = null"
                                @remove="plan.removeStop(dayId, row.stop.id)"
                            />
                        </PopoverContent>
                    </Popover>
                    <p
                        v-if="row.stop.note"
                        class="text-muted-foreground mt-0.5 text-xs italic"
                    >
                        {{ row.stop.note }}
                    </p>
                </span>
                <GripVertical
                    v-if="editable"
                    class="text-muted-foreground mt-1 size-4 shrink-0 cursor-grab opacity-0 group-hover:opacity-100"
                />
            </li>
        </template>
        <li
            v-if="!timeline.rows.length"
            class="text-muted-foreground py-4 text-center text-sm"
        >
            Nothing planned yet.{{
                editable ? ' Add a place below, or click one on the map.' : ''
            }}
        </li>
        <RightClickMenu ref="menu">
            <template v-if="menuFor">
                <DropdownMenuItem
                    v-if="menuFor.rest !== 'here'"
                    @select="emit('focus', menuFor)"
                >
                    <MapPin /> Show on the map
                </DropdownMenuItem>
                <template v-if="editable">
                    <DropdownMenuSeparator v-if="menuFor.rest !== 'here'" />
                    <DropdownMenuItem
                        variant="destructive"
                        @select="plan.removeStop(dayId, menuFor.id)"
                    >
                        <Trash2 /> Take it off the day
                    </DropdownMenuItem>
                </template>
            </template>
        </RightClickMenu>

        <!-- A leg's metro route, put in as the leg by an editor -->
        <MetroLegDialog
            v-if="metroLeg"
            :open="true"
            :from="metroLeg.from"
            :to="metroLeg.to"
            :editable="editable"
            :cost="metroLeg.manual?.cost ?? 0"
            :note="
                metroLeg.manual?.mode === 'metro' ? metroLeg.manual.note : ''
            "
            @update:open="!$event && (metroLeg = null)"
            @use="useLeg(metroLeg, $event)"
        />
    </ol>
</template>
