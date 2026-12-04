<script setup lang="ts">
import { Head, router, setLayoutProps } from '@inertiajs/vue3';
import { ArrowLeft } from '@lucide/vue';
import { useLocalStorage } from '@vueuse/core';
import type {
    ExpressionSpecification,
    GeoJSONSource,
    Map as MapLibreMap,
    Marker,
} from 'maplibre-gl';
import { computed, onMounted, ref, toRaw, watch, watchEffect } from 'vue';
import BasemapSwitcher from '@/components/map/BasemapSwitcher.vue';
import MeasurePanel from '@/features/maps/components/MeasurePanel.vue';
import MetroToggle from '@/features/maps/components/MetroToggle.vue';
import {
    METRO_STATIONS,
    useMetroLayer,
} from '@/features/maps/composables/useMetroLayer';
import type { MetroRoute } from '@/features/maps/lib/metro';
import {
    routeFeatures,
    routeMarkers,
    routePoints,
} from '@/features/maps/lib/metro';
import {
    MEASURE_SOURCE,
    useMeasure,
} from '@/features/maps/composables/useMeasure';
import DirectionsPanel from '@/features/maps/components/explore/DirectionsPanel.vue';
import PlaceCard from '@/features/maps/components/explore/PlaceCard.vue';
import PlacesPanel from '@/features/maps/components/explore/PlacesPanel.vue';
import {
    placesAreOld,
    usePlaceStore,
} from '@/features/maps/composables/usePlaceStore';
import FloatingPanel from '@/features/maps/components/FloatingPanel.vue';
import { smallCopy } from '@/lib/drive';
import { photoPin, pin, placePin } from '@/components/map/markers';
import MediaViewer from '@/components/media/MediaViewer.vue';
import type { LocalPlace } from '@/components/map/PlaceSearch.vue';
import PlaceSearch from '@/components/map/PlaceSearch.vue';
import { useMap } from '@/components/map/useMap';
import {
    PLACE_LAYERS,
    placeClicked,
    pointLabels,
    withAddress,
} from '@/components/map/picking';
import { useSpaceChanges } from '@/composables/useSpaceChanges';
import { matchingSaved } from '@/components/map/useSavedPlaces';
import type { Candidate, PlaceList, Route, SavedPlace } from '@/lib/maps';
import { whatIsHere } from '@/lib/maps';
import { canChange, owned } from '@/lib/projects';
import { index as ownIndex } from '@/routes/maps';
import { index as projectIndex } from '@/routes/projects/maps';

// The map: find a place, save it to a list, get directions. The map fills
// the page; everything else is in the panel floating over it.

const props = defineProps<{ lists: PlaceList[]; places: SavedPlace[] }>();

const editable = canChange();
const store = usePlaceStore(props);

// Places saved, moved or taken away elsewhere -- by MCP or someone else in the
// project -- come onto the map: the store takes the lists as they now are
const askAgain = () =>
    router.reload({
        only: ['lists', 'places'],
        onSuccess: () => {
            store.lists.value = [...props.lists];
            store.places.value = [...props.places];
        },
    });
useSpaceChanges(['places'], askAgain);
onMounted(() => {
    if (placesAreOld()) {
        askAgain();
    }
});

watchEffect(() =>
    setLayoutProps({
        breadcrumbs: [{ title: 'Maps', href: owned(ownIndex, projectIndex)() }],
    }),
);

type Panel = 'places' | 'place' | 'directions';
const panel = ref<Panel>('places');
const folded = ref(false);
const sheet = ref<InstanceType<typeof FloatingPanel> | null>(null);
const current = ref<Candidate | null>(null);
const from = ref<Candidate | null>(null);
const to = ref<Candidate | null>(null);
// Stops on the way, in order; an empty one is filled by the next click on the map
const vias = ref<(Candidate | null)[]>([]);
const searchText = ref('');

// ---- what is drawn: saved places, and the route ----

const savedData = computed<GeoJSON.FeatureCollection>(() => ({
    type: 'FeatureCollection',
    features: store.shown.value.map((place) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [place.lng, place.lat] },
        properties: {
            id: place.ref_id,
            name: place.name,
            color: store.listOf(place)?.color ?? '#3b82f6',
        },
    })),
}));

let routeData: GeoJSON.FeatureCollection = {
    type: 'FeatureCollection',
    features: [],
};
let marksData: GeoJSON.FeatureCollection = {
    type: 'FeatureCollection',
    features: [],
};
// A route on the map: the metro's own lines are faded under it
const routeShown = ref(false);

const addLayers = (made: MapLibreMap, dark: boolean) => {
    made.addSource('route', { type: 'geojson', data: routeData });
    made.addSource('route-marks', { type: 'geojson', data: marksData });
    made.addSource('saved', { type: 'geojson', data: savedData.value });

    // A step of a metro route in focus: the rest drawn faint
    const faint = (on: number, off: number): ExpressionSpecification => [
        'case',
        ['==', ['get', 'dim'], true],
        off,
        on,
    ];
    made.addLayer({
        id: 'route-casing',
        type: 'line',
        source: 'route',
        filter: ['!=', ['get', 'inside'], true],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
            'line-color': '#ffffff',
            // Wider for a metro ride, so it stands off the metro's own lines
            'line-width': ['case', ['has', 'badge'], 13, 9],
            'line-opacity': faint(1, 0.3),
        },
    });
    made.addLayer({
        id: 'route-line',
        type: 'line',
        source: 'route',
        // A metro route's walks are drawn dashed, below
        filter: ['!=', ['get', 'walk'], true],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
            // A metro ride in its line's colour
            'line-color': ['coalesce', ['get', 'color'], '#2563eb'],
            'line-width': ['case', ['has', 'badge'], 7, 5],
            'line-opacity': faint(1, 0.25),
        },
    });
    made.addLayer({
        id: 'route-walk',
        type: 'line',
        source: 'route',
        filter: [
            'all',
            ['==', ['get', 'walk'], true],
            ['!=', ['get', 'inside'], true],
        ],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
            'line-color': '#334155',
            'line-width': 4,
            'line-dasharray': [0.4, 1.6],
            'line-opacity': faint(1, 0.3),
        },
    });
    // In the station, from the platform to the exit: under the streets
    made.addLayer({
        id: 'route-inside',
        type: 'line',
        source: 'route',
        filter: ['==', ['get', 'inside'], true],
        paint: {
            'line-color': '#64748b',
            'line-width': 2,
            'line-dasharray': [1.5, 1.5],
            'line-opacity': faint(0.7, 0.2),
        },
    });
    // The ride's line number along it, as on the metro's own lines
    made.addLayer({
        id: 'route-badges',
        type: 'symbol',
        source: 'route',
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
            'text-opacity': faint(1, 0.3),
        },
    });
    // Where to get on, change and get off; the entrances by number
    made.addLayer({
        id: 'route-marks',
        type: 'circle',
        source: 'route-marks',
        paint: {
            'circle-color': [
                'case',
                ['==', ['get', 'kind'], 'gate'],
                '#15803d',
                '#ffffff',
            ],
            'circle-radius': ['case', ['==', ['get', 'kind'], 'gate'], 9, 7],
            'circle-stroke-color': [
                'case',
                ['==', ['get', 'kind'], 'gate'],
                '#ffffff',
                ['get', 'color'],
            ],
            'circle-stroke-width': 3,
            'circle-opacity': faint(1, 0.35),
            'circle-stroke-opacity': faint(1, 0.35),
        },
    });
    made.addLayer({
        id: 'route-mark-labels',
        type: 'symbol',
        source: 'route-marks',
        layout: {
            'text-field': ['get', 'text'],
            'text-font': ['Noto Sans Bold'],
            'text-size': ['case', ['==', ['get', 'kind'], 'gate'], 11, 12.5],
            // An entrance's number on its dot; a station's words beside it
            'text-anchor': [
                'case',
                ['==', ['get', 'kind'], 'gate'],
                'center',
                'left',
            ],
            'text-offset': [
                'case',
                ['==', ['get', 'kind'], 'gate'],
                ['literal', [0, 0]],
                ['literal', [1, 0]],
            ],
            'text-justify': 'left',
            'text-allow-overlap': true,
        },
        paint: {
            'text-color': [
                'case',
                ['==', ['get', 'kind'], 'gate'],
                '#ffffff',
                '#0f172a',
            ],
            'text-halo-color': [
                'case',
                ['==', ['get', 'kind'], 'gate'],
                '#15803d',
                '#ffffff',
            ],
            'text-halo-width': ['case', ['==', ['get', 'kind'], 'gate'], 0, 2],
            'text-opacity': faint(1, 0.35),
        },
    });
    made.addLayer({
        id: 'saved-points',
        type: 'circle',
        source: 'saved',
        paint: {
            'circle-color': ['get', 'color'],
            'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, 5, 15, 8],
            'circle-stroke-color': '#ffffff',
            'circle-stroke-width': 2,
        },
    });
    made.addLayer(pointLabels('saved-labels', 'saved', 12, dark));

    // The line being measured, over everything else
    made.addSource(MEASURE_SOURCE, {
        type: 'geojson',
        data: measure.data.value,
    });
    // An area measured: the shape the points go round, lightly filled
    made.addLayer({
        id: 'measure-fill',
        type: 'fill',
        source: MEASURE_SOURCE,
        filter: ['==', ['geometry-type'], 'Polygon'],
        paint: { 'fill-color': '#f97316', 'fill-opacity': 0.15 },
    });
    made.addLayer({
        id: 'measure-line',
        type: 'line',
        source: MEASURE_SOURCE,
        filter: ['==', ['geometry-type'], 'LineString'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
            'line-color': '#f97316',
            'line-width': 3,
            'line-dasharray': [2, 1.5],
        },
    });
    made.addLayer({
        id: 'measure-points',
        type: 'circle',
        source: MEASURE_SOURCE,
        filter: ['==', ['geometry-type'], 'Point'],
        paint: {
            'circle-color': '#ffffff',
            'circle-radius': 5,
            'circle-stroke-color': '#f97316',
            'circle-stroke-width': 2.5,
        },
    });
};

const host = ref<HTMLElement>();
const { map, basemap, dark, pointer, centre, frame } = useMap(host, {
    hash: 'map',
    onStyle: addLayers,
});
// The city's metro, under the route and the saved places
const {
    shown: metroShown,
    state: metroState,
    message: metroMessage,
    stationAt,
} = useMetroLayer(map, { dark, below: ['route-casing'], faded: routeShown });
// Measuring a distance: while on, a click puts a point down and opens nothing
const measure = useMeasure(map);

watch(
    savedData,
    (data) => void map.value?.getSource<GeoJSONSource>('saved')?.setData(data),
);

// ---- pins: the place being looked at, and a route's two ends ----

const pins = {
    current: pin('#ef4444'),
    from: pin('#16a34a', 'A'),
    to: pin('#dc2626', 'B'),
};

watch([current, panel, map], () =>
    placePin(
        pins.current,
        map.value,
        panel.value === 'place' ? current.value : null,
    ),
);
watch([from, panel, map], () =>
    placePin(
        pins.from,
        map.value,
        panel.value === 'directions' ? from.value : null,
    ),
);
watch([to, panel, map], () =>
    placePin(
        pins.to,
        map.value,
        panel.value === 'directions' ? to.value : null,
    ),
);
// A numbered pin for each stop on the way
let viaPins: ReturnType<typeof pin>[] = [];
// Watched by where they are, not deeply: the map itself is too big to walk
watch(
    [
        () =>
            JSON.stringify(
                vias.value.map((stop) => stop && [stop.lat, stop.lng]),
            ),
        panel,
        map,
    ],
    () => {
        viaPins.forEach((marker) => marker.remove());
        viaPins = vias.value.map((stop, at) => {
            const marker = pin('#f59e0b', String(at + 1));
            placePin(
                marker,
                map.value,
                panel.value === 'directions' ? stop : null,
            );

            return marker;
        });
    },
);

// ---- photos: a saved place's own photo over its dot, once close enough ----

// Shown unless switched off; remembered on this device
const photos = useLocalStorage('maps.photo-pins', true);
// Further out than this they would pile on one another
const PHOTOS_FROM_ZOOM = 13;

// Only those in view, and a little round it: a trip's map has hundreds
const pinned = new Map<string, { marker: Marker; drawn: string }>();

const drawPhotos = () => {
    const made = map.value;
    const wanted = new Map<string, SavedPlace>();

    if (made && photos.value && made.getZoom() >= PHOTOS_FROM_ZOOM) {
        const bounds = made.getBounds();
        const [west, east] = [bounds.getWest(), bounds.getEast()];
        const [south, north] = [bounds.getSouth(), bounds.getNorth()];
        const [wide, high] = [(east - west) / 5, (north - south) / 5];

        for (const place of store.shown.value) {
            if (
                place.photo &&
                place.lng > west - wide &&
                place.lng < east + wide &&
                place.lat > south - high &&
                place.lat < north + high
            ) {
                wanted.set(place.ref_id, place);
            }
        }
    }

    for (const [ref, { marker }] of pinned) {
        if (!wanted.has(ref)) {
            marker.remove();
            pinned.delete(ref);
        }
    }

    for (const [ref, place] of wanted) {
        const color = store.listOf(place)?.color ?? '#3b82f6';
        const drawn = JSON.stringify([
            place.photo,
            place.lat,
            place.lng,
            place.name,
            color,
        ]);

        if (pinned.get(ref)?.drawn !== drawn) {
            pinned.get(ref)?.marker.remove();
            pinned.set(ref, {
                drawn,
                marker: photoPin(
                    smallCopy(place.photo!, 'pin'),
                    color,
                    place.name,
                    () =>
                        openSaved(
                            // As it is when pressed: it may have changed since
                            store.places.value.find(
                                (one) => one.ref_id === ref,
                            ) ?? place,
                        ),
                )
                    .setLngLat([place.lng, place.lat])
                    .addTo(made!),
            });
        }
    }
};

watch(map, (made) => made?.on('moveend', drawPhotos));
watch(
    [
        // By what is drawn, not deeply: the places themselves are big to walk
        () =>
            JSON.stringify(
                store.shown.value
                    .filter((place) => place.photo)
                    .map((place) => [
                        place.ref_id,
                        place.photo,
                        place.lat,
                        place.lng,
                        place.name,
                        store.listOf(place)?.color,
                    ]),
            ),
        photos,
        map,
    ],
    drawPhotos,
);

// ---- looking at a place ----

/** Saved places matching what is typed, for the search boxes. */
const local = (term: string): LocalPlace[] =>
    matchingSaved(
        store.places.value.map((place) => ({
            ...place,
            list: store.listOf(place)?.name ?? null,
            color: store.listOf(place)?.color ?? null,
            icon: store.listOf(place)?.icon ?? null,
        })),
        term,
    );

const show = (target: Candidate) => {
    current.value = target;
    panel.value = 'place';
    folded.value = false;
    map.value?.flyTo({
        center: [target.lng, target.lat],
        zoom: Math.max(map.value.getZoom(), 15),
        // In the middle of what a phone's sheet leaves of the map
        offset: [0, -(sheet.value?.covers() ?? 0) / 2],
        duration: 900,
    });
};

const openSaved = (saved: SavedPlace) =>
    show({ ...saved, savedId: saved.ref_id });

// The saved place whose card is open is in the address: gone back to from one
// of its notes, or opened from a link, it is there again
watch(
    () => (panel.value === 'place' ? (current.value?.savedId ?? null) : null),
    (ref) => {
        const address = new URL(location.href);

        if (ref === address.searchParams.get('place')) {
            return;
        }

        if (ref) {
            address.searchParams.set('place', ref);
            // A pin linked to is let go of once another place is open
            ['pin', 'name', 'address'].forEach((one) =>
                address.searchParams.delete(one),
            );
        } else {
            address.searchParams.delete('place');
        }

        // As the map keeps its view in it: the state is Inertia's own
        history.replaceState(history.state, '', address);
    },
);

/** The saved place the address names, ?place=ref_id. */
const placeInAddress = () => {
    const ref = new URLSearchParams(location.search).get('place');

    return store.places.value.find((place) => place.ref_id === ref);
};

const closeCard = () => {
    current.value = null;
    searchText.value = '';
    panel.value = 'places';
};

/**
 * The place a link names in its address: ?pin=lat,lng, with a name and an
 * address when the link knows them.
 */
const placeLinkedTo = (): Candidate | null => {
    const asked = new URLSearchParams(location.search);
    const [lat, lng] = (asked.get('pin') ?? '').split(',').map(Number);

    if (
        !asked.get('pin') ||
        !Number.isFinite(lat) ||
        !Number.isFinite(lng) ||
        Math.abs(lat) > 90 ||
        Math.abs(lng) > 180
    ) {
        return null;
    }

    return {
        name: asked.get('name')?.trim() || 'Dropped pin',
        address: asked.get('address')?.trim() ?? '',
        kind: '',
        lat,
        lng,
    };
};

// Each click asks for an address; only the latest one's answer is used
let asked = 0;

const fillAddress = async (
    target: Candidate,
    apply: (filled: Candidate) => void,
) => {
    const mine = ++asked;
    const hit = await whatIsHere(target.lat, target.lng).catch(() => null);

    if (hit && mine === asked) {
        apply(withAddress(target, hit));
    }
};

const clicked = (event: {
    point: { x: number; y: number };
    lngLat: { lat: number; lng: number };
}) => {
    const made = map.value;

    if (!made) {
        return;
    }

    if (measure.active.value) {
        measure.add(event.lngLat);

        return;
    }

    const at: [number, number] = [event.point.x, event.point.y];
    const saved = made.queryRenderedFeatures(at, {
        layers: ['saved-points'],
    })[0];

    if (saved && panel.value !== 'directions') {
        const found = store.places.value.find(
            (place) => place.ref_id === saved.properties.id,
        );

        if (found) {
            openSaved(found);
        }

        return;
    }

    const target = stationAt(at) ?? placeClicked(made, at, event.lngLat);

    // Planning a route: a click fills whichever end is still empty
    if (panel.value === 'directions') {
        // A stop on the way still to choose comes first
        const waiting = vias.value.indexOf(null);

        if (waiting !== -1 && from.value) {
            vias.value = vias.value.map((stop, at) =>
                at === waiting ? target : stop,
            );
            void fillAddress(target, (filled) => {
                if (toRaw(vias.value[waiting]) === target) {
                    vias.value = vias.value.map((stop, at) =>
                        at === waiting ? filled : stop,
                    );
                }
            });

            return;
        }

        const end = from.value ? to : from;
        end.value = target;
        void fillAddress(target, (filled) => {
            // A ref hands back a reactive copy, so compare what it wraps
            if (toRaw(end.value) === target) {
                end.value = filled;
            }
        });

        return;
    }

    show(target);
    void fillAddress(target, (filled) => {
        if (toRaw(current.value) === target) {
            current.value = filled;
        }
    });
};

watch(map, (made) => {
    if (!made) {
        return;
    }

    made.on('click', clicked);
    pointer(['saved-points', METRO_STATIONS, ...PLACE_LAYERS]);

    // Open on the saved places, unless a link says where to look or at what
    if (
        !location.hash.includes('map=') &&
        !placeInAddress() &&
        !placeLinkedTo() &&
        store.places.value.length
    ) {
        made.once('load', () => frame(store.places.value, 14));
    }

    // A link to one place -- a chat's card of a place someone shared -- opens
    // on it, pinned: as the saved place it is, when it has been saved
    const opened = placeInAddress();

    if (opened) {
        openSaved(opened);
    }

    const linked = opened ? null : placeLinkedTo();

    // Shown at once -- its pin and its card -- not when the map has drawn:
    // the map's own pictures can be slow to come
    if (linked) {
        const saved = store.places.value.find(
            (place) =>
                Math.abs(place.lat - linked.lat) < 0.00002 &&
                Math.abs(place.lng - linked.lng) < 0.00002,
        );

        if (saved) {
            openSaved(saved);
        } else {
            show(linked);

            if (!linked.address) {
                void fillAddress(linked, (filled) => {
                    if (toRaw(current.value) === linked) {
                        current.value = filled;
                    }
                });
            }
        }
    }

    // For the e2e suite to read the map with
    Object.assign(window, { __maps: { map: () => map.value, store } });
});

// ---- directions ----

const startDirections = (end: 'from' | 'to', target: Candidate) => {
    if (end === 'to') {
        to.value = target;
    } else {
        from.value = target;
    }

    panel.value = 'directions';
};

const showRoute = (found: Route | null) => {
    routeShown.value = !!found || !!metroShownRoute;
    marksData = { type: 'FeatureCollection', features: [] };
    void map.value?.getSource<GeoJSONSource>('route-marks')?.setData(marksData);
    routeData = {
        type: 'FeatureCollection',
        features: found
            ? [
                  {
                      type: 'Feature',
                      geometry: { type: 'LineString', coordinates: found.line },
                      properties: {},
                  },
              ]
            : [],
    };
    void map.value?.getSource<GeoJSONSource>('route')?.setData(routeData);

    if (found && found.line.length > 1) {
        frame(
            found.line.map(([lng, lat]) => ({ lat, lng })),
            16,
        );
    }
};

/** A metro route: each ride in its line's colour, the walks dashed. */
let metroShownRoute: MetroRoute | null = null;

const drawMetroRoute = (focus: number | null) => {
    const found = metroShownRoute;
    routeData = {
        type: 'FeatureCollection',
        features: found ? routeFeatures(found, focus) : [],
    };
    marksData = {
        type: 'FeatureCollection',
        features: found ? routeMarkers(found, focus) : [],
    };
    void map.value?.getSource<GeoJSONSource>('route')?.setData(routeData);
    void map.value?.getSource<GeoJSONSource>('route-marks')?.setData(marksData);
};

const showMetroRoute = (found: MetroRoute | null) => {
    metroShownRoute = found;
    routeShown.value = !!found;
    drawMetroRoute(null);

    if (found) {
        frame(routePoints(found), 16);
    }
};

/** One step of the metro route alone, brought into view; null, all of it. */
const focusMetroStep = (step: number | null) => {
    if (!metroShownRoute) {
        return;
    }

    drawMetroRoute(step);
    frame(routePoints(metroShownRoute, step), 17);
};

const closeDirections = () => {
    showRoute(null);
    from.value = null;
    to.value = null;
    vias.value = [];
    panel.value = current.value ? 'place' : 'places';
};
</script>

<template>
    <Head title="Maps">
        <!-- The tile server's connection opened while the map code loads -->
        <link
            rel="preconnect"
            href="https://tiles.openfreemap.org"
            crossorigin=""
        />
    </Head>

    <div
        class="relative h-[calc(100svh-4rem)] overflow-hidden"
        data-test="maps-page"
    >
        <!-- Sized by its parent, not positioned: MapLibre makes its container
             position: relative, which would undo an inset-0 -->
        <div ref="host" class="h-full w-full" data-test="maps-map" />
        <BasemapSwitcher v-model="basemap">
            <MetroToggle
                v-model="metroShown"
                :state="metroState"
                :message="metroMessage"
            />
        </BasemapSwitcher>
        <MeasurePanel :measure="measure" />

        <FloatingPanel ref="sheet" v-model:folded="folded">
            <template #header>
                <div
                    v-if="panel === 'directions'"
                    class="flex items-center gap-2"
                >
                    <button
                        type="button"
                        class="text-muted-foreground hover:bg-accent rounded-md p-1"
                        aria-label="Close directions"
                        @click="closeDirections"
                    >
                        <ArrowLeft class="size-4" />
                    </button>
                    <h1 class="font-semibold">Directions</h1>
                </div>
                <PlaceSearch
                    v-else
                    v-model="searchText"
                    placeholder="Search places"
                    :near="centre"
                    :local="local"
                    @pick="show"
                />
            </template>

            <PlaceCard
                v-if="panel === 'place' && current"
                :place="current"
                :store="store"
                :editable="editable"
                @close="closeCard"
                @directions-to="startDirections('to', $event)"
                @directions-from="startDirections('from', $event)"
                @saved="current = $event"
            />
            <DirectionsPanel
                v-else-if="panel === 'directions'"
                v-model:from="from"
                v-model:to="to"
                v-model:vias="vias"
                :near="centre"
                :local="local"
                @route="showRoute"
                @metro="showMetroRoute"
                @step="focusMetroStep"
                @focus="map?.flyTo({ center: $event, zoom: 17 })"
            />
            <PlacesPanel
                v-else
                v-model:photos="photos"
                :store="store"
                :editable="editable"
                @open="openSaved"
            />
        </FloatingPanel>
    </div>
    <MediaViewer />
</template>
