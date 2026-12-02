import { useLocalStorage } from '@vueuse/core';
import type {
    GeoJSONSource,
    LayerSpecification,
    Map as MapLibreMap,
} from 'maplibre-gl';
import { ref, shallowRef, watch } from 'vue';
import type { Ref, ShallowRef } from 'vue';
import type { Candidate } from '@/lib/maps';
import type { MetroNetwork } from '@/features/maps/lib/metro';
import {
    exitsData,
    linesData,
    linksData,
    metroCell,
    metroNear,
    metroNetwork,
    namesData,
    platformsData,
} from '@/features/maps/lib/metro';

// The city's metro drawn on a map, switched on and off (remembered on this
// device): lines in their colours with their numbers along them, a dot where
// each line stops -- on its own track -- joined at an interchange, the
// stations' names closer in, and the numbered exits closer still. Faded
// while a route or a trip is what the map is showing. Networks are asked for
// by where the map looks, once per quarter-degree patch, and kept for the
// visit.

/** Nearer than this the map asks for the metro where it is looking. */
const FROM_ZOOM = 9;

const SOURCES = [
    'metro-lines',
    'metro-links',
    'metro-stations',
    'metro-names',
    'metro-exits',
] as const;

export const METRO_STATIONS = 'metro-stations';

/** How strongly each layer is drawn, as it is and faded. */
const OPACITY: Record<string, [number, number]> = {
    'metro-lines-casing': [0.8, 0.3],
    'metro-lines': [1, 0.3],
    'metro-line-badges': [1, 0.45],
    'metro-links': [1, 0.35],
    [METRO_STATIONS]: [1, 0.45],
    'metro-station-labels': [1, 0.55],
    'metro-exits': [1, 0.5],
    'metro-exit-labels': [1, 0.5],
};

/** The paint property that fades each kind of layer. */
const opacityOf = (layer: LayerSpecification) =>
    layer.type === 'line'
        ? 'line-opacity'
        : layer.type === 'circle'
          ? 'circle-opacity'
          : 'text-opacity';

const layers = (dark: boolean): LayerSpecification[] => {
    const ink = dark ? '#f8fafc' : '#0f172a';
    const halo = dark ? '#0f172a' : '#ffffff';

    return [
        {
            id: 'metro-lines-casing',
            type: 'line',
            source: 'metro-lines',
            minzoom: FROM_ZOOM,
            layout: { 'line-cap': 'round', 'line-join': 'round' },
            paint: {
                'line-color': halo,
                'line-width': [
                    'interpolate',
                    ['linear'],
                    ['zoom'],
                    9,
                    2.5,
                    13,
                    5.5,
                    16,
                    9,
                ],
            },
        },
        {
            id: 'metro-lines',
            type: 'line',
            source: 'metro-lines',
            minzoom: FROM_ZOOM,
            layout: { 'line-cap': 'round', 'line-join': 'round' },
            paint: {
                'line-color': ['get', 'colour'],
                'line-width': [
                    'interpolate',
                    ['linear'],
                    ['zoom'],
                    9,
                    1.5,
                    13,
                    3.5,
                    16,
                    6,
                ],
            },
        },
        // The walk between an interchange's platforms
        {
            id: 'metro-links',
            type: 'line',
            source: 'metro-links',
            minzoom: 13,
            layout: { 'line-cap': 'round' },
            paint: {
                'line-color': ink,
                'line-width': [
                    'interpolate',
                    ['linear'],
                    ['zoom'],
                    13,
                    2,
                    16,
                    4,
                ],
                'line-dasharray': [0.6, 1.2],
            },
        },
        {
            id: METRO_STATIONS,
            type: 'circle',
            source: 'metro-stations',
            minzoom: 11,
            paint: {
                'circle-color': '#ffffff',
                'circle-radius': [
                    'interpolate',
                    ['linear'],
                    ['zoom'],
                    11,
                    ['case', ['get', 'interchange'], 3.5, 2.5],
                    15,
                    ['case', ['get', 'interchange'], 6.5, 5],
                ],
                'circle-stroke-color': ['get', 'colour'],
                'circle-stroke-width': [
                    'interpolate',
                    ['linear'],
                    ['zoom'],
                    11,
                    1.5,
                    15,
                    2.6,
                ],
            },
        },
        // Each line's number along it, in its colour, upright
        {
            id: 'metro-line-badges',
            type: 'symbol',
            source: 'metro-lines',
            minzoom: 10,
            layout: {
                'symbol-placement': 'line',
                'symbol-spacing': 260,
                'text-field': ['get', 'badge'],
                'text-font': ['Noto Sans Bold'],
                'text-size': [
                    'interpolate',
                    ['linear'],
                    ['zoom'],
                    10,
                    10,
                    15,
                    13,
                ],
                'text-rotation-alignment': 'viewport',
                'text-pitch-alignment': 'viewport',
                'text-keep-upright': true,
                'text-padding': 4,
            },
            paint: {
                'text-color': '#ffffff',
                'text-halo-color': ['get', 'colour'],
                'text-halo-width': 3,
            },
        },
        {
            id: 'metro-station-labels',
            type: 'symbol',
            source: 'metro-names',
            minzoom: 13,
            layout: {
                'text-field': [
                    'format',
                    ['get', 'name'],
                    { 'font-scale': 1 },
                    '\n',
                    {},
                    ['get', 'local'],
                    { 'font-scale': 0.85 },
                ],
                'text-font': ['Noto Sans Bold'],
                'text-size': 11.5,
                'text-offset': [0, 0.9],
                'text-anchor': 'top',
                'text-optional': true,
            },
            paint: {
                'text-color': ink,
                'text-halo-color': halo,
                'text-halo-width': 1.5,
            },
        },
        {
            id: 'metro-exits',
            type: 'circle',
            source: 'metro-exits',
            minzoom: 16,
            paint: {
                'circle-color': '#15803d',
                'circle-radius': 8,
                'circle-stroke-color': '#ffffff',
                'circle-stroke-width': 1.5,
            },
        },
        {
            id: 'metro-exit-labels',
            type: 'symbol',
            source: 'metro-exits',
            minzoom: 16,
            layout: {
                'text-field': ['get', 'ref'],
                'text-font': ['Noto Sans Bold'],
                'text-size': 10,
                'text-allow-overlap': true,
                'text-ignore-placement': true,
            },
            paint: { 'text-color': '#ffffff' },
        },
    ];
};

export function useMetroLayer(
    map: ShallowRef<MapLibreMap | null>,
    options: {
        dark: () => boolean;
        /** The page's own layers the metro goes under, the first found. */
        below?: string[];
        /** Drawn faint: while a route or a trip is what the map shows. */
        faded?: Ref<boolean>;
    },
) {
    const shown = useLocalStorage('maps.metro', false);
    /** How the last look went: fetching while the server gets a network. */
    const state = ref<'idle' | 'fetching' | 'ready' | 'none' | 'failed'>(
        'idle',
    );
    const message = ref('');
    const networks = shallowRef<MetroNetwork[]>([]);

    const have = new Map<string, MetroNetwork>();
    const asked = new Set<string>();
    const ids = () => layers(false).map((layer) => layer.id);

    const draw = () => {
        const made = map.value;
        const data = {
            'metro-lines': linesData(networks.value),
            'metro-links': linksData(networks.value),
            'metro-stations': platformsData(networks.value),
            'metro-names': namesData(networks.value),
            'metro-exits': exitsData(networks.value),
        };

        for (const source of SOURCES) {
            void made?.getSource<GeoJSONSource>(source)?.setData(data[source]);
        }
    };

    const fade = () => {
        for (const layer of layers(false)) {
            if (map.value?.getLayer(layer.id)) {
                map.value.setPaintProperty(
                    layer.id,
                    opacityOf(layer),
                    OPACITY[layer.id][options.faded?.value ? 1 : 0],
                );
            }
        }
    };

    const visibility = () => {
        for (const id of ids()) {
            if (map.value?.getLayer(id)) {
                map.value.setLayoutProperty(
                    id,
                    'visibility',
                    shown.value ? 'visible' : 'none',
                );
            }
        }
    };

    /** The sources and layers, under the page's own: on every style load. */
    const add = (made: MapLibreMap) => {
        if (made.getSource('metro-lines')) {
            return;
        }

        for (const source of SOURCES) {
            made.addSource(source, {
                type: 'geojson',
                data: { type: 'FeatureCollection', features: [] },
            });
        }

        const before = options.below?.find((id) => made.getLayer(id));

        for (const layer of layers(options.dark())) {
            made.addLayer(layer, before);
        }

        visibility();
        fade();
        draw();
    };

    /** The networks where the map is looking, asked for once a patch. */
    const look = async () => {
        const made = map.value;

        if (!made || !shown.value || made.getZoom() < FROM_ZOOM) {
            return;
        }

        const { lat, lng } = made.getCenter();
        const cell = metroCell(lat, lng);

        if (asked.has(cell)) {
            return;
        }

        asked.add(cell);

        try {
            const near = await metroNear(
                lat,
                lng,
                undefined,
                () => (state.value = 'fetching'),
            );

            if (near.state === 'failed') {
                // Asked again when the map next moves here
                asked.delete(cell);
                state.value = 'failed';
                message.value = near.message ?? '';

                return;
            }

            for (const network of near.networks) {
                const key = `${network.id}@${network.version ?? ''}`;

                if (!have.has(key)) {
                    have.set(
                        key,
                        await metroNetwork(network.id, network.version),
                    );
                    // A version kept before this one is dropped
                    for (const other of have.keys()) {
                        if (
                            other.startsWith(`${network.id}@`) &&
                            other !== key
                        ) {
                            have.delete(other);
                        }
                    }
                }
            }

            networks.value = [...have.values()];
            draw();
            state.value = near.networks.length ? 'ready' : 'none';
            message.value = near.state === 'none' ? 'No metro runs here.' : '';
        } catch (thrown) {
            asked.delete(cell);
            state.value = 'failed';
            message.value = (thrown as Error).message;
        }
    };

    watch(map, (made) => {
        if (!made) {
            return;
        }

        made.on('style.load', () => add(made));

        if (made.isStyleLoaded()) {
            add(made);
        }

        made.on('moveend', () => void look());
        // Where it opens, too, when it opens without moving
        made.once('load', () => void look());
    });

    if (options.faded) {
        watch(options.faded, fade);
    }

    watch(shown, (on) => {
        visibility();

        if (on) {
            void look();
        }
    });

    /** A station under a click, as a place to look at or go to. */
    const stationAt = (at: [number, number]): Candidate | null => {
        const made = map.value;

        if (!made?.getLayer(METRO_STATIONS) || !shown.value) {
            return null;
        }

        const hit = made.queryRenderedFeatures(at, {
            layers: [METRO_STATIONS],
        })[0];

        if (!hit || hit.geometry.type !== 'Point') {
            return null;
        }

        // The station's own point, not the platform clicked
        const { lat, lng } = hit.properties;

        return {
            name: `${hit.properties.name} station`,
            address: [hit.properties.local, hit.properties.lines]
                .filter(Boolean)
                .join(' · '),
            kind: 'railway/subway',
            lat: Number(lat),
            lng: Number(lng),
        };
    };

    return { shown, state, message, networks, stationAt, look };
}
