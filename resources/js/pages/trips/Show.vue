<script setup lang="ts">
import { Head, router, setLayoutProps } from '@inertiajs/vue3';
import type {
    ExpressionSpecification,
    GeoJSONSource,
    Map as MapLibreMap,
    Marker,
} from 'maplibre-gl';
import { useMediaQuery } from '@vueuse/core';
import { computed, nextTick, ref, toRaw, watch, watchEffect } from 'vue';
import { toast } from 'vue-sonner';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import BasemapSwitcher from '@/components/map/BasemapSwitcher.vue';
import MetroToggle from '@/features/maps/components/MetroToggle.vue';
import { useMetroLegs } from '@/features/maps/composables/useMetroLegs';
import { distance } from '@/features/maps/lib/measure';
import { routeFeatures, routeMarkers } from '@/features/maps/lib/metro';
import {
    METRO_STATIONS,
    useMetroLayer,
} from '@/features/maps/composables/useMetroLayer';
import FloatingPanel from '@/features/maps/components/FloatingPanel.vue';
import { pin, placePin } from '@/components/map/markers';
import TripHeader from '@/features/maps/components/trips/TripHeader.vue';
import TripPanel from '@/features/maps/components/trips/TripPanel.vue';
import TripSheetHeader from '@/features/maps/components/trips/TripSheetHeader.vue';
import TripPlaceCard from '@/features/maps/components/trips/TripPlaceCard.vue';
import type { TripContent } from '@/features/maps/lib/trip';
import { dateOn, daysBetween } from '@/features/maps/lib/trip';
import { useTripPlan } from '@/features/maps/composables/useTripPlan';
import { useMap } from '@/components/map/useMap';
import {
    PLACE_LAYERS,
    placeClicked,
    withAddress,
} from '@/components/map/picking';
import { usePresence } from '@/composables/usePresence';
import type { Candidate } from '@/lib/maps';
import { whatIsHere } from '@/lib/maps';
import NoteBacklinks from '@/features/notes/components/NoteBacklinks.vue';
import { canChange, owned } from '@/lib/projects';
import { index as projectIndex } from '@/routes/projects/trips';
import { index as ownIndex, show } from '@/routes/trips';

// A trip: the map shows every day's way in its colour, the chosen day over
// the rest; the panel floating over it holds the plan, day by day.

const props = defineProps<{
    trip: {
        ref_id: string;
        title: string;
        content: TripContent;
        revision: number;
        updated_at: string;
    };
    breadcrumbs: { ref_id: string; name: string }[];
}>();

const editable = canChange();
const plan = useTripPlan(props.trip, editable);
const { trip, routes, selectedDayId } = plan;

// On the trip, it opens at today
const today = trip.days[daysBetween(trip.startDate, dateOn(new Date()))];

if (today) {
    selectedDayId.value = today.id;
}

const index = owned(ownIndex, projectIndex);
watchEffect(() =>
    setLayoutProps({
        breadcrumbs: [
            { title: 'Trips', href: index() },
            ...props.breadcrumbs.map((crumb) => ({
                title: crumb.name,
                href: index({ query: { folder: crumb.ref_id } }),
            })),
            {
                title: plan.title.value || 'Untitled trip',
                href: show(props.trip.ref_id),
            },
        ],
    }),
);

const folded = ref(false);
// On a phone the panel is a sheet: pulled up, it covers nearly all the map
const phone = useMediaQuery('(max-width: 767px)');
const tall = ref(false);
const sheet = ref<InstanceType<typeof FloatingPanel> | null>(null);
const picked = ref<Candidate | null>(null);

// ---- what is drawn: each day's way, its stops numbered ----

const onDay = (dayId: string) =>
    selectedDayId.value === null || selectedDayId.value === dayId;

// A place this far from where its road ends is joined to it, in metres
const OFF_THE_ROAD = 20;

// A leg said to be by Metro is drawn along its metro route
const metroLegs = useMetroLegs(plan);

/**
 * Each day's way, a leg at a time: walked or driven along the day's route,
 * by Metro along the metro -- a ride in its line's colour with its number,
 * the walks dashed -- and to and from the airport dashed. With a leg in
 * focus, the rest are drawn faint.
 */
const lines = computed<GeoJSON.FeatureCollection>(() => {
    const features: GeoJSON.Feature[] = [];
    const focus = plan.focusedLeg.value;
    const add = (
        coordinates: [number, number][],
        properties: Record<string, unknown>,
    ) => {
        if (coordinates.length > 1) {
            features.push({
                type: 'Feature',
                geometry: { type: 'LineString', coordinates },
                properties,
            });
        }
    };

    for (const day of trip.days) {
        const color = plan.colorOf(day.id);
        const active = onDay(day.id);
        const route = routes[day.id]?.route;
        const into = routes[`${day.id}:in`]?.route;
        const out = routes[`${day.id}:out`]?.route;
        // A route kept before its legs said where they start is drawn whole
        const sliced =
            !!route && route.legs.every((leg) => leg.start !== undefined);

        if (route && !sliced) {
            add(route.line, { color, active, dim: false, transfer: false });
        }

        for (const row of plan.timelineOf(day.id).rows) {
            if (row.kind !== 'leg') {
                continue;
            }

            const base = {
                color,
                active,
                leg: `${day.id}|${row.key}`,
                dim:
                    focus !== null &&
                    !(focus.dayId === day.id && focus.key === row.key),
            };

            if (row.transfer) {
                const ride = row.leg === into?.legs[0] ? into : out;
                add(ride?.line ?? [], { ...base, transfer: true });

                continue;
            }

            const metro =
                row.manual?.mode === 'metro' ? metroLegs.routeOf(row) : null;

            if (metro) {
                for (const part of routeFeatures(metro)) {
                    add(
                        (part.geometry as GeoJSON.LineString).coordinates as [
                            number,
                            number,
                        ][],
                        {
                            ...base,
                            transfer: false,
                            walk: part.properties?.walk === true,
                            inside: part.properties?.inside === true,
                            // A ride in its line's colour; the walks in the day's
                            ...(part.properties?.walk
                                ? {}
                                : {
                                      color: part.properties?.color,
                                      badge: part.properties?.badge,
                                  }),
                        },
                    );
                }

                continue;
            }

            const at = route && sliced ? route.legs.indexOf(row.leg!) : -1;

            if (route && at !== -1) {
                const start = route.legs[at].start!;
                const end = route.legs[at + 1]?.start ?? route.line.length - 1;
                const line = route.line.slice(start, end + 1);
                add(line, { ...base, transfer: false });

                // A road may stop short of the place: the last steps to it
                for (const [road, at] of [
                    [line[0], row.from],
                    [line[line.length - 1], row.to],
                ] as const) {
                    if (
                        road &&
                        distance(road, [at.lng, at.lat]) > OFF_THE_ROAD
                    ) {
                        add([road, [at.lng, at.lat]], {
                            ...base,
                            transfer: false,
                            walk: true,
                            inside: true,
                        });
                    }
                }
            }
        }
    }

    return { type: 'FeatureCollection', features };
});

/** The exits a day's metro rides are walked to and from, by number. */
const exits = computed<GeoJSON.FeatureCollection>(() => ({
    type: 'FeatureCollection',
    features: trip.days.flatMap((day) =>
        plan.timelineOf(day.id).rows.flatMap((row) => {
            const metro =
                row.kind === 'leg' && row.manual?.mode === 'metro'
                    ? metroLegs.routeOf(row)
                    : null;
            const focus = plan.focusedLeg.value;

            return metro && row.kind === 'leg'
                ? routeMarkers(metro)
                      .filter((mark) => mark.properties?.kind === 'gate')
                      .map((mark) => ({
                          ...mark,
                          properties: {
                              // In words: a number alone is a stop's
                              text: `Exit ${mark.properties?.text}`,
                              active: onDay(day.id),
                              dim:
                                  focus !== null &&
                                  !(
                                      focus.dayId === day.id &&
                                      focus.key === row.key
                                  ),
                          },
                      }))
                : [];
        }),
    ),
}));

const stops = computed<GeoJSON.FeatureCollection>(() => ({
    type: 'FeatureCollection',
    features: trip.days.flatMap((day) =>
        // Sights only, numbered as the day lists them: a rest is where you
        // already are, or at the hotel's own pin
        day.stops
            .filter((stop) => !stop.rest)
            .map((stop, index) => ({
                type: 'Feature' as const,
                geometry: {
                    type: 'Point' as const,
                    coordinates: [stop.lng, stop.lat],
                },
                properties: {
                    n: String(index + 1),
                    color: plan.colorOf(day.id),
                    active: onDay(day.id),
                    dayId: day.id,
                },
            })),
    ),
}));

const addLayers = (made: MapLibreMap) => {
    made.addSource('trip-lines', { type: 'geojson', data: lines.value });
    made.addSource('trip-stops', { type: 'geojson', data: stops.value });
    made.addSource('trip-exits', { type: 'geojson', data: exits.value });

    // Faint off the day picked, fainter still off a leg in focus
    const strength = (
        on: number,
        faint: number,
        fainter: number,
    ): ExpressionSpecification => [
        'case',
        ['==', ['get', 'dim'], true],
        fainter,
        ['get', 'active'],
        on,
        faint,
    ];
    // White under every way, so it stands off the metro's own lines
    made.addLayer({
        id: 'trip-casing',
        type: 'line',
        source: 'trip-lines',
        filter: [
            'all',
            ['!', ['get', 'transfer']],
            ['!=', ['get', 'inside'], true],
        ],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
            'line-color': '#ffffff',
            'line-width': [
                'case',
                ['has', 'badge'],
                12,
                ['get', 'active'],
                9,
                5,
            ],
            'line-opacity': strength(1, 0.4, 0.2),
        },
    });
    made.addLayer({
        id: 'trip-lines',
        type: 'line',
        source: 'trip-lines',
        filter: [
            'all',
            ['!', ['get', 'transfer']],
            ['!=', ['get', 'walk'], true],
        ],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
            'line-color': ['get', 'color'],
            'line-width': [
                'case',
                ['has', 'badge'],
                7,
                ['get', 'active'],
                5,
                3,
            ],
            'line-opacity': strength(0.95, 0.25, 0.15),
        },
    });
    // A dash pattern can't vary by feature, so walks and transfers are layers of their own
    made.addLayer({
        id: 'trip-walks',
        type: 'line',
        source: 'trip-lines',
        filter: [
            'all',
            ['==', ['get', 'walk'], true],
            ['!=', ['get', 'inside'], true],
        ],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
            'line-color': ['get', 'color'],
            'line-width': 4,
            'line-dasharray': [0.4, 1.6],
            'line-opacity': strength(0.95, 0.25, 0.15),
        },
    });
    // Where no street goes: in a station, from the platform to the exit, or
    // the last steps to a place off the road
    made.addLayer({
        id: 'trip-inside',
        type: 'line',
        source: 'trip-lines',
        filter: ['==', ['get', 'inside'], true],
        paint: {
            'line-color': '#64748b',
            'line-width': 2,
            'line-dasharray': [1.5, 1.5],
            'line-opacity': strength(0.7, 0.2, 0.1),
        },
    });
    made.addLayer({
        id: 'trip-transfers',
        type: 'line',
        source: 'trip-lines',
        filter: ['get', 'transfer'],
        paint: {
            'line-color': ['get', 'color'],
            'line-width': ['case', ['get', 'active'], 4, 2],
            'line-opacity': strength(0.9, 0.25, 0.15),
            'line-dasharray': [2, 1.5],
        },
    });
    // A metro ride's line number along it
    made.addLayer({
        id: 'trip-badges',
        type: 'symbol',
        source: 'trip-lines',
        filter: ['has', 'badge'],
        layout: {
            'symbol-placement': 'line',
            'symbol-spacing': 180,
            'text-field': ['get', 'badge'],
            'text-font': ['Noto Sans Bold'],
            'text-size': 13,
            'text-rotation-alignment': 'viewport',
            'text-keep-upright': true,
        },
        paint: {
            'text-color': '#ffffff',
            'text-halo-color': ['get', 'color'],
            'text-halo-width': 3.5,
            'text-opacity': strength(1, 0.3, 0.2),
        },
    });
    // The exits walked to and from, by number, close up
    made.addLayer({
        id: 'trip-exits',
        type: 'circle',
        source: 'trip-exits',
        minzoom: 13.5,
        paint: {
            'circle-color': '#15803d',
            'circle-radius': 5,
            'circle-stroke-color': '#ffffff',
            'circle-stroke-width': 2,
            'circle-opacity': strength(1, 0.25, 0.15),
            'circle-stroke-opacity': strength(1, 0.25, 0.15),
        },
    });
    made.addLayer({
        id: 'trip-exit-numbers',
        type: 'symbol',
        source: 'trip-exits',
        minzoom: 13.5,
        layout: {
            'text-field': ['get', 'text'],
            'text-font': ['Noto Sans Bold'],
            'text-size': 12,
            'text-anchor': 'bottom',
            'text-offset': [0, -0.7],
            'text-allow-overlap': true,
            'text-ignore-placement': true,
        },
        paint: {
            'text-color': '#ffffff',
            'text-halo-color': '#15803d',
            'text-halo-width': 3,
            'text-opacity': strength(1, 0.25, 0.15),
        },
    });
    made.addLayer({
        id: 'trip-stops',
        type: 'circle',
        source: 'trip-stops',
        paint: {
            'circle-color': ['get', 'color'],
            'circle-radius': 11,
            'circle-opacity': ['case', ['get', 'active'], 1, 0.35],
            'circle-stroke-color': '#ffffff',
            'circle-stroke-width': 2,
            'circle-stroke-opacity': ['case', ['get', 'active'], 1, 0.35],
        },
    });
    made.addLayer({
        id: 'trip-numbers',
        type: 'symbol',
        source: 'trip-stops',
        layout: {
            'text-field': ['get', 'n'],
            'text-font': ['Noto Sans Bold'],
            'text-size': 12,
            'text-allow-overlap': true,
            'text-ignore-placement': true,
        },
        paint: {
            'text-color': '#ffffff',
            'text-opacity': ['case', ['get', 'active'], 1, 0.4],
        },
    });
};

const host = ref<HTMLElement>();
const { map, basemap, dark, pointer, centre, frame } = useMap(host, {
    onStyle: addLayers,
});
// The city's metro, under the trip's own lines and stops
const {
    shown: metroShown,
    state: metroState,
    message: metroMessage,
    stationAt,
} = useMetroLayer(map, {
    dark,
    below: ['trip-casing'],
    // The trip is what this map shows: the metro stays behind it
    faded: ref(true),
});

/** Brings points into view, clear of the sheet on a phone. */
const bring = async (points: { lat: number; lng: number }[], most = 15) => {
    // The day just chosen is laid out first: the sheet is as tall as it needs
    await nextTick();
    frame(
        points,
        most,
        phone.value
            ? {
                  top: 72,
                  bottom: (sheet.value?.covers() ?? 0) + 28,
                  left: 40,
                  right: 48,
              }
            : undefined,
    );
};

// A leg pressed in the day's list: brought into view, on its own
watch(
    () => plan.focusedLeg.value,
    (focus) => {
        if (!focus) {
            return;
        }

        tall.value = false;

        const points = lines.value.features
            .filter(
                (feature) =>
                    feature.properties?.leg === `${focus.dayId}|${focus.key}`,
            )
            .flatMap((feature) =>
                (feature.geometry as GeoJSON.LineString).coordinates.map(
                    ([lng, lat]) => ({ lat, lng }),
                ),
            );

        void bring(points, 16);
    },
);

watch(
    lines,
    (data) =>
        void map.value?.getSource<GeoJSONSource>('trip-lines')?.setData(data),
);
watch(
    stops,
    (data) =>
        void map.value?.getSource<GeoJSONSource>('trip-stops')?.setData(data),
);
watch(
    exits,
    (data) =>
        void map.value?.getSource<GeoJSONSource>('trip-exits')?.setData(data),
);

// ---- pins: hotels, airports, and the place picked ----

let tripPins: Marker[] = [];
const pickedPin = pin('#ef4444');

// Watched as plain coordinates, never deep: a deep watch would walk into the
// MapLibre map itself, and Vue can't traverse its internals
watch(
    () =>
        JSON.stringify([
            trip.stays.map((stay) => [stay.place.lat, stay.place.lng]),
            [trip.arrival.airport?.lat, trip.arrival.airport?.lng],
            [trip.departure.airport?.lat, trip.departure.airport?.lng],
            !!map.value,
        ]),
    () => {
        tripPins.forEach((marker) => marker.remove());
        tripPins = [];

        const add = (at: Candidate, color: string, label: string) => {
            const marker = pin(color, label);
            placePin(marker, map.value, at);
            tripPins.push(marker);
        };

        trip.stays.forEach((stay) => add(stay.place, '#334155', 'H'));

        // One plane where you land and leave from the same airport
        const airports = [trip.arrival.airport, trip.departure.airport].filter(
            (airport, index, all): airport is NonNullable<typeof airport> =>
                !!airport &&
                all.findIndex(
                    (other) =>
                        other?.lat === airport.lat &&
                        other?.lng === airport.lng,
                ) === index,
        );
        airports.forEach((airport) => add(airport, '#0284c7', 'plane'));
    },
);

watch([picked, map], () => placePin(pickedPin, map.value, picked.value));

/** Frames a day -- or the whole trip -- with its hotels and airports. */
const frameTrip = () =>
    void bring(
        trip.days
            .filter((day) => onDay(day.id))
            .flatMap((day) =>
                plan
                    .entriesOf(day)
                    .flatMap((entry) =>
                        'place' in entry ? [entry.place] : [],
                    ),
            ),
    );

watch(selectedDayId, () => {
    sheet.value?.toTop();
    frameTrip();
});

const focus = (place: Candidate) => {
    picked.value = null;
    tall.value = false;
    map.value?.flyTo({
        center: [place.lng, place.lat],
        // In the middle of what the sheet leaves of the map
        offset: [0, -(sheet.value?.covers() ?? 0) / 2],
        zoom: Math.max(map.value.getZoom(), 15),
        duration: 800,
    });
};

// ---- clicking the map ----

let asked = 0;

const clicked = (event: {
    point: { x: number; y: number };
    lngLat: { lat: number; lng: number };
}) => {
    const made = map.value;

    if (!made) {
        return;
    }

    const at: [number, number] = [event.point.x, event.point.y];

    // A numbered stop brings its day into view
    const stop = made.queryRenderedFeatures(at, { layers: ['trip-stops'] })[0];

    if (stop) {
        selectedDayId.value = stop.properties.dayId;
        picked.value = null;

        return;
    }

    const target = stationAt(at) ?? placeClicked(made, at, event.lngLat);
    picked.value = target;

    // On a phone its card stands on the sheet: folded, both leave room for it
    if (phone.value) {
        folded.value = true;
        tall.value = false;
        made.easeTo({
            center: [target.lng, target.lat],
            offset: [0, -made.getContainer().clientHeight / 5],
        });
    }

    // Its address, a moment later -- only the latest click's
    const mine = ++asked;
    void whatIsHere(target.lat, target.lng)
        .then((hit) => {
            // A ref hands back a reactive copy, so compare what it wraps
            if (hit && mine === asked && toRaw(picked.value) === target) {
                picked.value = withAddress(target, hit);
            }
        })
        .catch(() => {});
};

watch(map, (made) => {
    if (!made) {
        return;
    }

    made.on('click', clicked);
    pointer(['trip-stops', METRO_STATIONS, ...PLACE_LAYERS]);
    made.once('load', frameTrip);

    // For the e2e suite to read the map and the plan with
    Object.assign(window, { __trip: { map: () => map.value, plan } });
});

// ---- someone else saved ----

// With nothing unsaved here, their copy is loaded quietly; with changes of
// our own, the next save finds theirs and asks which to keep
const theirs = () =>
    router.reload({
        only: ['trip'],
        onSuccess: () => plan.catchUp(props.trip),
    });

usePresence(
    () => `trips.${props.trip.ref_id}`,
    {
        changed: (change: {
            change: 'saved' | 'deleted';
            revision: number;
        }) => {
            if (change.change === 'deleted') {
                toast.info('Someone deleted this trip.');
                router.visit(index());
            } else if (plan.canCatchUp(change.revision)) {
                theirs();
            }
        },
    },
    // Back after a break: theirs, if it is newer and nothing waits here
    theirs,
);

const conflictOpen = computed({
    get: () => plan.conflict.value !== null,
    set: () => {},
});
</script>

<template>
    <Head :title="plan.title.value || 'Untitled trip'">
        <link
            rel="preconnect"
            href="https://tiles.openfreemap.org"
            crossorigin=""
        />
    </Head>

    <div
        class="trip-page relative h-[calc(100svh-4rem)] overflow-hidden"
        :style="{ '--sheet': `${phone ? (sheet?.height ?? 0) : 0}px` }"
        data-test="trip-page"
    >
        <!-- Sized by its parent, not positioned: MapLibre makes its container
             position: relative, which would undo an inset-0 -->
        <div ref="host" class="h-full w-full" data-test="trip-map" />
        <BasemapSwitcher v-model="basemap">
            <MetroToggle
                v-model="metroShown"
                :state="metroState"
                :message="metroMessage"
            />
        </BasemapSwitcher>

        <FloatingPanel ref="sheet" v-model:folded="folded" v-model:tall="tall">
            <template #header>
                <TripSheetHeader v-if="phone" :plan="plan" :editable="editable">
                    <template #details>
                        <TripHeader
                            :plan="plan"
                            :near="centre"
                            :editable="editable"
                            :trip-ref="props.trip.ref_id"
                        >
                            <template #more>
                                <NoteBacklinks
                                    folded
                                    kind="trip"
                                    :page="props.trip.ref_id"
                                    class="h-11 rounded-lg border px-3 text-sm"
                                />
                            </template>
                        </TripHeader>
                    </template>
                </TripSheetHeader>
                <TripHeader
                    v-else
                    :plan="plan"
                    :near="centre"
                    :editable="editable"
                    :trip-ref="props.trip.ref_id"
                >
                    <template #more>
                        <NoteBacklinks
                            folded
                            kind="trip"
                            :page="props.trip.ref_id"
                            class="h-auto rounded-full border px-2.5 py-1 text-xs"
                        />
                    </template>
                </TripHeader>
            </template>
            <TripPanel
                :plan="plan"
                :near="centre"
                :editable="editable"
                :phone="phone"
                @focus="focus"
            />
        </FloatingPanel>

        <TripPlaceCard
            v-if="picked"
            :place="picked"
            :plan="plan"
            :editable="editable"
            @close="picked = null"
        />

        <Dialog v-model:open="conflictOpen">
            <DialogContent
                class="sm:max-w-md"
                data-test="trip-conflict"
                @escape-key-down.prevent
                @pointer-down-outside.prevent
            >
                <DialogHeader>
                    <DialogTitle>This trip changed elsewhere</DialogTitle>
                    <DialogDescription>
                        {{
                            plan.conflict.value?.edited_by
                                ? `${plan.conflict.value.edited_by} saved`
                                : 'Someone saved'
                        }}
                        changes since you opened it. Keep theirs, or save yours
                        over them?
                    </DialogDescription>
                </DialogHeader>
                <DialogFooter class="gap-2">
                    <Button
                        variant="outline"
                        data-test="take-theirs"
                        @click="plan.takeTheirs()"
                        >Load their version</Button
                    >
                    <Button data-test="keep-mine" @click="plan.keepMine()"
                        >Keep mine</Button
                    >
                </DialogFooter>
            </DialogContent>
        </Dialog>
    </div>
</template>

<style scoped>
/* On a phone two fingers zoom, and the map's small print sits on the sheet */
@media (max-width: 767px) {
    .trip-page :deep(.maplibregl-ctrl-zoom-in),
    .trip-page :deep(.maplibregl-ctrl-zoom-out),
    .trip-page :deep(.maplibregl-ctrl-scale) {
        display: none;
    }

    .trip-page :deep(.maplibregl-ctrl-top-right) {
        top: 2px;
    }

    .trip-page :deep(.maplibregl-ctrl-group button) {
        width: 38px;
        height: 38px;
    }

    .trip-page :deep(.maplibregl-ctrl-bottom-right) {
        bottom: var(--sheet);
    }
}
</style>
