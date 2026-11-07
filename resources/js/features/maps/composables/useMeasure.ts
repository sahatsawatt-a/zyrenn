import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl';
import { computed, ref, watch } from 'vue';
import type { Ref } from 'vue';
import { legs, lengthOf } from '../lib/measure';
import { distanceUnit } from '../lib/format';
import type { LngLat } from '../lib/measure';

/** The map source the measuring line and its points are drawn from. */
export const MEASURE_SOURCE = 'measure';

/**
 * Measuring on a map: while on, each click adds a point, and the line
 * through them is drawn with its length. The map page sends its clicks
 * here instead of opening places while it is on (maps/Index.vue).
 */
export function useMeasure(map: Ref<MapLibreMap | null | undefined>) {
    const active = ref(false);
    const points = ref<LngLat[]>([]);
    // Kilometres or miles: the one choice the maps keep for this person, as
    // Directions reads distances too
    const units = distanceUnit;

    const data = computed<GeoJSON.FeatureCollection>(() => ({
        type: 'FeatureCollection',
        features: [
            ...(points.value.length > 1
                ? [
                      {
                          type: 'Feature' as const,
                          properties: {},
                          geometry: {
                              type: 'LineString' as const,
                              coordinates: points.value,
                          },
                      },
                  ]
                : []),
            ...points.value.map((point) => ({
                type: 'Feature' as const,
                properties: {},
                geometry: { type: 'Point' as const, coordinates: point },
            })),
        ],
    }));

    watch(data, (shown) =>
        map.value?.getSource<GeoJSONSource>(MEASURE_SOURCE)?.setData(shown),
    );

    // A crosshair while measuring: clicks put points down, they open nothing
    watch(active, (on) => {
        const canvas = map.value?.getCanvas();

        if (canvas) {
            canvas.style.cursor = on ? 'crosshair' : '';
        }
    });

    return {
        active,
        points,
        units,
        data,
        total: computed(() => lengthOf(points.value)),
        legs: computed(() => legs(points.value)),
        add: (at: { lng: number; lat: number }) => {
            points.value = [...points.value, [at.lng, at.lat]];
        },
        undo: () => {
            points.value = points.value.slice(0, -1);
        },
        clear: () => {
            points.value = [];
        },
        stop: () => {
            active.value = false;
            points.value = [];
        },
    };
}

export type Measure = ReturnType<typeof useMeasure>;
